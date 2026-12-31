"""Ride requests: a passenger asks for a ride now, nearby drivers say their price.

1. A passenger posts where from, where to and how many seats. The time is the
   moment they post; the request stays open for 30 minutes.
2. Approved drivers see open requests near them and get a notification.
3. Drivers send an offer with their price (a new offer replaces their old one).
4. The passenger accepts one offer: a ride with a confirmed booking is created,
   starting 15 minutes later so the driver can get to the pick-up.
"""

from datetime import datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, Field, field_validator

from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, require_active_user
from app.db import get_connection
from app.schemas.rides import PersonSummary, Place
from app.services import ride_rules as rules
from app.services.avatars import avatar_url
from app.services.notify import notify

router = APIRouter(prefix="/ride-requests", tags=["ride requests"])

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
User = Annotated[CurrentUser, Depends(require_active_user)]

POINT = "st_setsrid(st_makepoint({lng}, {lat}), 4326)::geography"
OPEN_FOR = timedelta(minutes=30)  # a request closes if nobody is chosen by then
PICKUP_TIME = timedelta(minutes=15)  # the ride starts this long after a match
MAX_OPEN_REQUESTS = 1
NOTIFY_RADIUS_M = 30_000  # drivers whose recent rides started this close are told
MAX_DRIVERS_TOLD = 50

# SQL test for "still open": status and the 30-minute window.
STILL_OPEN = "q.status = 'open' and q.created_at > now() - interval '30 minutes'"


# ---- request and response bodies ---------------------------------------------------


class RequestCreate(BaseModel):
    origin: Place
    destination: Place
    seats: int = Field(default=1, ge=1, le=8)
    notes: str | None = Field(default=None, max_length=300)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return (" ".join(value.split()) or None) if value is not None else None


class OfferCreate(BaseModel):
    vehicle_id: UUID
    price_per_seat: float = Field(ge=0, le=10000)
    currency: Literal["TRY", "EUR", "USD", "GBP"] = "TRY"
    message: str | None = Field(default=None, max_length=300)

    @field_validator("price_per_seat")
    @classmethod
    def round_price(cls, value: float) -> float:
        return round(value, 2)

    @field_validator("message")
    @classmethod
    def clean_message(cls, value: str | None) -> str | None:
        return (" ".join(value.split()) or None) if value is not None else None


class OfferVehicle(BaseModel):
    make: str
    model: str
    color: str
    year: int


class Offer(BaseModel):
    id: UUID
    price_per_seat: float
    currency: str
    message: str | None
    status: str
    created_at: datetime
    driver: PersonSummary
    vehicle: OfferVehicle


class RideRequestResponse(BaseModel):
    id: UUID
    status: str
    origin: Place
    destination: Place
    seats: int
    notes: str | None
    created_at: datetime
    closes_at: datetime
    passenger: PersonSummary
    price_per_seat: float | None = None  # the agreed price, once booked
    currency: str | None = None
    ride_id: UUID | None = None
    booking_id: UUID | None = None
    distance_km: float | None = None
    offer_count: int = 0
    offers: list[Offer] = []  # only for the passenger who posted it
    my_offer: Offer | None = None  # only for a driver who made an offer


class AcceptResponse(BaseModel):
    ride_id: UUID
    booking_id: UUID


# ---- reading ------------------------------------------------------------------------

REQUEST_COLUMNS = """
    q.id,
    case when q.status = 'open' and q.created_at <= now() - interval '30 minutes'
         then 'expired' else q.status end as status,
    q.origin_name, st_y(q.origin::geometry) as origin_lat,
    st_x(q.origin::geometry) as origin_lng, q.destination_name,
    st_y(q.destination::geometry) as destination_lat,
    st_x(q.destination::geometry) as destination_lng, q.seats,
    q.price_per_seat::float8 as price_per_seat, q.currency::text as currency, q.notes,
    q.created_at, q.ride_id, q.booking_id, q.passenger_id,
    p.full_name as passenger_name, p.rating_avg::float8 as passenger_rating_avg,
    p.rating_count as passenger_rating_count, p.avatar_path as passenger_avatar,
    (select count(*) from public.ride_request_offers o
      where o.request_id = q.id and o.status = 'pending') as offer_count
"""
REQUEST_FROM = """
    from public.ride_requests q
    join public.profiles p on p.id = q.passenger_id
"""
OFFER_SELECT = """
    select o.id, o.price_per_seat::float8 as price_per_seat, o.currency::text as currency,
           o.message, o.status, o.created_at,
           o.driver_id, d.full_name as driver_name, d.rating_avg::float8 as driver_rating_avg,
           d.rating_count as driver_rating_count, d.avatar_path as driver_avatar,
           v.make, v.model, v.color, v.year
      from public.ride_request_offers o
      join public.profiles d on d.id = o.driver_id
      join public.vehicles v on v.id = o.vehicle_id
"""


