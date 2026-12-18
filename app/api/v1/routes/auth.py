"""Registration, login, logout, email verification and password reset."""

import html
import ipaddress
import logging
from typing import Annotated
from urllib.parse import urlencode, urlsplit

import asyncpg
from fastapi import APIRouter, Depends, Query, Request, status
from fastapi.responses import HTMLResponse

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import TokenUser, get_token_user
from app.db import get_connection
from app.schemas.auth import (
    EmailRequest,
    GoogleCompleteRequest,
    GoogleCompleteResponse,
    LoginRequest,
    MessageResponse,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    SessionResponse,
)
from app.services import lockout
from app.services.email_check import check_format, normalise_email, validate_real_email
from app.services.hibp import is_password_leaked
from app.services.password_policy import RULE_MESSAGES, Rule, check_password
from app.services.supabase_auth import SupabaseAuth, get_supabase_auth

router = APIRouter(prefix="/auth", tags=["auth"])
logger = logging.getLogger(__name__)

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
Auth = Annotated[SupabaseAuth, Depends(get_supabase_auth)]
Config = Annotated[Settings, Depends(get_settings)]


async def _enforce_password_policy(
    password: str, full_name: str, email: str, settings: Settings
) -> None:
    result = check_password(password, full_name, email)
    failed = list(result.failed)
    if not failed and settings.hibp_enabled and await is_password_leaked(password):
        failed.append(Rule.NOT_LEAKED)
    if failed:
        raise AppError(
            422,
            "PASSWORD_WEAK",
            "Your password is not strong enough",
            {
                "strength": result.strength.value,
                "failed_rules": [rule.value for rule in failed],
                "messages": [RULE_MESSAGES[rule] for rule in failed],
            },
        )


def _client_ip(request: Request) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    if not request.client:
        return None
    try:
        return ipaddress.ip_address(request.client.host)
    except ValueError:
        return None


def _email_exists_error() -> AppError:
    return AppError(
        409,
        "EMAIL_EXISTS",
        "An account with this email already exists",
        {"actions": ["login", "reset_password"]},
    )


@router.post("/register", status_code=status.HTTP_201_CREATED, response_model=MessageResponse)
@limiter.limit("5/minute;20/hour")
async def register(
    request: Request, body: RegisterRequest, conn: Conn, auth: Auth, settings: Config
) -> MessageResponse:
    if not (body.accept_terms and body.accept_privacy and body.accept_biometric_retention):
        raise AppError(422, "CONSENT_REQUIRED", "You must accept the terms to continue")

    email = await validate_real_email(body.email, check_mx=settings.check_mx)

    if await conn.fetchval("select 1 from public.profiles where email = $1", email):
        raise _email_exists_error()

    await _enforce_password_policy(body.password, body.full_name, email, settings)

    result = await auth.sign_up(
        email, body.password, body.full_name, settings.email_verified_redirect
    )
    if not result.ok:
        if result.error_code in ("user_already_exists", "email_exists"):
            raise _email_exists_error()
        if result.error_code == "weak_password":
            raise AppError(422, "PASSWORD_WEAK", "Your password is not strong enough")
        if result.status_code == 429:
            raise AppError(429, "RATE_LIMITED", "Too many attempts. Try again later")
        raise AppError(502, "REGISTRATION_FAILED", "Registration failed. Try again")

    user = result.data.get("user", result.data)
    # An existing address comes back as a user with no identities.
    if not user.get("identities"):
        raise _email_exists_error()
    user_id = user["id"]

    client_ip = _client_ip(request)
    async with conn.transaction():
        await conn.execute(
            """
            update public.profiles
               set signup_validated_at = now(), language = $2
             where id = $1
            """,
            user_id,
            body.language,
        )
        await conn.executemany(
            """
            insert into public.consents (user_id, kind, version, ip_address)
            values ($1, $2, $3, $4)
            on conflict do nothing
            """,
            [
                (user_id, "terms", settings.terms_version, client_ip),
                (user_id, "privacy", settings.privacy_version, client_ip),
                (user_id, "biometric_retention", settings.biometric_version, client_ip),
            ],
        )

    return MessageResponse(
        message="We sent a verification link to your email. It expires in 24 hours."
    )


