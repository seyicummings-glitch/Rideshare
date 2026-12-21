"""A passenger's bookings, and the driver's answer to booking requests."""

from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query

from app.core.errors import AppError
from app.core.security import CurrentUser, require_active_user
from app.db import get_connection
from app.schemas.rides import BookingResponse
from app.services import ride_rules as rules
from app.services.notify import notify
from app.services.rides_repo import (
    BOOKING_COLUMNS,
    RIDE_SELECT,
    add_late_cancel,
    fetch_ride,
    ride_from_row,
)

router = APIRouter(prefix="/bookings", tags=["bookings"])

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
User = Annotated[CurrentUser, Depends(require_active_user)]

ACTIVE = ("pending", "confirmed")


@router.get("/mine", response_model=list[BookingResponse])
async def my_bookings(
    user: User,
    conn: Conn,
    upcoming: Annotated[bool, Query(description="Only live bookings on rides not yet left")] = True,
) -> list[BookingResponse]:
    condition = (
        "b.status in ('pending', 'confirmed') and r.departure_at > now()" if upcoming else "true"
    )
    rows = await conn.fetch(
        f"""
        select {BOOKING_COLUMNS}
          from public.bookings b
          join public.rides r on r.id = b.ride_id
         where b.passenger_id = $1 and {condition}
         order by r.departure_at {"" if upcoming else "desc"}
         limit 100
        """,  # noqa: S608
        user.id,
    )
    if not rows:
        return []
    ride_rows = await conn.fetch(
        f"{RIDE_SELECT} where r.id = any($2::uuid[])",  # noqa: S608
        user.id,
        list({r["ride_id"] for r in rows}),
    )
    rides = {r["id"]: ride_from_row(r, user.id) for r in ride_rows}
    return [BookingResponse(**dict(r), ride=rides.get(r["ride_id"])) for r in rows]


async def _lock_booking(conn: asyncpg.Connection, booking_id: UUID) -> asyncpg.Record | None:
    # Lock the ride first, then the booking, in the same order as booking creation.
    ride_id = await conn.fetchval("select ride_id from public.bookings where id = $1", booking_id)
    if ride_id is None:
        return None
    await conn.execute("select 1 from public.rides where id = $1 for update", ride_id)
    return await conn.fetchrow(
        """
        select b.id, b.ride_id, b.passenger_id, b.seats, b.status::text as status, b.paid_at,
               r.driver_id, r.status::text as ride_status, r.departure_at, r.seats_available,
               r.destination_name, r.price_per_seat, r.currency::text as currency
          from public.bookings b
          join public.rides r on r.id = b.ride_id
         where b.id = $1
         for update of b
        """,
        booking_id,
    )


async def _response(conn: asyncpg.Connection, booking_id: UUID, viewer: UUID) -> BookingResponse:
    row = await conn.fetchrow(
        f"select {BOOKING_COLUMNS} from public.bookings b where b.id = $1",  # noqa: S608
        booking_id,
    )
    return BookingResponse(**dict(row), ride=await fetch_ride(conn, row["ride_id"], viewer))


@router.post("/{booking_id}/cancel", response_model=BookingResponse)
async def cancel_booking(booking_id: UUID, user: User, conn: Conn) -> BookingResponse:
    """Passenger cancels. Cancelling a confirmed seat less than 2 hours before departure
    counts as a late cancellation."""
    async with conn.transaction():
        b = await _lock_booking(conn, booking_id)
        if b is None or b["passenger_id"] != user.id:
            raise AppError(404, "NOT_FOUND", "Booking not found")
        if b["status"] not in ACTIVE:
            raise AppError(409, "BOOKING_NOT_ACTIVE", "This booking is already closed")
        rules.ensure_before_departure(b["departure_at"])
        late = b["status"] == "confirmed" and rules.is_late_cancel(b["departure_at"])
        await conn.execute(
            """
            update public.bookings
               set status = 'cancelled_by_passenger', cancelled_at = now(), late_cancel = $2
             where id = $1
            """,
            booking_id,
            late,
        )
        if b["status"] == "confirmed" and b["ride_status"] == "scheduled":
            await conn.execute(
                "update public.rides set seats_available = seats_available + $2 where id = $1",
                b["ride_id"],
                b["seats"],
            )
        if late:
            await add_late_cancel(conn, user.id)
    await notify(
        conn,
        b["driver_id"],
        "booking_cancelled",
        "A passenger cancelled",
        f"{user.full_name} cancelled their seat on your ride to {b['destination_name']}.",
        {"url": f"/manage/{b['ride_id']}", "ride_id": str(b["ride_id"])},
    )
    return await _response(conn, booking_id, user.id)