def _offer(row: asyncpg.Record) -> Offer:
    return Offer(
        id=row["id"],
        price_per_seat=row["price_per_seat"],
        currency=row["currency"],
        message=row["message"],
        status=row["status"],
        created_at=row["created_at"],
        driver=PersonSummary(
            id=row["driver_id"],
            full_name=row["driver_name"],
            rating_avg=row["driver_rating_avg"],
            rating_count=row["driver_rating_count"],
            avatar_url=avatar_url(row["driver_avatar"]),
        ),
        vehicle=OfferVehicle(
            make=row["make"], model=row["model"], color=row["color"], year=row["year"]
        ),
    )


def _request(row: asyncpg.Record, **extra) -> RideRequestResponse:
    matched = row["status"] == "matched"
    return RideRequestResponse(
        id=row["id"],
        status=row["status"],
        origin=Place(name=row["origin_name"], lat=row["origin_lat"], lng=row["origin_lng"]),
        destination=Place(
            name=row["destination_name"], lat=row["destination_lat"], lng=row["destination_lng"]
        ),
        seats=row["seats"],
        notes=row["notes"],
        created_at=row["created_at"],
        closes_at=row["created_at"] + OPEN_FOR,
        price_per_seat=row["price_per_seat"] if matched else None,
        currency=row["currency"] if matched else None,
        ride_id=row["ride_id"],
        booking_id=row["booking_id"],
        offer_count=row["offer_count"],
        passenger=PersonSummary(
            id=row["passenger_id"],
            full_name=row["passenger_name"],
            rating_avg=row["passenger_rating_avg"],
            rating_count=row["passenger_rating_count"],
            avatar_url=avatar_url(row["passenger_avatar"]),
        ),
        **extra,
    )


async def _load(conn: asyncpg.Connection, request_id: UUID, viewer: CurrentUser):
    row = await conn.fetchrow(
        f"select {REQUEST_COLUMNS} {REQUEST_FROM} where q.id = $1", request_id  # noqa: S608
    )
    if row is None:
        raise AppError(404, "NOT_FOUND", "Request not found")
    if row["passenger_id"] == viewer.id:
        offers = await conn.fetch(
            f"""{OFFER_SELECT}
             where o.request_id = $1 and o.status in ('pending', 'accepted')
             order by o.price_per_seat, o.created_at""",  # noqa: S608
            request_id,
        )
        return _request(row, offers=[_offer(o) for o in offers])
    # Drivers see open requests, and ones they were part of.
    mine = await conn.fetchrow(
        f"""{OFFER_SELECT}
         where o.request_id = $1 and o.driver_id = $2
         order by o.created_at desc limit 1""",  # noqa: S608
        request_id,
        viewer.id,
    )
    if row["status"] != "open" and mine is None:
        raise AppError(404, "NOT_FOUND", "Request not found")
    if viewer.driver_status != "approved" and mine is None:
        raise AppError(403, "DRIVER_NOT_APPROVED", "Become an approved driver to see requests")
    return _request(row, my_offer=_offer(mine) if mine else None)


async def _lock_open(conn: asyncpg.Connection, request_id: UUID) -> asyncpg.Record:
    """The request, locked, if it is still open. Call inside a transaction."""
    row = await conn.fetchrow(
        f"""
        select q.id, q.passenger_id, q.seats, q.origin_name, q.destination_name, q.notes,
               st_y(q.origin::geometry) as origin_lat, st_x(q.origin::geometry) as origin_lng,
               st_y(q.destination::geometry) as destination_lat,
               st_x(q.destination::geometry) as destination_lng,
               ({STILL_OPEN}) as is_open
          from public.ride_requests q where q.id = $1 for update
        """,  # noqa: S608
        request_id,
    )
    if row is None:
        raise AppError(404, "NOT_FOUND", "Request not found")
    if not row["is_open"]:
        raise AppError(409, "REQUEST_CLOSED", "This request is closed")
    return row


# ---- passenger ----------------------------------------------------------------------


