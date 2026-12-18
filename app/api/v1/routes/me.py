"""The signed-in user's own profile and account deletion."""

from typing import Annotated

import asyncpg
from fastapi import APIRouter, Depends, status

from app.core.errors import AppError
from app.core.security import CurrentUser, get_current_user, require_active_user
from app.db import get_connection
from app.schemas.auth import ProfileResponse, ProfileUpdateRequest
from app.services.rides_repo import cancel_everything_for_user
from app.services.supabase_auth import SupabaseAuth, get_supabase_auth

router = APIRouter(prefix="/me", tags=["me"])

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]

PROFILE_COLUMNS = """
    id, full_name, email::text as email, status::text as status, role::text as role,
    driver_status::text as driver_status, language, country, face_verified_at,
    rating_avg::float8 as rating_avg, rating_count, created_at
"""


@router.get("", response_model=ProfileResponse)
async def get_me(user: Annotated[CurrentUser, Depends(get_current_user)], conn: Conn):
    row = await conn.fetchrow(
        f"select {PROFILE_COLUMNS} from public.profiles where id = $1",  # noqa: S608
        user.id,
    )
    return ProfileResponse(**dict(row))


@router.patch("", response_model=ProfileResponse)
async def update_me(
    body: ProfileUpdateRequest,
    user: Annotated[CurrentUser, Depends(require_active_user)],
    conn: Conn,
):
    row = await conn.fetchrow(
        f"""
        update public.profiles
           set language = coalesce($2, language),
               country = coalesce($3, country)
         where id = $1
        returning {PROFILE_COLUMNS}
        """,  # noqa: S608
        user.id,
        body.language,
        body.country,
    )
    return ProfileResponse(**dict(row))


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def delete_me(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    conn: Conn,
    auth: Annotated[SupabaseAuth, Depends(get_supabase_auth)],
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
    await cancel_everything_for_user(conn, user.id)
    await auth.logout(user.access_token, scope="global")