@router.post("/verification/resend", response_model=MessageResponse)
@limiter.limit("3/minute;10/hour")
async def resend_verification(
    request: Request, body: EmailRequest, auth: Auth, settings: Config
) -> MessageResponse:
    email = check_format(normalise_email(body.email))
    result = await auth.resend_signup(email, settings.email_verified_redirect)
    if not result.ok:
        logger.warning(
            "Verification email not sent: %s %s", result.status_code, result.error_code
        )
    return MessageResponse(message="If the account is waiting for verification, we sent a new link.")


@router.get("/email-verified", response_class=HTMLResponse, include_in_schema=False)
async def email_verified(request: Request) -> HTMLResponse:
    error = request.query_params.get("error_description") or request.query_params.get("error")
    if error:
        title = "Link expired or invalid"
        text = (
            "This verification link has expired or was already used. "
            "Open the RideShare app and request a new link."
        )
    else:
        title = "Email verified"
        text = "Your email is verified. Return to the RideShare app and log in."
    page = f"""<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)}</title>
<style>body{{font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;
color:#1a1a1a}}h1{{color:#0b6e4f}}</style></head>
<body><h1>{html.escape(title)}</h1><p>{html.escape(text)}</p></body></html>"""
    return HTMLResponse(page)


@router.post("/login", response_model=SessionResponse)
@limiter.limit("10/minute")
async def login(request: Request, body: LoginRequest, conn: Conn, auth: Auth) -> SessionResponse:
    email = normalise_email(body.email)

    wait = await lockout.seconds_until_unlocked(conn, email)
    if wait:
        raise AppError(
            423,
            "ACCOUNT_LOCKED",
            "Too many failed attempts. Try again in 15 minutes",
            {"retry_after_seconds": wait},
            headers={"Retry-After": str(wait)},
        )

    result = await auth.sign_in_with_password(email, body.password)

    if not result.ok:
        code = result.error_code
        if code == "email_not_confirmed":
            raise AppError(403, "EMAIL_NOT_VERIFIED", "Verify your email before logging in")
        if code == "user_banned":
            raise AppError(403, "ACCOUNT_DISABLED", "This account is disabled")
        if result.status_code == 429:
            raise AppError(429, "RATE_LIMITED", "Too many attempts. Try again later")
        if result.status_code in (400, 401):
            attempts_left, locked = await lockout.register_failure(conn, email)
            if locked:
                raise AppError(
                    423,
                    "ACCOUNT_LOCKED",
                    "Too many failed attempts. Try again in 15 minutes",
                    {"retry_after_seconds": int(lockout.LOCK_DURATION.total_seconds())},
                )
            raise AppError(
                401,
                "INVALID_CREDENTIALS",
                "Incorrect email or password",
                {"attempts_left": attempts_left},
            )
        raise AppError(502, "LOGIN_FAILED", "Login failed. Try again")

    await lockout.reset(conn, email)
    data = result.data
    user_id = data["user"]["id"]
    profile = await conn.fetchrow(
        "select status, signup_validated_at from public.profiles where id = $1", user_id
    )
    if profile is None or profile["signup_validated_at"] is None:
        # Accounts created outside the app's registration flow are not usable.
        await auth.logout(data["access_token"])
        raise AppError(403, "ACCOUNT_INVALID", "This account cannot be used. Register in the app")
    if profile["status"] == "deleted":
        await auth.logout(data["access_token"])
        raise AppError(403, "ACCOUNT_DISABLED", "This account is disabled")

    return SessionResponse(
        access_token=data["access_token"],
        refresh_token=data["refresh_token"],
        expires_in=int(data.get("expires_in", 3600)),
        expires_at=data.get("expires_at"),
        account_status=profile["status"],
    )


