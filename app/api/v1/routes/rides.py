"""Offering, searching and managing rides, and booking a seat."""

from decimal import Decimal
from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import AwareDatetime

from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, require_active_user
from app.db import get_connection
from app.schemas.rides import (
    BookingCreateRequest,
    BookingResponse,
    PersonSummary,
    RideCreateRequest,
    RideResponse,
)
from app.services import ride_rules as rules
from app.services.avatars import avatar_url
from app.services.notify import notify
from app.services.rides_repo import (
    BOOKING_COLUMNS,
    RIDE_COLUMNS,
    RIDE_FROM,
    RIDE_SELECT,
    cancel_ride_in_tx,
    fetch_ride,
    ride_from_row,
)

router = APIRouter(prefix="/rides", tags=["rides"])

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
User = Annotated[CurrentUser, Depends(require_active_user)]

SEARCH_LIMIT = 50
POINT = "st_setsrid(st_makepoint({lng}, {lat}), 4326)::geography"


async def _get_ride_or_404(conn: asyncpg.Connection, ride_id: UUID, viewer: UUID) -> RideResponse:
    ride = await fetch_ride(conn, ride_id, viewer)
    # Other people's cancelled or finished rides are hidden unless the viewer booked them.
    if ride is None or (
        ride.status != "scheduled" and ride.driver.id != viewer and ride.my_booking_id is None
    ):
        raise AppError(404, "NOT_FOUND", "Ride not found")
    return ride


