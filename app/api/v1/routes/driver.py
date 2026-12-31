"""Becoming a driver: licence application and vehicles."""

import asyncio
from datetime import date
from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, File, Form, Request, UploadFile, status
from pydantic import BaseModel, ValidationError

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, require_active_user
from app.db import get_connection
from app.schemas.rides import DriverApplicationResponse, VehicleCreateRequest, VehicleResponse
from app.services.liveness import LivenessError, ServerProvider, get_provider
from app.services.ride_rules import (
    clean_holder_name,
    ensure_adult,
    ensure_can_apply,
    ensure_driver,
    ensure_jpeg,
    ensure_license_held,
    ensure_license_issued_ok,
    ensure_license_valid,
    now_utc,
)
from app.services.supabase_auth import SupabaseAuth, get_supabase_auth

router = APIRouter(prefix="/driver", tags=["driver"])

DOCS_BUCKET = "driver-documents"
MAX_DOC_BYTES = 5 * 1024 * 1024
MAX_VEHICLES = 5

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
User = Annotated[CurrentUser, Depends(require_active_user)]

APPLICATION_COLUMNS = """
    id, status::text as status, license_holder_name, license_number, license_issued_on,
    license_expiry, date_of_birth, vehicle_make, vehicle_model, vehicle_color, vehicle_year,
    vehicle_plate, vehicle_seats, admin_note, created_at, reviewed_at
"""
VEHICLE_COLUMNS = "id, make, model, color, year, plate, seats"

# Every photo of the application: form field -> file name in storage.
PHOTOS = {
    "license_front": "licence-front",
    "license_back": "licence-back",
    "car_front": "car-front",
    "car_back": "car-back",
    "car_interior": "car-interior",
    "registration": "registration",
    "insurance": "insurance",
    "selfie": "selfie",
}


async def _read_doc(upload: UploadFile) -> bytes:
    content = await upload.read(MAX_DOC_BYTES + 1)
    if len(content) > MAX_DOC_BYTES:
        raise AppError(413, "PHOTO_TOO_LARGE", "Photo is too large (max 5 MB)")
    ensure_jpeg(content)
    return content


async def _check_selfie(settings: Settings, content: bytes) -> None:
    """One face, looking at the camera, eyes open. Skipped when the face model is not used."""
    provider = get_provider(settings)
    if not isinstance(provider, ServerProvider):
        return
    try:
        face = await asyncio.to_thread(provider.read_face, content)
    except LivenessError as exc:
        raise AppError(422, "SELFIE_UNREADABLE", "Could not read the selfie. Try again") from exc
    if face["face_count"] == 0:
        raise AppError(422, "SELFIE_NO_FACE", "No face found. Hold the phone in front of you")
    if face["face_count"] > 1:
        raise AppError(422, "SELFIE_MANY_FACES", "Only you should be in the selfie")
    if abs(face["yaw"]) > 20 or abs(face["pitch"]) > 20:
        raise AppError(422, "SELFIE_NOT_STRAIGHT", "Look straight at the camera")
    if min(face.get("left_eye_open", 1), face.get("right_eye_open", 1)) < 0.4:
        raise AppError(422, "SELFIE_EYES_CLOSED", "Keep your eyes open")


@router.post("/selfie-check")
@limiter.limit("60/hour")
async def selfie_check(
    request: Request,
    user: User,
    settings: Annotated[Settings, Depends(get_settings)],
    selfie: Annotated[UploadFile, File(description="JPEG selfie, not stored")],
) -> dict:
    """Checks the selfie step right away so the driver can retake it. Nothing is saved."""
    await _check_selfie(settings, await _read_doc(selfie))
    return {"ok": True}