async def _driver_decision(conn: asyncpg.Connection, booking_id: UUID, driver_id: UUID):
    b = await _lock_booking(conn, booking_id)
    if b is None or b["driver_id"] != driver_id:
        raise AppError(404, "NOT_FOUND", "Booking not found")
    if b["status"] != "pending":
        raise AppError(409, "BOOKING_NOT_PENDING", "This request was already answered")
    if b["ride_status"] != "scheduled":
        raise AppError(409, "RIDE_NOT_ACTIVE", "This ride is closed")
    rules.ensure_before_departure(b["departure_at"])
    return b


@router.post("/{booking_id}/accept", response_model=BookingResponse)
async def accept_booking(booking_id: UUID, user: User, conn: Conn) -> BookingResponse:
    """Driver accepts a booking request."""
    async with conn.transaction():
        b = await _driver_decision(conn, booking_id, user.id)
        if b["seats"] > b["seats_available"]:
            raise AppError(
                409,
                "NOT_ENOUGH_SEATS",
                "Not enough seats left",
                {"seats_available": b["seats_available"]},
            )
        await conn.execute(
            "update public.bookings set status = 'confirmed', decided_at = now() where id = $1",
            booking_id,
        )
        await conn.execute(
            "update public.rides set seats_available = seats_available - $2 where id = $1",
            b["ride_id"],
            b["seats"],
        )
    await notify(
        conn,
        b["passenger_id"],
        "booking_confirmed",
        "Booking confirmed ✅",
        f"Your seat to {b['destination_name']} is confirmed. Have a good trip!",
        {"url": f"/ride/{b['ride_id']}", "ride_id": str(b["ride_id"])},
    )
    return await _response(conn, booking_id, user.id)


@router.post("/{booking_id}/reject", response_model=BookingResponse)
async def reject_booking(booking_id: UUID, user: User, conn: Conn) -> BookingResponse:
    """Driver turns down a booking request."""
    async with conn.transaction():
        b = await _driver_decision(conn, booking_id, user.id)
        await conn.execute(
            "update public.bookings set status = 'rejected', decided_at = now() where id = $1",
            booking_id,
        )
    await notify(
        conn,
        b["passenger_id"],
        "booking_rejected",
        "Booking not accepted",
        f"The driver could not take you to {b['destination_name']}. Try another ride.",
        {"url": "/trips"},
    )
    return await _response(conn, booking_id, user.id)


@router.post("/{booking_id}/paid", response_model=BookingResponse)
async def mark_paid(booking_id: UUID, user: User, conn: Conn) -> BookingResponse:
    """Driver confirms the passenger paid in cash."""
    async with conn.transaction():
        b = await _lock_booking(conn, booking_id)
        if b is None or b["driver_id"] != user.id:
            raise AppError(404, "NOT_FOUND", "Booking not found")
        if b["status"] != "confirmed":
            raise AppError(409, "BOOKING_NOT_CONFIRMED", "Only confirmed seats can be paid")
        if b["paid_at"] is not None:
            raise AppError(409, "ALREADY_PAID", "This seat is already marked as paid")
        await conn.execute(
            "update public.bookings set paid_at = now(), payment_method = 'cash' where id = $1",
            booking_id,
        )
    amount = b["price_per_seat"] * b["seats"]
    await notify(
        conn,
        b["passenger_id"],
        "payment_recorded",
        "Payment received",
        f"The driver confirmed your cash payment of {amount:.2f} {b['currency']}.",
        {"url": "/wallet"},
    )
    return await _response(conn, booking_id, user.id)
