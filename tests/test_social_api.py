import uuid

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api.v1.routes.messages import SendRequest
from app.api.v1.routes.ratings import RatingRequest
from app.main import app
from app.schemas.auth import ProfileUpdateRequest
from app.services.avatars import avatar_url

client = TestClient(app)


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", "/api/v1/me/avatar"),
        ("post", "/api/v1/me/push-tokens"),
        ("get", "/api/v1/me/wallet"),
        ("get", f"/api/v1/users/{uuid.uuid4()}"),
        ("get", "/api/v1/ratings/pending"),
        ("post", f"/api/v1/rides/{uuid.uuid4()}/ratings"),
        ("get", f"/api/v1/bookings/{uuid.uuid4()}/messages"),
        ("post", f"/api/v1/bookings/{uuid.uuid4()}/messages"),
        ("post", f"/api/v1/bookings/{uuid.uuid4()}/paid"),
        ("get", "/api/v1/messages/threads"),
        ("get", "/api/v1/notifications"),
        ("get", "/api/v1/notifications/counts"),
        ("post", "/api/v1/notifications/read"),
        ("get", "/api/v1/places/autocomplete?q=girne"),
        ("get", "/api/v1/places/reverse?lat=35&lng=33"),
    ],
)
def test_social_endpoints_require_login(method: str, path: str) -> None:
    response = getattr(client, method)(path)
    assert response.status_code == 401


def test_rating_score_must_be_one_to_five() -> None:
    for score in (0, 6):
        with pytest.raises(ValidationError):
            RatingRequest(ratee_id=uuid.uuid4(), score=score)
    assert RatingRequest(ratee_id=uuid.uuid4(), score=5, comment="  ").comment is None


def test_message_cannot_be_blank_or_too_long() -> None:
    with pytest.raises(ValidationError):
        SendRequest(body="   ")
    with pytest.raises(ValidationError):
        SendRequest(body="x" * 1001)
    assert SendRequest(body="  on my way  ").body == "on my way"


def test_profile_phone_is_checked() -> None:
    assert ProfileUpdateRequest(phone="+90 533 123 4567").phone == "+90 533 123 4567"
    with pytest.raises(ValidationError):
        ProfileUpdateRequest(phone="call me")


def test_avatar_url() -> None:
    assert avatar_url(None) is None
    assert avatar_url("abc/1.jpg").endswith("/storage/v1/object/public/avatars/abc/1.jpg")


def test_polyline_decoding() -> None:
    from app.api.v1.routes.maps import decode_polyline

    # Example from Google's documentation.
    points = decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")
    assert points == [(38.5, -120.2), (40.7, -120.95), (43.252, -126.453)]


def test_map_endpoints_need_login_except_page() -> None:
    assert client.get("/api/v1/maps/config").status_code == 401
    route = "/api/v1/maps/route?from_lat=1&from_lng=1&to_lat=2&to_lng=2"
    assert client.get(route).status_code == 401
