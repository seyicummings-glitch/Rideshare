"""Admin endpoints. Every view of a face photo or licence photo is logged."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from app.core.errors import AppError
from app.core.security import CurrentUser, require_admin
from app.db import get_connection
from app.services.ride_rules import ADMIN_DECISIONS, OPEN_APPLICATION
from app.services.supabase_auth import SupabaseAuth, get_supabase_auth

router = APIRouter(prefix="/admin", tags=["admin"])

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
Admin = Annotated[CurrentUser, Depends(require_admin)]

SIGNED_URL_SECONDS = 60
DOCS_BUCKET = "driver-documents"


class FacePhotoResponse(BaseModel):
    url: str
    expires_in: int
    taken_at: str | None


@router.get("/users/{user_id}/face-photo", response_model=FacePhotoResponse)
async def view_face_photo(
    user_id: UUID,
    admin: Admin,
    conn: Conn,
    auth: Annotated[SupabaseAuth, Depends(get_supabase_auth)],
    reason: Annotated[str, Query(min_length=5, max_length=500)],
    report_id: Annotated[int | None, Query()] = None,
) -> FacePhotoResponse:
    row = await conn.fetchrow(
        "select face_photo, face_verified_at from public.profiles where id = $1", user_id
    )
    if row is None or not row["face_photo"]:
        raise AppError(404, "NOT_FOUND", "No face photo for this user")

    # Log first: if logging fails, the photo is not shown.
    await conn.execute(
        """
        insert into public.admin_access_logs (admin_id, target_user_id, resource, reason, report_id)
        values ($1, $2, 'face_photo', $3, $4)
        """,
        admin.id,
        user_id,
        reason,
        report_id,
    )
    url = await auth.signed_url("face-photos", row["face_photo"], SIGNED_URL_SECONDS)
    taken = row["face_verified_at"]
    return FacePhotoResponse(
        url=url,
        expires_in=SIGNED_URL_SECONDS,
        taken_at=taken.isoformat() if taken else None,
    )


# ------------------------------------------------------------ driver applications


class ApplicationListItem(BaseModel):
    id: int
    user_id: UUID
    full_name: str
    status: str
    license_number: str
    license_expiry: date
    admin_note: str | None
    created_at: datetime
    reviewed_at: datetime | None


class ApplicationDocumentsResponse(BaseModel):
    front_url: str
    back_url: str
    expires_in: int


class DecisionRequest(BaseModel):
    decision: Literal["under_review", "approve", "reject", "needs_info"]
    note: str | None = Field(default=None, max_length=1000)


@router.get("/driver-applications", response_model=list[ApplicationListItem])
async def list_driver_applications(
    admin: Admin,
    conn: Conn,
    status: Annotated[
        Literal["submitted", "under_review", "needs_info", "approved", "rejected"], Query()
    ] = "submitted",
) -> list[ApplicationListItem]:
    """Oldest first, so the queue is handled in order."""
    rows = await conn.fetch(
        """
        select a.id, a.user_id, p.full_name, a.status::text as status, a.license_number,
               a.license_expiry, a.admin_note, a.created_at, a.reviewed_at
          from public.driver_applications a
          join public.profiles p on p.id = a.user_id
         where a.status = $1::public.driver_status
         order by a.created_at
         limit 200
        """,
        status,
    )
    return [ApplicationListItem(**dict(r)) for r in rows]


@router.get(
    "/driver-applications/{application_id}/documents",
    response_model=ApplicationDocumentsResponse,
)
async def view_driver_documents(
    application_id: int,
    admin: Admin,
    conn: Conn,
    auth: Annotated[SupabaseAuth, Depends(get_supabase_auth)],
    reason: Annotated[str, Query(min_length=5, max_length=500)],
) -> ApplicationDocumentsResponse:
    """Licence photos. Every view is logged."""
    row = await conn.fetchrow(
        """
        select user_id, license_front_path, license_back_path
          from public.driver_applications where id = $1
        """,
        application_id,
    )
    if row is None:
        raise AppError(404, "NOT_FOUND", "Application not found")
    await conn.execute(
        """
        insert into public.admin_access_logs (admin_id, target_user_id, resource, reason)
        values ($1, $2, 'driver_documents', $3)
        """,
        admin.id,
        row["user_id"],
        reason,
    )
    front = await auth.signed_url(DOCS_BUCKET, row["license_front_path"], SIGNED_URL_SECONDS)
    back = await auth.signed_url(DOCS_BUCKET, row["license_back_path"], SIGNED_URL_SECONDS)
    return ApplicationDocumentsResponse(
        front_url=front, back_url=back, expires_in=SIGNED_URL_SECONDS
    )


@router.post("/driver-applications/{application_id}/decision", response_model=ApplicationListItem)
async def decide_driver_application(
    application_id: int, body: DecisionRequest, admin: Admin, conn: Conn
) -> ApplicationListItem:
    """Move an application on. Rejecting or asking for info needs a note for the user."""
    if body.decision in ("reject", "needs_info") and not (body.note and body.note.strip()):
        raise AppError(422, "NOTE_REQUIRED", "Tell the user why")
    new_status = ADMIN_DECISIONS[body.decision]
    async with conn.transaction():
        current = await conn.fetchrow(
            """
            select user_id, status::text as status from public.driver_applications
             where id = $1 for update
            """,
            application_id,
        )
        if current is None:
            raise AppError(404, "NOT_FOUND", "Application not found")
        if current["status"] not in OPEN_APPLICATION:
            raise AppError(409, "APPLICATION_CLOSED", "This application was already decided")
        if current["user_id"] == admin.id:
            raise AppError(403, "FORBIDDEN", "You cannot review your own application")
        await conn.execute(
            """
            update public.driver_applications
               set status = $2::public.driver_status, admin_note = coalesce($3, admin_note),
                   reviewed_by = $4, reviewed_at = now()
             where id = $1
            """,
            application_id,
            new_status,
            body.note.strip() if body.note else None,
            admin.id,
        )
        await conn.execute(
            """
            update public.profiles set driver_status = $2::public.driver_status
             where id = $1 and driver_status <> 'suspended'
            """,
            current["user_id"],
            new_status,
        )
    return await _application_by_id(conn, application_id)


async def _application_by_id(
    conn: asyncpg.Connection, application_id: int
) -> ApplicationListItem:
    row = await conn.fetchrow(
        """
        select a.id, a.user_id, p.full_name, a.status::text as status, a.license_number,
               a.license_expiry, a.admin_note, a.created_at, a.reviewed_at
          from public.driver_applications a
          join public.profiles p on p.id = a.user_id
         where a.id = $1
        """,
        application_id,
    )
    return ApplicationListItem(**dict(row))
