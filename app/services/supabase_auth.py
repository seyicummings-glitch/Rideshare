"""Thin client for Supabase Auth (GoTrue) and Storage REST APIs."""

from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import get_settings
from app.core.errors import AppError


@dataclass
class AuthResult:
    status_code: int
    data: dict[str, Any]

    @property
    def ok(self) -> bool:
        return 200 <= self.status_code < 300

    @property
    def error_code(self) -> str:
        return str(self.data.get("error_code") or self.data.get("error") or "")

    @property
    def error_message(self) -> str:
        return str(
            self.data.get("msg")
            or self.data.get("error_description")
            or self.data.get("message")
            or ""
        )


def _is_legacy_jwt_key(key: str) -> bool:
    """Legacy anon/service_role keys are JWTs; new sb_publishable_/sb_secret_ keys are not."""
    return key.startswith("eyJ")


def _headers(key: str, access_token: str | None = None) -> dict[str, str]:
    """Supabase accepts both key kinds in `apikey`. Only a JWT may go in `Authorization`:
    the user's access token, or a legacy key. New keys sent as Bearer are rejected."""
    headers = {"apikey": key, "Content-Type": "application/json"}
    bearer = access_token or (key if _is_legacy_jwt_key(key) else None)
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    return headers


class SupabaseAuth:
    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        settings = get_settings()
        self._base = settings.supabase_url
        self._anon = settings.supabase_anon_key
        self._service = settings.supabase_service_role_key
        self._client = client or httpx.AsyncClient(timeout=10.0)

    async def aclose(self) -> None:
        await self._client.aclose()

    def _public_headers(self, access_token: str | None = None) -> dict[str, str]:
        return _headers(self._anon, access_token)

    def _service_headers(self) -> dict[str, str]:
        return _headers(self._service)

    async def _request(self, method: str, path: str, **kwargs: Any) -> AuthResult:
        try:
            response = await self._client.request(method, f"{self._base}{path}", **kwargs)
        except httpx.HTTPError as exc:
            raise AppError(
                503, "AUTH_UNAVAILABLE", "The service is unavailable. Try again"
            ) from exc
        try:
            data = response.json() if response.content else {}
        except ValueError:
            data = {}
        return AuthResult(response.status_code, data if isinstance(data, dict) else {})

    # ---- public auth endpoints -------------------------------------------------

    async def sign_up(
        self, email: str, password: str, full_name: str, redirect_to: str
    ) -> AuthResult:
        return await self._request(
            "POST",
            "/auth/v1/signup",
            params={"redirect_to": redirect_to},
            headers=self._public_headers(),
            json={"email": email, "password": password, "data": {"full_name": full_name}},
        )

    async def resend_signup(self, email: str, redirect_to: str) -> AuthResult:
        return await self._request(
            "POST",
            "/auth/v1/resend",
            params={"redirect_to": redirect_to},
            headers=self._public_headers(),
            json={"type": "signup", "email": email},
        )

    async def sign_in_with_password(self, email: str, password: str) -> AuthResult:
        return await self._request(
            "POST",
            "/auth/v1/token",
            params={"grant_type": "password"},
            headers=self._public_headers(),
            json={"email": email, "password": password},
        )

    async def refresh_session(self, refresh_token: str) -> AuthResult:
        return await self._request(
            "POST",
            "/auth/v1/token",
            params={"grant_type": "refresh_token"},
            headers=self._public_headers(),
            json={"refresh_token": refresh_token},
        )

    async def recover(self, email: str) -> AuthResult:
        return await self._request(
            "POST", "/auth/v1/recover", headers=self._public_headers(), json={"email": email}
        )

    async def verify_recovery_code(self, email: str, code: str) -> AuthResult:
        return await self._request(
            "POST",
            "/auth/v1/verify",
            headers=self._public_headers(),
            json={"type": "recovery", "email": email, "token": code},
        )

    async def update_password(self, access_token: str, password: str) -> AuthResult:
        return await self._request(
            "PUT",
            "/auth/v1/user",
            headers=self._public_headers(access_token),
            json={"password": password},
        )

    async def logout(self, access_token: str, scope: str = "local") -> AuthResult:
        return await self._request(
            "POST",
            "/auth/v1/logout",
            params={"scope": scope},
            headers=self._public_headers(access_token),
        )

    # ---- admin endpoints (service role) ------------------------------------------

    async def ban_user(self, user_id: str, duration: str = "876000h") -> AuthResult:
        return await self._request(
            "PUT",
            f"/auth/v1/admin/users/{user_id}",
            headers=self._service_headers(),
            json={"ban_duration": duration},
        )

    async def delete_user(self, user_id: str) -> AuthResult:
        return await self._request(
            "DELETE", f"/auth/v1/admin/users/{user_id}", headers=self._service_headers()
        )

    # ---- storage (service role) --------------------------------------------------

    async def upload_object(
        self, bucket: str, path: str, content: bytes, content_type: str
    ) -> AuthResult:
        headers = self._service_headers()
        headers["Content-Type"] = content_type
        headers["x-upsert"] = "false"
        return await self._request(
            "POST",
            f"/storage/v1/object/{bucket}/{quote(path)}",
            headers=headers,
            content=content,
        )

    async def remove_objects(self, bucket: str, paths: list[str]) -> AuthResult:
        return await self._request(
            "DELETE",
            f"/storage/v1/object/{bucket}",
            headers=self._service_headers(),
            json={"prefixes": paths},
        )

    async def signed_url(self, bucket: str, path: str, expires_in: int = 60) -> str:
        result = await self._request(
            "POST",
            f"/storage/v1/object/sign/{bucket}/{quote(path)}",
            headers=self._service_headers(),
            json={"expiresIn": expires_in},
        )
        signed = result.data.get("signedURL") or result.data.get("signedUrl")
        if not result.ok or not signed:
            raise AppError(502, "STORAGE_ERROR", "Could not open the file")
        return f"{self._base}/storage/v1{signed}"


_auth: SupabaseAuth | None = None


def get_supabase_auth() -> SupabaseAuth:
    global _auth
    if _auth is None:
        _auth = SupabaseAuth()
    return _auth


async def close_supabase_auth() -> None:
    global _auth
    if _auth is not None:
        await _auth.aclose()
        _auth = None
