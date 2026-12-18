"""Becoming a driver: licence application and vehicles."""

from datetime import date
from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, File, Form, Request, UploadFile, status

from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, require_active_user
from app.db import get_connection
from app.schemas.rides import DriverApplicationResponse, VehicleCreateRequest, VehicleResponse
from app.services.ride_rules import ensure_can_apply, ensure_jpeg, ensure_license_valid, now_utc
from app.services.supabase_auth import SupabaseAuth, get_supabase_auth

router = APIRouter(prefix="/driver", tags=["driver"])

DOCS_BUCKET = "driver-documents"
MAX_DOC_BYTES = 5 * 1024 * 1024
MAX_VEHICLES = 5

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
User = Annotated[CurrentUser, Depends(require_active_user)]

APPLICATION_COLUMNS = """
    id, status::text as status, license_number, license_expiry, admin_note,
    created_at, reviewed_at
"""
VEHICLE_COLUMNS = "id, make, model, color, year, plate, seats"


async def _read_doc(upload: UploadFile) -> bytes:
    content = await upload.read(MAX_DOC_BYTES + 1)
    if len(content) > MAX_DOC_BYTES:
        raise AppError(413, "PHOTO_TOO_LARGE", "Photo is too large (max 5 MB)")
    ensure_jpeg(content)
    return content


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
    license_number: Annotated[str, Form(min_length=3, max_length=30)],
    license_expiry: Annotated[date, Form()],
    license_front: Annotated[UploadFile, File(description="JPEG, front of the licence")],
    license_back: Annotated[UploadFile, File(description="JPEG, back of the licence")],
) -> DriverApplicationResponse:
    """Send a driving licence for review. Allowed again after a rejection or a request for info."""
    ensure_can_apply(user.driver_status)
    ensure_license_valid(license_expiry)
    number = " ".join(license_number.upper().split())

    front = await _read_doc(license_front)
    back = await _read_doc(license_back)
    stamp = f"{now_utc():%Y%m%dT%H%M%SZ}"
    front_path = f"{user.id}/{stamp}-front.jpg"
    back_path = f"{user.id}/{stamp}-back.jpg"
    for path, content in ((front_path, front), (back_path, back)):
        result = await auth.upload_object(DOCS_BUCKET, path, content, "image/jpeg")
        if not result.ok:
            raise AppError(502, "STORAGE_ERROR", "Could not save the photo. Try again")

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
                  (user_id, license_number, license_expiry, license_front_path, license_back_path)
                values ($1, $2, $3, $4, $5)
                returning {APPLICATION_COLUMNS}
                """,  # noqa: S608
                user.id,
                number,
                license_expiry,
                front_path,
                back_path,
            )
            await conn.execute(
                "update public.profiles set driver_status = 'submitted' where id = $1", user.id
            )
    except asyncpg.UniqueViolationError as exc:
        await auth.remove_objects(DOCS_BUCKET, [front_path, back_path])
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