@router.post("", status_code=status.HTTP_201_CREATED, response_model=RideRequestResponse)
@limiter.limit("20/day")
async def post_request(
    request: Request, body: RequestCreate, user: User, conn: Conn
) -> RideRequestResponse:
    """Ask for a ride now. Drivers nearby answer with their price."""
    rules.ensure_different_places(
        body.origin.lat, body.origin.lng, body.destination.lat, body.destination.lng
    )
    has_open = await conn.fetchval(
        f"select exists (select 1 from public.ride_requests q "  # noqa: S608
        f"where q.passenger_id = $1 and {STILL_OPEN})",
        user.id,
    )
    if has_open:
        raise AppError(
            409, "REQUEST_OPEN", "You already have an open request. Cancel it to post a new one"
        )
    origin = POINT.format(lng="$3", lat="$4")
    destination = POINT.format(lng="$6", lat="$7")
    request_id = await conn.fetchval(
        f"""
        insert into public.ride_requests
          (passenger_id, origin_name, origin, destination_name, destination, departure_at,
           seats, notes)
        values ($1, $2, {origin}, $5, {destination}, now(), $8, $9)
        returning id
        """,  # noqa: S608
        user.id,
        body.origin.name,
        body.origin.lng,
        body.origin.lat,
        body.destination.name,
        body.destination.lng,
        body.destination.lat,
        body.seats,
        body.notes,
    )

    # Tell approved drivers who usually drive around the pick-up point.
    drivers = await conn.fetch(
        f"""
        select distinct r.driver_id
          from public.rides r
          join public.profiles d on d.id = r.driver_id
         where d.driver_status = 'approved' and d.status = 'active' and r.driver_id <> $1
           and r.created_at > now() - interval '60 days'
           and st_dwithin(r.origin, {POINT.format(lng="$2", lat="$3")}, $4)
         limit {MAX_DRIVERS_TOLD}
        """,  # noqa: S608
        user.id,
        body.origin.lng,
        body.origin.lat,
        NOTIFY_RADIUS_M,
    )
    seats = f"{body.seats} seat{'s' if body.seats > 1 else ''}"
    for d in drivers:
        await notify(
            conn,
            d["driver_id"],
            "ride_request_new",
            "Someone needs a ride now 🙋",
            f"{body.origin.name} → {body.destination.name}, {seats}. Send your price.",
            {"url": f"/request/{request_id}", "request_id": str(request_id)},
        )
    return await _load(conn, request_id, user)


@router.get("/mine", response_model=list[RideRequestResponse])
async def my_requests(user: User, conn: Conn) -> list[RideRequestResponse]:
    rows = await conn.fetch(
        f"""
        select {REQUEST_COLUMNS} {REQUEST_FROM}
         where q.passenger_id = $1 and q.created_at > now() - interval '30 days'
         order by q.created_at desc
         limit 50
        """,  # noqa: S608
        user.id,
    )
    return [_request(r) for r in rows]


@router.post("/{request_id}/cancel", response_model=RideRequestResponse)
async def cancel_request(request_id: UUID, user: User, conn: Conn) -> RideRequestResponse:
    async with conn.transaction():
        req = await _lock_open(conn, request_id)
        if req["passenger_id"] != user.id:
            raise AppError(404, "NOT_FOUND", "Request not found")
        await conn.execute(
            "update public.ride_requests set status = 'cancelled' where id = $1", request_id
        )
        drivers = await conn.fetch(
            """
            update public.ride_request_offers set status = 'expired'
             where request_id = $1 and status = 'pending'
            returning driver_id
            """,
            request_id,
        )
    for d in drivers:
        await notify(
            conn,
            d["driver_id"],
            "ride_request_closed",
            "Request cancelled",
            "The passenger cancelled a request you made an offer on.",
            {"url": "/requests"},
        )
    return await _load(conn, request_id, user)