@router.post("", status_code=status.HTTP_201_CREATED, response_model=RideResponse)
@limiter.limit("30/day")
async def create_ride(
    request: Request, body: RideCreateRequest, user: User, conn: Conn
) -> RideResponse:
    """Offer a ride. Only approved drivers, with one of their own vehicles."""
    rules.ensure_driver(user.driver_status)
    rules.ensure_departure_ok(body.departure_at)
    rules.ensure_different_places(
        body.origin.lat, body.origin.lng, body.destination.lat, body.destination.lng
    )

    async with conn.transaction():
        vehicle_seats = await conn.fetchval(
            """
            select seats from public.vehicles
             where id = $1 and owner_id = $2 and is_active
             for share
            """,
            body.vehicle_id,
            user.id,
        )
        if vehicle_seats is None:
            raise AppError(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
        rules.ensure_seats_fit_vehicle(body.seats, vehicle_seats)

        clash = await conn.fetchval(
            """
            select exists (
              select 1 from public.rides
               where driver_id = $1 and status = 'scheduled'
                 and departure_at > $2::timestamptz - $3::interval
                 and departure_at < $2::timestamptz + $3::interval
            )
            """,
            user.id,
            body.departure_at,
            rules.DRIVER_RIDE_GAP,
        )
        if clash:
            raise AppError(
                409, "RIDE_OVERLAP", "You already have a ride within an hour of this time"
            )

        ride_id = await conn.fetchval(
            f"""
            insert into public.rides
              (driver_id, vehicle_id, origin_name, origin, destination_name, destination,
               departure_at, seats_total, seats_available, price_per_seat, currency,
               instant_booking, notes)
            values ($1, $2, $3, {POINT.format(lng="$4", lat="$5")},
                    $6, {POINT.format(lng="$7", lat="$8")},
                    $9, $10, $10, $11, $12, $13, $14)
            returning id
            """,  # noqa: S608
            user.id,
            body.vehicle_id,
            body.origin.name,
            body.origin.lng,
            body.origin.lat,
            body.destination.name,
            body.destination.lng,
            body.destination.lat,
            body.departure_at,
            body.seats,
            Decimal(str(body.price_per_seat)),
            body.currency,
            body.instant_booking,
            body.notes,
        )
    return await _get_ride_or_404(conn, ride_id, user.id)


@router.get("/search", response_model=list[RideResponse])
async def search_rides(
    user: User,
    conn: Conn,
    from_lat: Annotated[float, Query(ge=-90, le=90)],
    from_lng: Annotated[float, Query(ge=-180, le=180)],
    to_lat: Annotated[float, Query(ge=-90, le=90)],
    to_lng: Annotated[float, Query(ge=-180, le=180)],
    departure_from: Annotated[AwareDatetime | None, Query()] = None,
    departure_to: Annotated[AwareDatetime | None, Query()] = None,
    seats: Annotated[int, Query(ge=1, le=8)] = 1,
    radius_km: Annotated[float, Query(gt=0, le=50)] = 5,
) -> list[RideResponse]:
    """Rides starting near `from` and ending near `to`, soonest first."""
    start, end = rules.search_window(departure_from, departure_to)
    origin = POINT.format(lng="$2", lat="$3")
    destination = POINT.format(lng="$4", lat="$5")
    rows = await conn.fetch(
        f"""
        select {RIDE_COLUMNS},
               round((st_distance(r.origin, {origin}) / 1000)::numeric, 1)::float8
                 as origin_distance_km,
               round((st_distance(r.destination, {destination}) / 1000)::numeric, 1)::float8
                 as destination_distance_km
        {RIDE_FROM}
         where r.status = 'scheduled'
           and r.departure_at >= $6 and r.departure_at <= $7
           and r.departure_at > now()
           and r.seats_available >= $8
           and r.driver_id <> $1
           and d.status = 'active'
           and st_dwithin(r.origin, {origin}, $9)
           and st_dwithin(r.destination, {destination}, $9)
         order by r.departure_at
         limit {SEARCH_LIMIT}
        """,  # noqa: S608
        user.id,
        from_lng,
        from_lat,
        to_lng,
        to_lat,
        start,
        end,
        seats,
        radius_km * 1000,
    )
    return [ride_from_row(r, user.id) for r in rows]


@router.get("/available", response_model=list[RideResponse])
async def available_rides(
    user: User,
    conn: Conn,
    seats: Annotated[int, Query(ge=1, le=8)] = 1,
    limit: Annotated[int, Query(ge=1, le=SEARCH_LIMIT)] = 30,
) -> list[RideResponse]:
    """Every upcoming ride with free seats, soonest first, for passengers to browse."""
    rows = await conn.fetch(
        f"""
        {RIDE_SELECT}
         where r.status = 'scheduled'
           and r.departure_at > now()
           and r.seats_available >= $2
           and r.driver_id <> $1
           and d.status = 'active'
         order by r.departure_at
         limit $3
        """,  # noqa: S608
        user.id,
        seats,
        limit,
    )
    return [ride_from_row(r, user.id) for r in rows]


@router.get("/mine", response_model=list[RideResponse])
async def my_rides(
    user: User,
    conn: Conn,
    upcoming: Annotated[bool, Query(description="Only scheduled rides that have not left")] = True,
) -> list[RideResponse]:
    """Rides I offer as a driver."""
    condition = "r.status = 'scheduled' and r.departure_at > now()" if upcoming else "true"
    order = "r.departure_at" if upcoming else "r.departure_at desc"
    rows = await conn.fetch(
        f"{RIDE_SELECT} where r.driver_id = $1 and {condition} order by {order} limit 100",  # noqa: S608
        user.id,
    )
    return [ride_from_row(r, user.id) for r in rows]


@router.get("/{ride_id}", response_model=RideResponse)
async def get_ride(ride_id: UUID, user: User, conn: Conn) -> RideResponse:
    return await _get_ride_or_404(conn, ride_id, user.id)


async def _own_ride(conn: asyncpg.Connection, ride_id: UUID, user_id: UUID) -> asyncpg.Record:
    ride = await conn.fetchrow(
        """
        select id, status::text as status, departure_at from public.rides
         where id = $1 and driver_id = $2
         for update
        """,
        ride_id,
        user_id,
    )
    if ride is None:
        raise AppError(404, "NOT_FOUND", "Ride not found")
    return ride


@router.post("/{ride_id}/cancel", response_model=RideResponse)
async def cancel_ride(ride_id: UUID, user: User, conn: Conn) -> RideResponse:
    """Cancel my ride. Every booking on it is cancelled too."""
    async with conn.transaction():
        ride = await _own_ride(conn, ride_id, user.id)
        if ride["status"] != "scheduled":
            raise AppError(409, "RIDE_NOT_ACTIVE", "This ride is already closed")
        rules.ensure_before_departure(ride["departure_at"])
        passengers = await conn.fetch(
            """
            select passenger_id from public.bookings
             where ride_id = $1 and status in ('pending', 'confirmed')
            """,
            ride_id,
        )
        await cancel_ride_in_tx(conn, ride_id, user.id)
    result = await _get_ride_or_404(conn, ride_id, user.id)
    for p in passengers:
        await notify(
            conn,
            p["passenger_id"],
            "ride_cancelled",
            "Ride cancelled",
            f"Your ride to {result.destination.name} was cancelled by the driver. "
            "Search again to find another one.",
            {"url": "/trips"},
        )
    return result


@router.post("/{ride_id}/complete", response_model=RideResponse)
async def complete_ride(ride_id: UUID, user: User, conn: Conn) -> RideResponse:
    """Mark my ride as finished. Possible once the departure time has passed."""
    async with conn.transaction():
        ride = await _own_ride(conn, ride_id, user.id)
        if ride["status"] != "scheduled":
            raise AppError(409, "RIDE_NOT_ACTIVE", "This ride is already closed")
        if ride["departure_at"] > rules.now_utc():
            raise AppError(409, "RIDE_NOT_STARTED", "The ride has not started yet")
        await conn.execute(
            """
            update public.rides set status = 'completed', completed_at = now() where id = $1
            """,
            ride_id,
        )
        await conn.execute(
            """
            update public.bookings set status = 'expired', decided_at = now()
             where ride_id = $1 and status = 'pending'
            """,
            ride_id,
        )
        passengers = await conn.fetch(
            "select passenger_id from public.bookings where ride_id = $1 and status = 'confirmed'",
            ride_id,
        )
    result = await _get_ride_or_404(conn, ride_id, user.id)
    for p in passengers:
        await notify(
            conn,
            p["passenger_id"],
            "rate_driver",
            "How was your trip? ⭐",
            f"Rate your ride with {user.full_name.split()[0]} to {result.destination.name}.",
            {"url": "/trips"},
        )
    return result


@router.get("/{ride_id}/bookings", response_model=list[BookingResponse])
async def ride_bookings(ride_id: UUID, user: User, conn: Conn) -> list[BookingResponse]:
    """Passengers on my ride (the driver only)."""
    owner = await conn.fetchval("select driver_id from public.rides where id = $1", ride_id)
    if owner != user.id:
        raise AppError(404, "NOT_FOUND", "Ride not found")
    rows = await conn.fetch(
        f"""
        select {BOOKING_COLUMNS}, p.id as passenger_id, p.full_name,
               p.rating_avg::float8 as rating_avg, p.rating_count, p.avatar_path
          from public.bookings b
          join public.profiles p on p.id = b.passenger_id
         where b.ride_id = $1
         order by b.created_at
        """,  # noqa: S608
        ride_id,
    )
    return [
        BookingResponse(
            id=r["id"],
            ride_id=r["ride_id"],
            seats=r["seats"],
            status=r["status"],
            message=r["message"],
            late_cancel=r["late_cancel"],
            created_at=r["created_at"],
            paid_at=r["paid_at"],
            passenger=PersonSummary(
                id=r["passenger_id"],
                full_name=r["full_name"],
                rating_avg=r["rating_avg"],
                rating_count=r["rating_count"],
                avatar_url=avatar_url(r["avatar_path"]),
            ),
        )
        for r in rows
    ]


@router.post(
    "/{ride_id}/bookings", status_code=status.HTTP_201_CREATED, response_model=BookingResponse
)
@limiter.limit("30/hour")
async def book_ride(
    request: Request, ride_id: UUID, body: BookingCreateRequest, user: User, conn: Conn
) -> BookingResponse:
    """Book seats. Instant rides confirm at once; others wait for the driver."""
    try:
        async with conn.transaction():
            ride = await conn.fetchrow(
                """
                select driver_id, status::text as status, departure_at, seats_available,
                       instant_booking
                  from public.rides
                 where id = $1
                 for update
                """,
                ride_id,
            )
            if ride is None:
                raise AppError(404, "NOT_FOUND", "Ride not found")
            rules.ensure_bookable(
                ride_status=ride["status"],
                departure_at=ride["departure_at"],
                driver_id=ride["driver_id"],
                passenger_id=user.id,
                seats_available=ride["seats_available"],
                seats_wanted=body.seats,
            )
            booking_status = rules.initial_booking_status(ride["instant_booking"])
            row = await conn.fetchrow(
                f"""
                insert into public.bookings (ride_id, passenger_id, seats, status, message,
                                             decided_at)
                values ($1, $2, $3, $4::public.booking_status, $5, $6)
                returning {BOOKING_COLUMNS.replace("b.", "")}
                """,  # noqa: S608
                ride_id,
                user.id,
                body.seats,
                booking_status,
                body.message,
                rules.now_utc() if booking_status == "confirmed" else None,
            )
            if booking_status == "confirmed":
                await conn.execute(
                    "update public.rides set seats_available = seats_available - $2 where id = $1",
                    ride_id,
                    body.seats,
                )
    except asyncpg.UniqueViolationError as exc:
        raise AppError(409, "ALREADY_BOOKED", "You already have a booking on this ride") from exc

    ride_info = await fetch_ride(conn, ride_id, user.id)
    seats = f"{body.seats} seat{'s' if body.seats > 1 else ''}"
    if booking_status == "confirmed":
        title, text = "New passenger 🎉", f"{user.full_name} booked {seats} on your ride"
    else:
        title, text = "New booking request", f"{user.full_name} asks for {seats} on your ride"
    await notify(
        conn,
        ride["driver_id"],
        "booking_new",
        title,
        f"{text} to {ride_info.destination.name}.",
        {"url": f"/manage/{ride_id}", "ride_id": str(ride_id)},
    )
    return BookingResponse(**dict(row), ride=ride_info)