@router.post(
    "/application",
    status_code=status.HTTP_201_CREATED,
    response_model=DriverApplicationResponse,
)
@limiter.limit("5/day")
async def submit_application(
    request: Request,
    user: User,
    conn: Conn,
    auth: Annotated[SupabaseAuth, Depends(get_supabase_auth)],
    settings: Annotated[Settings, Depends(get_settings)],
    # Step 1: licence
    license_holder_name: Annotated[str, Form(min_length=2, max_length=100)],
    date_of_birth: Annotated[date, Form()],
    license_number: Annotated[str, Form(min_length=3, max_length=30)],
    license_issued_on: Annotated[date, Form()],
    license_expiry: Annotated[date, Form()],
    license_front: Annotated[UploadFile, File(description="JPEG, front of the licence")],
    license_back: Annotated[UploadFile, File(description="JPEG, back of the licence")],
    # Step 2: vehicle
    vehicle_make: Annotated[str, Form(min_length=1, max_length=40)],
    vehicle_model: Annotated[str, Form(min_length=1, max_length=40)],
    vehicle_year: Annotated[int, Form()],
    vehicle_color: Annotated[str, Form(min_length=1, max_length=30)],
    vehicle_plate: Annotated[str, Form(min_length=2, max_length=20)],
    vehicle_seats: Annotated[int, Form(description="Seats for passengers")],
    car_front: Annotated[UploadFile, File(description="JPEG, front of the car with the plate")],
    car_back: Annotated[UploadFile, File(description="JPEG, back of the car")],
    car_interior: Annotated[UploadFile, File(description="JPEG, inside the car")],
    # Step 3: car documents
    registration: Annotated[UploadFile, File(description="JPEG, registration document")],
    insurance: Annotated[UploadFile, File(description="JPEG, insurance document")],
    # Step 4: live selfie
    selfie: Annotated[UploadFile, File(description="JPEG, live selfie")],
) -> DriverApplicationResponse:
    """Send the four steps for review. Allowed again after a rejection or a request for info."""
    ensure_can_apply(user.driver_status)
    holder = clean_holder_name(license_holder_name)
    ensure_adult(date_of_birth)
    ensure_license_valid(license_expiry)
    ensure_license_issued_ok(license_issued_on, license_expiry)
    ensure_license_held(license_issued_on)
    number = " ".join(license_number.upper().split())
    try:
        vehicle = VehicleCreateRequest(
            make=vehicle_make,
            model=vehicle_model,
            color=vehicle_color,
            year=vehicle_year,
            plate=vehicle_plate,
            seats=vehicle_seats,
        )
    except ValidationError as exc:
        field = str(exc.errors()[0]["loc"][0]) if exc.errors() else "vehicle"
        raise AppError(422, "VEHICLE_INVALID", f"Check the car details ({field})") from exc
    if vehicle.year > now_utc().year + 1:
        raise AppError(422, "VEHICLE_INVALID", "Check the car's year")
    plate_owner = await conn.fetchval(
        "select owner_id from public.vehicles where plate = $1 and is_active", vehicle.plate
    )
    if plate_owner is not None and plate_owner != user.id:
        raise AppError(409, "PLATE_IN_USE", "This plate is already registered")

    uploads = {
        "license_front": license_front,
        "license_back": license_back,
        "car_front": car_front,
        "car_back": car_back,
        "car_interior": car_interior,
        "registration": registration,
        "insurance": insurance,
        "selfie": selfie,
    }
    contents = {field: await _read_doc(upload) for field, upload in uploads.items()}
    await _check_selfie(settings, contents["selfie"])

    stamp = f"{now_utc():%Y%m%dT%H%M%SZ}"
    paths = {field: f"{user.id}/{stamp}-{name}.jpg" for field, name in PHOTOS.items()}
    saved: list[str] = []
    for field, path in paths.items():
        result = await auth.upload_object(DOCS_BUCKET, path, contents[field], "image/jpeg")
        if not result.ok:
            if saved:
                await auth.remove_objects(DOCS_BUCKET, saved)
            raise AppError(502, "STORAGE_ERROR", "Could not save the photos. Try again")
        saved.append(path)

    try:
        async with conn.transaction():
            # A resubmission replaces the application that asked for more info.
            await conn.execute(
                """
                update public.driver_applications
                   set status = 'rejected', admin_note = coalesce(admin_note, 'Replaced')
                 where user_id = $1 and status = 'needs_info'
                """,
                user.id,
            )
            row = await conn.fetchrow(
                f"""
                insert into public.driver_applications
                  (user_id, license_holder_name, license_number, license_issued_on,
                   license_expiry, date_of_birth, license_front_path, license_back_path,
                   vehicle_make, vehicle_model, vehicle_color, vehicle_year, vehicle_plate,
                   vehicle_seats, car_front_path, car_back_path, car_interior_path,
                   registration_path, insurance_path, selfie_path)
                values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                        $15, $16, $17, $18, $19, $20)
                returning {APPLICATION_COLUMNS}
                """,  # noqa: S608
                user.id,
                holder,
                number,
                license_issued_on,
                license_expiry,
                date_of_birth,
                paths["license_front"],
                paths["license_back"],
                vehicle.make,
                vehicle.model,
                vehicle.color,
                vehicle.year,
                vehicle.plate,
                vehicle.seats,
                paths["car_front"],
                paths["car_back"],
                paths["car_interior"],
                paths["registration"],
                paths["insurance"],
                paths["selfie"],
            )
            await conn.execute(
                "update public.profiles set driver_status = 'submitted' where id = $1", user.id
            )
    except asyncpg.UniqueViolationError as exc:
        await auth.remove_objects(DOCS_BUCKET, saved)
        raise AppError(409, "APPLICATION_PENDING", "Your application is being reviewed") from exc
    return DriverApplicationResponse(**dict(row))