@router.post("/refresh", response_model=SessionResponse)
@limiter.limit("30/minute")
async def refresh(
    request: Request, body: RefreshRequest, conn: Conn, auth: Auth
) -> SessionResponse:
    """Swap a refresh token for a new session, so the app stays logged in."""
    result = await auth.refresh_session(body.refresh_token)
    if not result.ok or "access_token" not in result.data:
        raise AppError(401, "SESSION_EXPIRED", "Your session expired. Log in again")
    data = result.data
    status_value = await conn.fetchval(
        "select status::text from public.profiles where id = $1", data["user"]["id"]
    )
    if status_value is None or status_value == "deleted":
        await auth.logout(data["access_token"])
        raise AppError(401, "SESSION_EXPIRED", "Your session expired. Log in again")
    return SessionResponse(
        access_token=data["access_token"],
        refresh_token=data["refresh_token"],
        expires_in=int(data.get("expires_in", 3600)),
        expires_at=data.get("expires_at"),
        account_status=status_value,
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(user: Annotated[TokenUser, Depends(get_token_user)], auth: Auth) -> None:
    await auth.logout(user.access_token)


@router.post("/password/forgot", response_model=MessageResponse)
@limiter.limit("3/minute;10/hour")
async def forgot_password(request: Request, body: EmailRequest, auth: Auth) -> MessageResponse:
    email = check_format(normalise_email(body.email))
    result = await auth.recover(email)
    if not result.ok:
        # Logged for us only (e.g. Supabase's hourly email limit); the user gets the same answer.
        logger.warning(
            "Password reset email not sent: %s %s", result.status_code, result.error_code
        )
    # Same answer whether or not the account exists.
    return MessageResponse(message="If an account exists for this email, we sent a reset code.")


@router.post("/password/reset", response_model=MessageResponse)
@limiter.limit("5/minute;20/hour")
async def reset_password(
    request: Request, body: ResetPasswordRequest, conn: Conn, auth: Auth, settings: Config
) -> MessageResponse:
    email = check_format(normalise_email(body.email))
    full_name = await conn.fetchval(
        "select full_name from public.profiles where email = $1", email
    )
    await _enforce_password_policy(body.new_password, full_name or "", email, settings)

    verified = await auth.verify_recovery_code(email, body.code)
    token = verified.data.get("access_token")
    if not verified.ok or not token:
        raise AppError(400, "RESET_CODE_INVALID", "The code is wrong or has expired")

    updated = await auth.update_password(token, body.new_password)
    if not updated.ok:
        if updated.error_code == "same_password":
            raise AppError(
                422, "PASSWORD_SAME", "Choose a password different from your current one"
            )
        raise AppError(502, "RESET_FAILED", "Could not reset the password. Try again")

    # Sign out every device after a reset and clear any lock.
    await auth.logout(token, scope="global")
    await lockout.reset(conn, email)
    return MessageResponse(message="Your password was changed. Log in with the new password.")


# ---- Google sign-in ------------------------------------------------------------
# The app opens the returned URL in a browser. Supabase signs the person in with
# Google and sends them back to the app with a session, which the app then passes
# to /auth/google/complete.

APP_REDIRECT_SCHEMES = ("rideshare", "exp")


@router.get("/google/url")
@limiter.limit("20/minute")
async def google_url(
    request: Request, settings: Config, redirect_to: Annotated[str, Query(max_length=300)]
) -> dict[str, str]:
    if urlsplit(redirect_to).scheme not in APP_REDIRECT_SCHEMES:
        raise AppError(422, "VALIDATION_ERROR", "Invalid return address")
    query = urlencode({"provider": "google", "redirect_to": redirect_to})
    return {"url": f"{settings.supabase_url}/auth/v1/authorize?{query}"}


@router.post("/google/complete", response_model=GoogleCompleteResponse)
@limiter.limit("20/minute")
async def google_complete(
    request: Request,
    body: GoogleCompleteRequest,
    conn: Conn,
    settings: Config,
    token_user: Annotated[TokenUser, Depends(get_token_user)],
) -> GoogleCompleteResponse:
    """First Google sign-in: record the member's agreement, like registration does."""
    profile = await conn.fetchrow(
        "select status, signup_validated_at from public.profiles where id = $1", token_user.id
    )
    if profile is None:
        raise AppError(403, "ACCOUNT_INVALID", "This account cannot be used")
    if profile["status"] == "deleted":
        raise AppError(403, "ACCOUNT_DISABLED", "This account is disabled")
    if profile["signup_validated_at"] is not None:
        return GoogleCompleteResponse(needs_consent=False, account_status=profile["status"])
    if not body.accept_all:
        return GoogleCompleteResponse(needs_consent=True)

    client_ip = _client_ip(request)
    async with conn.transaction():
        status_now = await conn.fetchval(
            """
            update public.profiles
               set signup_validated_at = now(), language = $2
             where id = $1
            returning status
            """,
            token_user.id,
            body.language,
        )
        await conn.executemany(
            """
            insert into public.consents (user_id, kind, version, ip_address)
            values ($1, $2, $3, $4)
            on conflict do nothing
            """,
            [
                (token_user.id, "terms", settings.terms_version, client_ip),
                (token_user.id, "privacy", settings.privacy_version, client_ip),
                (token_user.id, "biometric_retention", settings.biometric_version, client_ip),
            ],
        )
    return GoogleCompleteResponse(needs_consent=False, account_status=status_now)
