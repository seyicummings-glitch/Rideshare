"""JWT verification and user dependencies.

Every protected route verifies the Supabase access token's signature and
expiry. Invalid or missing tokens get 401.
"""

from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any
from uuid import UUID

import asyncpg
import jwt
from fastapi import Depends, Header

from app.core.config import get_settings
from app.core.errors import AppError
from app.db import get_connection


@dataclass(frozen=True)
class TokenUser:
    id: UUID
    email: str
    access_token: str


@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    email: str
    full_name: str
    status: str
    role: str
    driver_status: str
    signup_validated: bool
    access_token: str

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"


def _unauthorized(message: str = "Authentication required") -> AppError:
    return AppError(401, "UNAUTHORIZED", message, headers={"WWW-Authenticate": "Bearer"})


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    settings = get_settings()
    return jwt.PyJWKClient(
        f"{settings.supabase_url}/auth/v1/.well-known/jwks.json",
        cache_keys=True,
        lifespan=600,
    )


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    # The issued-at time is not checked: this server and Supabase never agree to the
    # exact second, so a token issued a moment ago can look like it comes from the
    # future. Expiry is still checked strictly.
    options = {"require": ["exp", "sub", "aud"], "verify_iat": False}
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") == "HS256":
            if not settings.supabase_jwt_secret:
                raise _unauthorized("Invalid token")
            return jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                options=options,
            )
        signing_key = _jwks_client().get_signing_key_from_jwt(token)
        return jwt.decode(
            token,
            signing_key.key,
            algorithms=["ES256", "RS256"],
            audience="authenticated",
            options=options,
        )
    except jwt.ExpiredSignatureError as exc:
        raise _unauthorized("Token expired") from exc
    except (jwt.InvalidTokenError, jwt.PyJWKClientError) as exc:
        raise _unauthorized("Invalid token") from exc


async def get_token_user(
    authorization: Annotated[str | None, Header()] = None,
) -> TokenUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _unauthorized()
    token = authorization.split(" ", 1)[1].strip()
    claims = decode_access_token(token)
    try:
        user_id = UUID(claims["sub"])
    except (KeyError, ValueError) as exc:
        raise _unauthorized("Invalid token") from exc
    return TokenUser(id=user_id, email=str(claims.get("email", "")), access_token=token)


async def get_current_user(
    token_user: Annotated[TokenUser, Depends(get_token_user)],
    conn: Annotated[asyncpg.Connection, Depends(get_connection)],
) -> CurrentUser:
    row = await conn.fetchrow(
        """
        select id, email, full_name, status, role, driver_status, signup_validated_at
          from public.profiles
         where id = $1
        """,
        token_user.id,
    )
    if row is None:
        raise _unauthorized("Account not found")
    if row["status"] == "deleted":
        raise _unauthorized("Account deleted")
    if row["status"] == "suspended":
        raise AppError(403, "ACCOUNT_SUSPENDED", "Your account is suspended")
    return CurrentUser(
        id=row["id"],
        email=row["email"],
        full_name=row["full_name"],
        status=row["status"],
        role=row["role"],
        driver_status=row["driver_status"],
        signup_validated=row["signup_validated_at"] is not None,
        access_token=token_user.access_token,
    )


async def require_active_user(
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> CurrentUser:
    """Every app feature requires a verified email and a passed face check."""
    if user.status == "pending_face":
        raise AppError(403, "FACE_VERIFICATION_REQUIRED", "Take a live selfie to continue")
    if user.status != "active":
        raise AppError(403, "ACCOUNT_INACTIVE", "Your account is not active")
    return user


async def require_admin(
    user: Annotated[CurrentUser, Depends(require_active_user)],
) -> CurrentUser:
    if not user.is_admin:
        raise AppError(403, "FORBIDDEN", "Admin access required")
    return user
