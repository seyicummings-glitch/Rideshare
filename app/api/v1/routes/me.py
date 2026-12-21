"""The signed-in user's profile, photo, notification phones, wallet and account deletion."""

import secrets
from decimal import Decimal
from typing import Annotated

import asyncpg
from fastapi import APIRouter, Depends, File, Request, UploadFile, status
from pydantic import BaseModel, Field

from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, get_current_user, require_active_user
from app.db import get_connection
from app.schemas.auth import ProfileResponse, ProfileUpdateRequest
from app.services.avatars import AVATAR_BUCKET, avatar_url
from app.services.ride_rules import ensure_jpeg
from app.services.rides_repo import cancel_everything_for_user
from app.services.supabase_auth import SupabaseAuth, get_supabase_auth

router = APIRouter(prefix="/me", tags=["me"])

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
Active = Annotated[CurrentUser, Depends(require_active_user)]
Auth = Annotated[SupabaseAuth, Depends(get_supabase_auth)]

MAX_AVATAR_BYTES = 3 * 1024 * 1024

PROFILE_COLUMNS = """
    id, full_name, email::text as email, status::text as status, role::text as role,
    driver_status::text as driver_status, language, country, face_verified_at,
    rating_avg::float8 as rating_avg, rating_count, created_at, phone, bio, avatar_path
"""


def _profile(row: asyncpg.Record) -> ProfileResponse:
    data = dict(row)
    return ProfileResponse(**data, avatar_url=avatar_url(data.pop("avatar_path")))


async def _load(conn: asyncpg.Connection, user_id) -> ProfileResponse:
    row = await conn.fetchrow(
        f"select {PROFILE_COLUMNS} from public.profiles where id = $1",  # noqa: S608
        user_id,
    )
    return _profile(row)


@router.get("", response_model=ProfileResponse)
async def get_me(user: Annotated[CurrentUser, Depends(get_current_user)], conn: Conn):
    return await _load(conn, user.id)


@router.patch("", response_model=ProfileResponse)
async def update_me(body: ProfileUpdateRequest, user: Active, conn: Conn):
    """Change only the fields that are sent. An empty phone or bio removes it."""
    sent = body.model_fields_set
    row = await conn.fetchrow(
        f"""
        update public.profiles
           set language  = coalesce($2, language),
               country   = coalesce($3, country),
               full_name = coalesce($4, full_name),
               phone     = case when $5 then nullif($6, '') else phone end,
               bio       = case when $7 then nullif($8, '') else bio end
         where id = $1
        returning {PROFILE_COLUMNS}
        """,  # noqa: S608
        user.id,
        body.language,
        body.country,
        body.full_name,
        "phone" in sent,
        body.phone,
        "bio" in sent,
        body.bio,
    )
    return _profile(row)


@router.post("/avatar", response_model=ProfileResponse)
@limiter.limit("20/day")
async def upload_avatar(
    request: Request,
    user: Active,
    conn: Conn,
    auth: Auth,
    photo: Annotated[UploadFile, File(description="JPEG, square works best")],
) -> ProfileResponse:
    content = await photo.read(MAX_AVATAR_BYTES + 1)
    if len(content) > MAX_AVATAR_BYTES:
        raise AppError(413, "PHOTO_TOO_LARGE", "Photo is too large (max 3 MB)")
    ensure_jpeg(content)
    path = f"{user.id}/{secrets.token_urlsafe(16)}.jpg"
    result = await auth.upload_object(AVATAR_BUCKET, path, content, "image/jpeg")
    if not result.ok:
        raise AppError(502, "STORAGE_ERROR", "Could not save the photo. Try again")
    old = await conn.fetchval(
        """
        update public.profiles p set avatar_path = $2
          from (select avatar_path from public.profiles where id = $1) old
         where p.id = $1
        returning old.avatar_path
        """,
        user.id,
        path,
    )
    if old:
        await auth.remove_objects(AVATAR_BUCKET, [old])
    return await _load(conn, user.id)


@router.delete("/avatar", response_model=ProfileResponse)
async def remove_avatar(user: Active, conn: Conn, auth: Auth) -> ProfileResponse:
    old = await conn.fetchval("select avatar_path from public.profiles where id = $1", user.id)
    if old:
        await conn.execute("update public.profiles set avatar_path = null where id = $1", user.id)
        await auth.remove_objects(AVATAR_BUCKET, [old])
    return await _load(conn, user.id)