@router.get("/application", response_model=DriverApplicationResponse)
async def get_application(user: User, conn: Conn) -> DriverApplicationResponse:
    """The latest application and its status."""
    row = await conn.fetchrow(
        f"""
        select {APPLICATION_COLUMNS} from public.driver_applications
         where user_id = $1 order by created_at desc limit 1
        """,  # noqa: S608
        user.id,
    )
    if row is None:
        raise AppError(404, "NOT_FOUND", "You have not applied yet")
    return DriverApplicationResponse(**dict(row))


class DriverStats(BaseModel):
    rides_done: int
    passengers: int
    distance_km: float
    rating_avg: float
    rating_count: int
    upcoming_rides: int
    pending_requests: int


@router.get("/stats", response_model=DriverStats)
async def driver_stats(user: User, conn: Conn) -> DriverStats:
    """Numbers for the driver dashboard. Distances are straight lines between start and end."""
    ensure_driver(user.driver_status)
    row = await conn.fetchrow(
        """
        with done as (
          select r.id, st_distance(r.origin, r.destination) as metres
            from public.rides r
           where r.driver_id = $1
             and (r.status = 'completed' or (r.status = 'scheduled' and r.departure_at < now()))
        )
        select
          (select count(*) from done)::int as rides_done,
          (select coalesce(sum(b.seats), 0) from public.bookings b
            where b.ride_id in (select id from done) and b.status = 'confirmed')::int as passengers,
          (select coalesce(sum(metres), 0) / 1000 from done)::float8 as distance_km,
          p.rating_avg::float8 as rating_avg,
          p.rating_count::int as rating_count,
          (select count(*) from public.rides r
            where r.driver_id = $1 and r.status = 'scheduled' and r.departure_at > now())::int
            as upcoming_rides,
          (select count(*) from public.bookings b join public.rides r on r.id = b.ride_id
            where r.driver_id = $1 and b.status = 'pending' and r.departure_at > now())::int
            as pending_requests
        from public.profiles p
        where p.id = $1
        """,
        user.id,
    )
    data = dict(row)
    data["distance_km"] = round(data["distance_km"], 1)
    return DriverStats(**data)


@router.get("/vehicles", response_model=list[VehicleResponse])
async def list_vehicles(user: User, conn: Conn) -> list[VehicleResponse]:
    rows = await conn.fetch(
        f"""
        select {VEHICLE_COLUMNS} from public.vehicles
         where owner_id = $1 and is_active order by created_at
        """,  # noqa: S608
        user.id,
    )
    return [VehicleResponse(**dict(r)) for r in rows]


@router.post("/vehicles", status_code=status.HTTP_201_CREATED, response_model=VehicleResponse)
async def add_vehicle(body: VehicleCreateRequest, user: User, conn: Conn) -> VehicleResponse:
    count = await conn.fetchval(
        "select count(*) from public.vehicles where owner_id = $1 and is_active", user.id
    )
    if count >= MAX_VEHICLES:
        raise AppError(409, "TOO_MANY_VEHICLES", f"You can add up to {MAX_VEHICLES} vehicles")
    try:
        row = await conn.fetchrow(
            f"""
            insert into public.vehicles (owner_id, make, model, color, year, plate, seats)
            values ($1, $2, $3, $4, $5, $6, $7)
            returning {VEHICLE_COLUMNS}
            """,  # noqa: S608
            user.id,
            body.make,
            body.model,
            body.color,
            body.year,
            body.plate,
            body.seats,
        )
    except asyncpg.UniqueViolationError as exc:
        raise AppError(409, "PLATE_IN_USE", "This plate is already registered") from exc
    return VehicleResponse(**dict(row))


@router.delete("/vehicles/{vehicle_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_vehicle(vehicle_id: UUID, user: User, conn: Conn) -> None:
    """Hide a vehicle. Not allowed while it has upcoming rides."""
    vehicle = await conn.fetchrow(
        """
        select v.id,
               exists (select 1 from public.rides r
                        where r.vehicle_id = v.id and r.status = 'scheduled') as in_use
          from public.vehicles v
         where v.id = $1 and v.owner_id = $2 and v.is_active
        """,
        vehicle_id,
        user.id,
    )
    if vehicle is None:
        raise AppError(404, "NOT_FOUND", "Vehicle not found")
    if vehicle["in_use"]:
        raise AppError(409, "VEHICLE_IN_USE", "Cancel the upcoming rides with this vehicle first")
    await conn.execute("update public.vehicles set is_active = false where id = $1", vehicle_id)
