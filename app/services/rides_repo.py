"""Shared queries for rides and bookings."""

from typing import Any
from uuid import UUID

import asyncpg

from app.schemas.rides import PersonSummary, Place, RideResponse, VehicleSummary
from app.services.avatars import avatar_url
from app.services.ride_rules import can_see_plate, is_late_cancel

# $1 is always the viewer's id (used for "my booking" on each ride).
RIDE_COLUMNS = """
    r.id, r.status::text as status,
           r.origin_name, st_y(r.origin::geometry) as origin_lat,
           st_x(r.origin::geometry) as origin_lng,
           r.destination_name, st_y(r.destination::geometry) as destination_lat,
           st_x(r.destination::geometry) as destination_lng,
           r.departure_at, r.seats_total, r.seats_available,
           r.price_per_seat::float8 as price_per_seat, r.currency::text as currency,
           r.instant_booking, r.notes, r.driver_id,
           d.full_name as driver_name, d.rating_avg::float8 as driver_rating_avg,
           d.rating_count as driver_rating_count, d.avatar_path as driver_avatar_path,
           v.make, v.model, v.color, v.year, v.plate,
           mb.id as my_booking_id, mb.status::text as my_booking_status
"""

RIDE_FROM = """
      from public.rides r
      join public.profiles d on d.id = r.driver_id
      join public.vehicles v on v.id = r.vehicle_id
      left join lateral (
        select b.id, b.status
          from public.bookings b
         where b.ride_id = r.id and b.passenger_id = $1
         order by b.created_at desc
         limit 1
      ) mb on true
"""

RIDE_SELECT = f"select {RIDE_COLUMNS} {RIDE_FROM}"

BOOKING_COLUMNS = """
    b.id, b.ride_id, b.seats, b.status::text as status, b.message, b.late_cancel, b.created_at,
    b.paid_at
"""


def ride_from_row(row: asyncpg.Record | dict[str, Any], viewer_id: UUID) -> RideResponse:
    show_plate = can_see_plate(
        viewer_id=viewer_id,
        driver_id=row["driver_id"],
        viewer_booking_status=row["my_booking_status"],
    )
    keys = row.keys()
    return RideResponse(
        id=row["id"],
        status=row["status"],
        origin=Place(name=row["origin_name"], lat=row["origin_lat"], lng=row["origin_lng"]),
        destination=Place(
            name=row["destination_name"],
            lat=row["destination_lat"],
            lng=row["destination_lng"],
        ),
        departure_at=row["departure_at"],
        seats_total=row["seats_total"],
        seats_available=row["seats_available"],
        price_per_seat=row["price_per_seat"],
        currency=row["currency"],
        instant_booking=row["instant_booking"],
        notes=row["notes"],
        driver=PersonSummary(
            id=row["driver_id"],
            full_name=row["driver_name"],
            rating_avg=row["driver_rating_avg"],
            rating_count=row["driver_rating_count"],
            avatar_url=avatar_url(row["driver_avatar_path"]),
        ),
        vehicle=VehicleSummary(
            make=row["make"],
            model=row["model"],
            color=row["color"],
            year=row["year"],
            plate=row["plate"] if show_plate else None,
        ),
        origin_distance_km=row["origin_distance_km"] if "origin_distance_km" in keys else None,
        destination_distance_km=(
            row["destination_distance_km"] if "destination_distance_km" in keys else None
        ),
        my_booking_id=row["my_booking_id"],
        my_booking_status=row["my_booking_status"],
    )


async def fetch_ride(
    conn: asyncpg.Connection, ride_id: UUID, viewer_id: UUID
) -> RideResponse | None:
    row = await conn.fetchrow(f"{RIDE_SELECT} where r.id = $2", viewer_id, ride_id)  # noqa: S608
    return ride_from_row(row, viewer_id) if row else None


async def add_late_cancel(conn: asyncpg.Connection, user_id: UUID) -> None:
    await conn.execute(
        "update public.profiles set late_cancels = late_cancels + 1 where id = $1", user_id
    )


async def cancel_ride_in_tx(conn: asyncpg.Connection, ride_id: UUID, driver_id: UUID) -> None:
    """Cancel a ride and every live booking on it. Call inside a transaction."""
    ride = await conn.fetchrow(
        """
        update public.rides
           set status = 'cancelled', cancelled_at = now()
         where id = $1 and driver_id = $2 and status = 'scheduled'
        returning departure_at
        """,
        ride_id,
        driver_id,
    )
    if ride is None:
        return
    had_confirmed = await conn.fetchval(
        "select exists (select 1 from public.bookings where ride_id = $1 and status = 'confirmed')",
        ride_id,
    )
    await conn.execute(
        """
        update public.bookings
           set status = 'cancelled_by_driver', cancelled_at = now()
         where ride_id = $1 and status in ('pending', 'confirmed')
        """,
        ride_id,
    )
    if had_confirmed and is_late_cancel(ride["departure_at"]):
        await add_late_cancel(conn, driver_id)


async def cancel_everything_for_user(conn: asyncpg.Connection, user_id: UUID) -> None:
    """Used when an account is deleted: cancel their open rides and bookings."""
    async with conn.transaction():
        ride_ids = await conn.fetch(
            "select id from public.rides where driver_id = $1 and status = 'scheduled' for update",
            user_id,
        )
        for ride in ride_ids:
            await cancel_ride_in_tx(conn, ride["id"], user_id)
        # Give confirmed seats back, then cancel.
        await conn.execute(
            """
            update public.rides r
               set seats_available = r.seats_available + b.seats
              from public.bookings b
             where b.ride_id = r.id and b.passenger_id = $1 and b.status = 'confirmed'
               and r.status = 'scheduled'
            """,
            user_id,
        )
        await conn.execute(
            """
            update public.bookings
               set status = 'cancelled_by_passenger', cancelled_at = now()
             where passenger_id = $1 and status in ('pending', 'confirmed')
            """,
            user_id,
        )
