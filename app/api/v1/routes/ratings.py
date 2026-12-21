"""Public member profiles, and ratings after a completed ride."""

from datetime import datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field, field_validator

from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, require_active_user
from app.db import get_connection
from app.services.avatars import avatar_url
from app.services.notify import notify

router = APIRouter(tags=["ratings"])

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
User = Annotated[CurrentUser, Depends(require_active_user)]

RATING_WINDOW = timedelta(days=14)  # ratings are open for two weeks after the ride


class Review(BaseModel):
    score: int
    comment: str | None
    created_at: datetime
    rater_name: str
    rater_avatar_url: str | None
    ratee_role: str


class PublicProfile(BaseModel):
    id: UUID
    full_name: str
    avatar_url: str | None
    bio: str | None
    rating_avg: float
    rating_count: int
    member_since: datetime
    verified_driver: bool
    rides_driven: int
    rides_taken: int
    reviews: list[Review]


@router.get("/users/{user_id}", response_model=PublicProfile)
async def public_profile(user_id: UUID, user: User, conn: Conn) -> PublicProfile:
    """What other members can see: name, photo, bio, rating and reviews."""
    row = await conn.fetchrow(
        """
        select p.id, p.full_name, p.avatar_path, p.bio, p.rating_avg::float8 as rating_avg,
               p.rating_count, p.created_at, p.driver_status::text as driver_status,
               (select count(*) from public.rides r
                 where r.driver_id = p.id and r.status = 'completed') as rides_driven,
               (select count(*) from public.bookings b join public.rides r on r.id = b.ride_id
                 where b.passenger_id = p.id and b.status = 'confirmed'
                   and r.status = 'completed') as rides_taken
          from public.profiles p
         where p.id = $1 and p.status = 'active'
        """,
        user_id,
    )
    if row is None:
        raise AppError(404, "NOT_FOUND", "Member not found")
    reviews = await conn.fetch(
        """
        select g.score, g.comment, g.created_at, g.ratee_role, p.full_name as rater_name,
               p.avatar_path as rater_avatar
          from public.ratings g
          join public.profiles p on p.id = g.rater_id
         where g.ratee_id = $1
         order by g.created_at desc
         limit 30
        """,
        user_id,
    )
    return PublicProfile(
        id=row["id"],
        full_name=row["full_name"],
        avatar_url=avatar_url(row["avatar_path"]),
        bio=row["bio"],
        rating_avg=row["rating_avg"],
        rating_count=row["rating_count"],
        member_since=row["created_at"],
        verified_driver=row["driver_status"] == "approved",
        rides_driven=row["rides_driven"],
        rides_taken=row["rides_taken"],
        reviews=[
            Review(
                score=r["score"],
                comment=r["comment"],
                created_at=r["created_at"],
                rater_name=r["rater_name"],
                rater_avatar_url=avatar_url(r["rater_avatar"]),
                ratee_role=r["ratee_role"],
            )
            for r in reviews
        ],
    )


# ---- who I can rate --------------------------------------------------------------

# Pairs (ride, person) the viewer travelled with on a completed ride in the last two
# weeks and has not rated yet. $1 = viewer.
PENDING_SQL = """
    with trips as (
      -- I was the driver: rate each confirmed passenger
      select r.id as ride_id, r.origin_name, r.destination_name, r.departure_at,
             b.passenger_id as ratee_id, 'passenger' as ratee_role
        from public.rides r
        join public.bookings b on b.ride_id = r.id and b.status = 'confirmed'
       where r.driver_id = $1 and r.status = 'completed'
      union all
      -- I was a passenger: rate the driver
      select r.id, r.origin_name, r.destination_name, r.departure_at,
             r.driver_id, 'driver'
        from public.rides r
        join public.bookings b on b.ride_id = r.id and b.status = 'confirmed'
       where b.passenger_id = $1 and r.status = 'completed'
    )
    select t.*, p.full_name as ratee_name, p.avatar_path as ratee_avatar
      from trips t
      join public.profiles p on p.id = t.ratee_id and p.status = 'active'
     where t.departure_at > now() - $2::interval
       and not exists (
         select 1 from public.ratings g
          where g.ride_id = t.ride_id and g.rater_id = $1 and g.ratee_id = t.ratee_id
       )
"""


class PendingRating(BaseModel):
    ride_id: UUID
    origin_name: str
    destination_name: str
    departure_at: datetime
    ratee_id: UUID
    ratee_name: str
    ratee_avatar_url: str | None
    ratee_role: str


@router.get("/ratings/pending", response_model=list[PendingRating])
async def pending_ratings(user: User, conn: Conn) -> list[PendingRating]:
    rows = await conn.fetch(f"{PENDING_SQL} order by t.departure_at desc", user.id, RATING_WINDOW)  # noqa: S608
    return [
        PendingRating(
            ride_id=r["ride_id"],
            origin_name=r["origin_name"],
            destination_name=r["destination_name"],
            departure_at=r["departure_at"],
            ratee_id=r["ratee_id"],
            ratee_name=r["ratee_name"],
            ratee_avatar_url=avatar_url(r["ratee_avatar"]),
            ratee_role=r["ratee_role"],
        )
        for r in rows
    ]


class RatingRequest(BaseModel):
    ratee_id: UUID
    score: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=500)

    @field_validator("comment")
    @classmethod
    def clean(cls, value: str | None) -> str | None:
        return (value.strip() or None) if value is not None else None


class RatingResponse(BaseModel):
    ride_id: UUID
    ratee_id: UUID
    ratee_role: Literal["driver", "passenger"]
    score: int


@router.post(
    "/rides/{ride_id}/ratings", status_code=status.HTTP_201_CREATED, response_model=RatingResponse
)
@limiter.limit("60/hour")
async def rate(
    request: Request, ride_id: UUID, body: RatingRequest, user: User, conn: Conn
) -> RatingResponse:
    """Rate someone you travelled with. Once per person per ride, within two weeks."""
    allowed = await conn.fetchrow(
        f"{PENDING_SQL} and t.ride_id = $3 and t.ratee_id = $4",  # noqa: S608
        user.id,
        RATING_WINDOW,
        ride_id,
        body.ratee_id,
    )
    if allowed is None:
        raise AppError(
            409, "CANNOT_RATE", "You can rate people you travelled with, once, after the ride"
        )
    try:
        await conn.execute(
            """
            insert into public.ratings (ride_id, rater_id, ratee_id, ratee_role, score, comment)
            values ($1, $2, $3, $4, $5, $6)
            """,
            ride_id,
            user.id,
            body.ratee_id,
            allowed["ratee_role"],
            body.score,
            body.comment,
        )
    except asyncpg.UniqueViolationError as exc:
        raise AppError(409, "ALREADY_RATED", "You already rated this person for this ride") from exc

    await notify(
        conn,
        body.ratee_id,
        "rating_received",
        "You got a new rating",
        f"{user.full_name.split()[0]} rated you {body.score}★ for your trip to "
        f"{allowed['destination_name']}.",
        {"url": "/profile"},
    )
    return RatingResponse(
        ride_id=ride_id,
        ratee_id=body.ratee_id,
        ratee_role=allowed["ratee_role"],
        score=body.score,
    )