# ---- phones that receive notifications ----------------------------------------


class PushTokenRequest(BaseModel):
    token: str = Field(min_length=10, max_length=200, pattern=r"^ExponentPushToken\[.+\]$")
    platform: str | None = Field(default=None, pattern=r"^(ios|android)$")


@router.post("/push-tokens", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/hour")
async def add_push_token(request: Request, body: PushTokenRequest, user: Active, conn: Conn):
    """Remember this phone. A phone belongs to the last account that signed in on it."""
    await conn.execute(
        """
        insert into public.push_tokens (token, user_id, platform)
        values ($1, $2, $3)
        on conflict (token) do update
          set user_id = excluded.user_id, platform = excluded.platform, last_seen_at = now()
        """,
        body.token,
        user.id,
        body.platform,
    )


@router.post("/push-tokens/remove", status_code=status.HTTP_204_NO_CONTENT)
async def remove_push_token(
    body: PushTokenRequest, user: Annotated[CurrentUser, Depends(get_current_user)], conn: Conn
):
    """Stop notifications on this phone (used when logging out)."""
    await conn.execute(
        "delete from public.push_tokens where token = $1 and user_id = $2", body.token, user.id
    )


# ---- wallet (cash payments) ----------------------------------------------------


class MoneyTotal(BaseModel):
    currency: str
    amount: float
    trips: int


class WalletEntry(BaseModel):
    booking_id: str
    role: str  # "driver" = money received, "passenger" = money paid
    amount: float
    currency: str
    paid_at: str
    other_name: str
    origin_name: str
    destination_name: str


class WalletResponse(BaseModel):
    earned: list[MoneyTotal]
    spent: list[MoneyTotal]
    recent: list[WalletEntry]


@router.get("/wallet", response_model=WalletResponse)
async def wallet(user: Active, conn: Conn) -> WalletResponse:
    """Cash received as a driver and paid as a passenger (bookings marked as paid)."""
    rows = await conn.fetch(
        """
        select b.id::text as booking_id,
               case when r.driver_id = $1 then 'driver' else 'passenger' end as role,
               (b.seats * r.price_per_seat) as amount, r.currency::text as currency,
               b.paid_at, r.origin_name, r.destination_name,
               case when r.driver_id = $1 then p.full_name else d.full_name end as other_name
          from public.bookings b
          join public.rides r on r.id = b.ride_id
          join public.profiles p on p.id = b.passenger_id
          join public.profiles d on d.id = r.driver_id
         where b.paid_at is not null and (r.driver_id = $1 or b.passenger_id = $1)
         order by b.paid_at desc
        """,
        user.id,
    )
    totals: dict[tuple[str, str], list] = {}
    for r in rows:
        entry = totals.setdefault((r["role"], r["currency"]), [Decimal(0), 0])
        entry[0] += r["amount"]
        entry[1] += 1

    def pick(role: str) -> list[MoneyTotal]:
        return [
            MoneyTotal(currency=cur, amount=float(v[0]), trips=v[1])
            for (rl, cur), v in totals.items()
            if rl == role
        ]

    return WalletResponse(
        earned=pick("driver"),
        spent=pick("passenger"),
        recent=[
            WalletEntry(
                booking_id=r["booking_id"],
                role=r["role"],
                amount=float(r["amount"]),
                currency=r["currency"],
                paid_at=r["paid_at"].isoformat(),
                other_name=r["other_name"],
                origin_name=r["origin_name"],
                destination_name=r["destination_name"],
            )
            for r in rows[:30]
        ],
    )


# ---- account deletion -----------------------------------------------------------


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def delete_me(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    conn: Conn,
    auth: Auth,
) -> None:
    """Deactivate now; face photo, name, email and ride history are purged after 1 year."""
    banned = await auth.ban_user(str(user.id))
    if not banned.ok:
        raise AppError(502, "DELETE_FAILED", "Could not delete the account. Try again")
    await conn.execute(
        """
        update public.profiles
           set status = 'deleted', deleted_at = now()
         where id = $1 and status <> 'deleted'
        """,
        user.id,
    )
    await conn.execute("delete from public.push_tokens where user_id = $1", user.id)
    await cancel_everything_for_user(conn, user.id)
    await auth.logout(user.access_token, scope="global")
