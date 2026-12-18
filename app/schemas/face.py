from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class ChallengeResponse(BaseModel):
    session_id: UUID
    actions: list[str]
    expires_at: datetime


class FaceVerifyResponse(BaseModel):
    passed: bool
    reason: str | None = None
    account_status: str
