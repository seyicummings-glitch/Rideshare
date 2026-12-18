"""Scheduled jobs, called by an external scheduler with the cron secret."""

import hmac
import logging
from typing import Annotated

import asyncpg
from fastapi import APIRouter, Depends, Header

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db import get_connection
from app.services.supabase_auth import SupabaseAuth, get_supabase_auth

router = APIRouter(prefix="/internal", tags=["internal"], include_in_schema=False)
logger = logging.getLogger(__name__)

RETENTION = "1 year"


def _check_secret(secret: str | None, settings: Settings) -> None:
    if not secret or not hmac.compare_digest(secret, settings.cron_secret):
        raise AppError(401, "UNAUTHORIZED", "Invalid job secret")


@router.post("/jobs/purge-deleted-accounts")
async def purge_deleted_accounts(
    conn: Annotated[asyncpg.Connection, Depends(get_connection)],
    auth: Annotated[SupabaseAuth, Depends(get_supabase_auth)],
    settings: Annotated[Settings, Depends(get_settings)],
    x_cron_secret: Annotated[str | None, Header()] = None,
) -> dict[str, int]:
    """Delete accounts 1 year after the user deleted them (KVKK / GDPR retention)."""
    _check_secret(x_cron_secret, settings)
    rows = await conn.fetch(
        f"""
        select p.id, coalesce(array_agg(f.photo_path) filter (where f.photo_path is not null),
                              '{{}}') as photos
          from public.profiles p
          left join public.face_verifications f on f.user_id = p.id
         where p.status = 'deleted' and p.deleted_at < now() - interval '{RETENTION}'
         group by p.id
         limit 200
        """  # noqa: S608
    )
    purged = 0
    for row in rows:
        photos = list(row["photos"])
        if photos:
            removed = await auth.remove_objects("face-photos", photos)
            if not removed.ok:
                logger.error("Could not remove photos for %s", row["id"])
                continue
        deleted = await auth.delete_user(str(row["id"]))
        if deleted.ok or deleted.status_code == 404:
            # Deleting the auth user cascades to the profile and its rows.
            await conn.execute("delete from public.profiles where id = $1", row["id"])
            purged += 1
    return {"purged": purged}
