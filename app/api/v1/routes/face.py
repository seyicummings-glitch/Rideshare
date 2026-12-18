"""Mandatory live selfie with liveness challenge."""

import asyncio
import json
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, get_current_user
from app.db import get_connection
from app.schemas.face import ChallengeResponse, FaceVerifyResponse
from app.services.liveness import (
    CHALLENGE_TTL_SECONDS,
    MAX_FRAME_BYTES,
    Frame,
    LivenessError,
    LivenessSubmission,
    ServerProvider,
    get_provider,
    new_challenge,
    pose_matches,
    run_liveness,
)
from app.services.supabase_auth import SupabaseAuth, get_supabase_auth

router = APIRouter(prefix="/face", tags=["face verification"])

FACE_BUCKET = "face-photos"
MAX_FAILED_PER_DAY = 10

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
User = Annotated[CurrentUser, Depends(get_current_user)]


def _require_pending_face(user: CurrentUser) -> None:
    if not user.signup_validated:
        raise AppError(403, "ACCOUNT_INVALID", "This account cannot be used")
    if user.status == "active":
        raise AppError(409, "ALREADY_VERIFIED", "Your face is already verified")
    if user.status != "pending_face":
        raise AppError(403, "EMAIL_NOT_VERIFIED", "Verify your email first")


@router.post("/challenge", response_model=ChallengeResponse)
@limiter.limit("10/hour")
async def create_challenge(request: Request, user: User, conn: Conn) -> ChallengeResponse:
    _require_pending_face(user)
    failed_today = await conn.fetchval(
        """
        select count(*) from public.face_verifications
         where user_id = $1 and status = 'failed' and created_at > now() - interval '1 day'
        """,
        user.id,
    )
    if failed_today >= MAX_FAILED_PER_DAY:
        raise AppError(429, "TOO_MANY_ATTEMPTS", "Too many attempts today. Try again tomorrow")

    actions = new_challenge()
    row = await conn.fetchrow(
        """
        insert into public.liveness_sessions (user_id, purpose, actions, expires_at)
        values ($1, 'account', $2, now() + make_interval(secs => $3))
        returning id, expires_at
        """,
        user.id,
        actions,
        CHALLENGE_TTL_SECONDS,
    )
    return ChallengeResponse(session_id=row["id"], actions=actions, expires_at=row["expires_at"])


async def _read_frame(upload: UploadFile) -> bytes:
    content = await upload.read(MAX_FRAME_BYTES + 1)
    if len(content) > MAX_FRAME_BYTES:
        raise AppError(413, "FRAME_TOO_LARGE", "Photo is too large")
    return content


@router.post("/pose")
@limiter.limit("600/hour")
async def read_pose(
    request: Request,
    user: User,
    settings: Annotated[Settings, Depends(get_settings)],
    frame: Annotated[UploadFile, File(description="one small live photo, not stored")],
) -> dict:
    """Live guidance while scanning: what the camera sees right now. Nothing is saved."""
    _require_pending_face(user)
    provider = get_provider(settings)
    if not isinstance(provider, ServerProvider):
        raise AppError(501, "NOT_AVAILABLE", "Live scanning is not available")
    content = await _read_frame(frame)
    try:
        reading = await asyncio.to_thread(provider.read_face, content)
    except LivenessError as exc:
        raise AppError(422, exc.reason, "Could not read the photo") from exc
    return {
        "faces": reading["face_count"],
        "yaw": round(reading["yaw"], 1),
        "pitch": round(reading["pitch"], 1),
        "smile": round(reading.get("smile") or 0.0, 2),
        "matches": pose_matches(reading),
    }


@router.post("/verify", response_model=FaceVerifyResponse)
@limiter.limit("10/hour")
async def verify_face(
    request: Request,
    user: User,
    conn: Conn,
    auth: Annotated[SupabaseAuth, Depends(get_supabase_auth)],
    settings: Annotated[Settings, Depends(get_settings)],
    session_id: Annotated[UUID, Form()],
    metadata: Annotated[str, Form(description="JSON: {frames: [FrameMetrics, ...]}")],
    frames: Annotated[list[UploadFile], File(description="neutral selfie first, then one per action")],
) -> FaceVerifyResponse:
    _require_pending_face(user)

    try:
        submission = LivenessSubmission.model_validate_json(metadata)
    except ValidationError as exc:
        raise AppError(422, "VALIDATION_ERROR", "Invalid photo data") from exc
    if len(submission.frames) != len(frames):
        raise AppError(422, "VALIDATION_ERROR", "Photo count does not match")

    # Each challenge can be used once, and only before it expires.
    session = await conn.fetchrow(
        """
        update public.liveness_sessions
           set used_at = now()
         where id = $1 and user_id = $2 and used_at is null and expires_at > now()
        returning actions
        """,
        session_id,
        user.id,
    )
    if session is None:
        raise AppError(400, "CHALLENGE_INVALID", "The check expired. Start again")

    contents = [await _read_frame(upload) for upload in frames]
    parsed = [Frame(metrics=m, content=c) for m, c in zip(submission.frames, contents, strict=True)]
    provider = get_provider(settings)
    result = await run_liveness(parsed, list(session["actions"]), provider)
    taken_at = datetime.now(UTC)

    if not result.passed:
        await conn.execute(
            """
            insert into public.face_verifications
              (user_id, session_id, status, taken_at, provider, scores, failure_reason)
            values ($1, $2, 'failed', $3, $4, '{}'::jsonb, $5)
            """,
            user.id,
            session_id,
            taken_at,
            provider.name,
            result.reason,
        )
        return FaceVerifyResponse(passed=False, reason=result.reason, account_status=user.status)

    # Only the neutral selfie is stored; the pose photos are discarded.
    path = f"{user.id}/{taken_at:%Y%m%dT%H%M%SZ}.jpg"
    upload = await auth.upload_object(FACE_BUCKET, path, parsed[0].content, "image/jpeg")
    if not upload.ok:
        raise AppError(502, "STORAGE_ERROR", "Could not save the photo. Try again")

    async with conn.transaction():
        await conn.execute(
            """
            insert into public.face_verifications
              (user_id, session_id, status, photo_path, taken_at, provider, scores)
            values ($1, $2, 'passed', $3, $4, $5, $6::jsonb)
            """,
            user.id,
            session_id,
            path,
            taken_at,
            provider.name,
            _json(result.scores),
        )
        updated = await conn.fetchval(
            """
            update public.profiles
               set face_photo = $2, face_verified_at = $3, status = 'active'
             where id = $1 and status = 'pending_face' and face_photo is null
            returning status
            """,
            user.id,
            path,
            taken_at,
        )
    if updated is None:
        raise AppError(409, "ALREADY_VERIFIED", "Your face is already verified")
    return FaceVerifyResponse(passed=True, account_status="active")


def _json(value: object) -> str:
    return json.dumps(value, default=str)
