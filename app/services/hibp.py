"""Leaked password check with the Have I Been Pwned range API.

Only the first 5 characters of the SHA-1 hash leave the server
(k-anonymity), so the password itself is never sent anywhere.
"""

import hashlib
import logging

import httpx

logger = logging.getLogger(__name__)

HIBP_URL = "https://api.pwnedpasswords.com/range/{prefix}"


async def is_password_leaked(password: str, client: httpx.AsyncClient | None = None) -> bool:
    digest = hashlib.sha1(password.encode("utf-8"), usedforsecurity=False).hexdigest().upper()
    prefix, suffix = digest[:5], digest[5:]
    owns_client = client is None
    http = client or httpx.AsyncClient(timeout=4.0)
    try:
        response = await http.get(
            HIBP_URL.format(prefix=prefix),
            headers={"Add-Padding": "true", "User-Agent": "RideShare-Backend"},
        )
        response.raise_for_status()
    except httpx.HTTPError:
        # Fail open so an outage does not block sign-ups; the local rules still apply.
        logger.warning("Breached-password lookup unavailable")
        return False
    finally:
        if owns_client:
            await http.aclose()

    for line in response.text.splitlines():
        candidate, _, count = line.partition(":")
        if candidate.strip() == suffix and count.strip() not in ("", "0"):
            return True
    return False