@router.post("/offers/{offer_id}/accept", response_model=AcceptResponse)
async def accept_offer(offer_id: UUID, user: User, conn: Conn) -> AcceptResponse:
    """The passenger takes a driver's offer: the ride is booked."""
    async with conn.transaction():
        offer = await conn.fetchrow(
            """
            select id, request_id, driver_id, vehicle_id, status, currency::text as currency,
                   price_per_seat::float8 as price_per_seat
              from public.ride_request_offers where id = $1 for update
            """,
            offer_id,
        )
        if offer is None:
            raise AppError(404, "NOT_FOUND", "Offer not found")
        req = await _lock_open(conn, offer["request_id"])
        if req["passenger_id"] != user.id:
            raise AppError(404, "NOT_FOUND", "Offer not found")
        if offer["status"] != "pending":
            raise AppError(409, "OFFER_CLOSED", "This offer is no longer available")

        vehicle_seats = await conn.fetchval(
            "select seats from public.vehicles where id = $1 and owner_id = $2 and is_active",
            offer["vehicle_id"],
            offer["driver_id"],
        )
        if vehicle_seats is None:
            raise AppError(409, "VEHICLE_NOT_FOUND", "The driver's car is no longer available")
        seats_total = max(vehicle_seats, req["seats"])
        price = Decimal(str(offer["price_per_seat"]))
        ride_id = await conn.fetchval(
            f"""
            insert into public.rides
              (driver_id, vehicle_id, origin_name, origin, destination_name, destination,
               departure_at, seats_total, seats_available, price_per_seat, currency,
               instant_booking, notes)
            values ($1, $2, $3, {POINT.format(lng="$4", lat="$5")},
                    $6, {POINT.format(lng="$7", lat="$8")},
                    now() + $9::interval, $10, $11, $12, $13, false, $14)
            returning id
            """,  # noqa: S608
            offer["driver_id"],
            offer["vehicle_id"],
            req["origin_name"],
            req["origin_lng"],
            req["origin_lat"],
            req["destination_name"],
            req["destination_lng"],
            req["destination_lat"],
            PICKUP_TIME,
            seats_total,
            seats_total - req["seats"],
            price,
            offer["currency"],
            req["notes"],
        )
        booking_id = await conn.fetchval(
            """
            insert into public.bookings (ride_id, passenger_id, seats, status, decided_at)
            values ($1, $2, $3, 'confirmed', now())
            returning id
            """,
            ride_id,
            user.id,
            req["seats"],
        )
        await conn.execute(
            """
            update public.ride_requests
               set status = 'matched', ride_id = $2, booking_id = $3, price_per_seat = $4,
                   currency = $5
             where id = $1
            """,
            req["id"],
            ride_id,
            booking_id,
            price,
            offer["currency"],
        )
        await conn.execute(
            "update public.ride_request_offers set status = 'accepted' where id = $1", offer_id
        )
        others = await conn.fetch(
            """
            update public.ride_request_offers set status = 'declined'
             where request_id = $1 and status = 'pending' and id <> $2
            returning driver_id
            """,
            req["id"],
            offer_id,
        )

    trip = f"{req['origin_name']} → {req['destination_name']}"
    money = f"{offer['price_per_seat']:g} {offer['currency']}/seat"
    await notify(
        conn,
        offer["driver_id"],
        "ride_request_matched",
        "Your offer was accepted 🎉",
        f"{user.full_name} chose you for {trip} at {money}. Go to the pick-up now.",
        {"url": f"/manage/{ride_id}", "ride_id": str(ride_id)},
    )
    for d in others:
        await notify(
            conn,
            d["driver_id"],
            "ride_request_closed",
            "Request taken",
            f"The passenger chose another driver for {trip}.",
            {"url": "/requests"},
        )
    return AcceptResponse(ride_id=ride_id, booking_id=booking_id)


@router.post("/offers/{offer_id}/decline", status_code=status.HTTP_204_NO_CONTENT)
async def decline_offer(offer_id: UUID, user: User, conn: Conn) -> None:
    async with conn.transaction():
        offer = await conn.fetchrow(
            "select request_id, driver_id, status from public.ride_request_offers "
            "where id = $1 for update",
            offer_id,
        )
        if offer is None:
            raise AppError(404, "NOT_FOUND", "Offer not found")
        req = await _lock_open(conn, offer["request_id"])
        if req["passenger_id"] != user.id:
            raise AppError(404, "NOT_FOUND", "Offer not found")
        if offer["status"] != "pending":
            raise AppError(409, "OFFER_CLOSED", "This offer is no longer available")
        await conn.execute(
            "update public.ride_request_offers set status = 'declined' where id = $1", offer_id
        )
    await notify(
        conn,
        offer["driver_id"],
        "ride_request_declined",
        "Offer declined",
        f"The passenger declined your price for {req['origin_name']} → "
        f"{req['destination_name']}. You can send a lower one.",
        {"url": f"/request/{req['id']}"},
    )


