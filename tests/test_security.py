import os
import time
import uuid

import jwt
import pytest

from app.core.errors import AppError
from app.core.security import decode_access_token

SECRET = os.environ["SUPABASE_JWT_SECRET"]


def _token(**overrides: object) -> str:
    claims = {
        "sub": str(uuid.uuid4()),
        "aud": "authenticated",
        "exp": int(time.time()) + 600,
        "email": "a@b.com",
    }
    claims.update(overrides)
    return jwt.encode(claims, SECRET, algorithm="HS256")


def test_valid_token() -> None:
    assert decode_access_token(_token())["email"] == "a@b.com"


def test_token_issued_a_moment_ahead_of_our_clock_is_accepted() -> None:
    assert decode_access_token(_token(iat=int(time.time()) + 2))["email"] == "a@b.com"


def test_expired_token_rejected() -> None:
    with pytest.raises(AppError) as exc:
        decode_access_token(_token(exp=int(time.time()) - 10))
    assert exc.value.status_code == 401


def test_bad_signature_rejected() -> None:
    forged = jwt.encode(
        {"sub": "x", "aud": "authenticated", "exp": int(time.time()) + 60},
        "another-secret-another-secret-another",
        algorithm="HS256",
    )
    with pytest.raises(AppError) as exc:
        decode_access_token(forged)
    assert exc.value.status_code == 401


def test_wrong_audience_rejected() -> None:
    with pytest.raises(AppError):
        decode_access_token(_token(aud="anon"))