# ---- drivers --------------------------------------------------------------------------


@router.get("/nearby", response_model=list[RideRequestResponse])
async def nearby_requests(
    user: User,
    conn: Conn,
    lat: Annotated[float, Query(ge=-90, le=90)],
    lng: Annotated[float, Query(ge=-180, le=180)],
    radius_km: Annotated[float, Query(gt=0, le=200)] = 30,
) -> list[RideRequestResponse]:
    """Open requests whose pick-up is near the driver, closest first."""
    rules.ensure_driver(user.driver_status)
    here = POINT.format(lng="$2", lat="$3")
    rows = await conn.fetch(
        f"""
        select {REQUEST_COLUMNS}, st_distance(q.origin, {here}) / 1000.0 as distance_km
          {REQUEST_FROM}
         where {STILL_OPEN} and q.passenger_id <> $1
           and st_dwithin(q.origin, {here}, $4)
         order by distance_km, q.created_at
         limit 100
        """,  # noqa: S608
        user.id,
        lng,
        lat,
        radius_km * 1000,
    )
    out = []
    for r in rows:
        mine = await conn.fetchrow(
            f"""{OFFER_SELECT}
             where o.request_id = $1 and o.driver_id = $2 and o.status = 'pending'""",  # noqa: S608
            r["id"],
            user.id,
        )
        my_offer = _offer(mine) if mine else None
        out.append(_request(r, distance_km=round(r["distance_km"], 1), my_offer=my_offer))
    return out


@router.get("/{request_id}", response_model=RideRequestResponse)
async def get_request(request_id: UUID, user: User, conn: Conn) -> RideRequestResponse:
    return await _load(conn, request_id, user)


@router.post("/{request_id}/offers", response_model=RideRequestResponse)
@limiter.limit("60/hour")
async def make_offer(
    request: Request, request_id: UUID, body: OfferCreate, user: User, conn: Conn
) -> RideRequestResponse:
    """A driver sends their price. A new price replaces the driver's earlier offer."""
    rules.ensure_driver(user.driver_status)
    async with conn.transaction():
        req = await _lock_open(conn, request_id)
        if req["passenger_id"] == user.id:
            raise AppError(409, "OWN_REQUEST", "This is your own request")
        seats = await conn.fetchval(
            "select seats from public.vehicles where id = $1 and owner_id = $2 and is_active",
            body.vehicle_id,
            user.id,
        )
        if seats is None:
            raise AppError(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
        if seats < req["seats"]:
            raise AppError(422, "TOO_MANY_SEATS", "This car does not have enough seats")
        busy = await conn.fetchval(
            """
            select exists (
              select 1 from public.rides
               where driver_id = $1 and status = 'scheduled'
                 and departure_at > now() - $2::interval
                 and departure_at < now() + $2::interval
            )
            """,
            user.id,
            rules.DRIVER_RIDE_GAP,
        )
        if busy:
            raise AppError(409, "RIDE_OVERLAP", "You already have a ride within the next hour")
        await conn.execute(
            """
            update public.ride_request_offers set status = 'withdrawn'
             where request_id = $1 and driver_id = $2 and status = 'pending'
            """,
            request_id,
            user.id,
        )
        await conn.execute(
            """
            insert into public.ride_request_offers
              (request_id, driver_id, vehicle_id, price_per_seat, currency, message)
            values ($1, $2, $3, $4, $5, $6)
            """,
            request_id,
            user.id,
            body.vehicle_id,
            Decimal(str(body.price_per_seat)),
            body.currency,
            body.message,
        )
    await notify(
        conn,
        req["passenger_id"],
        "ride_request_offer",
        "A driver can take you 🚗",
        f"{user.full_name} offers {body.price_per_seat:g} {body.currency}/seat to "
        f"{req['destination_name']}. Open your request to accept.",
        {"url": f"/my-request/{request_id}", "request_id": str(request_id)},
    )
    return await _load(conn, request_id, user)


@router.post("/offers/{offer_id}/withdraw", status_code=status.HTTP_204_NO_CONTENT)
async def withdraw_offer(offer_id: UUID, user: User, conn: Conn) -> None:
    result = await conn.execute(
        """
        update public.ride_request_offers set status = 'withdrawn'
         where id = $1 and driver_id = $2 and status = 'pending'
        """,
        offer_id,
        user.id,
    )
    if result.endswith(" 0"):
        raise AppError(404, "NOT_FOUND", "Offer not found")
