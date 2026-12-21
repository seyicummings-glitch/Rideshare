import uuid

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api.v1.routes.requests import OfferCreate, RequestCreate
from app.main import app

client = TestClient(app)

REQUEST = {
    "origin": {"name": "Girne", "lat": 35.34, "lng": 33.32},
    "destination": {"name": "Lefkosa", "lat": 35.19, "lng": 33.36},
    "seats": 2,
}


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", "/api/v1/ride-requests"),
        ("get", "/api/v1/ride-requests/mine"),
        ("get", "/api/v1/ride-requests/nearby?lat=35&lng=33"),
        ("get", f"/api/v1/ride-requests/{uuid.uuid4()}"),
        ("post", f"/api/v1/ride-requests/{uuid.uuid4()}/offers"),
        ("post", f"/api/v1/ride-requests/{uuid.uuid4()}/cancel"),
        ("post", f"/api/v1/ride-requests/offers/{uuid.uuid4()}/accept"),
        ("post", f"/api/v1/ride-requests/offers/{uuid.uuid4()}/decline"),
        ("post", f"/api/v1/ride-requests/offers/{uuid.uuid4()}/withdraw"),
    ],
)
def test_ride_requests_need_login(method: str, path: str) -> None:
    assert getattr(client, method)(path).status_code == 401


def test_request_is_checked() -> None:
    body = RequestCreate(**{**REQUEST, "notes": "  big   bag  "})
    assert body.notes == "big bag"
    with pytest.raises(ValidationError):
        RequestCreate(**{**REQUEST, "seats": 9})
    with pytest.raises(ValidationError):
        RequestCreate(**{**REQUEST, "seats": 0})
    # The passenger does not send a price or a time: extra fields are ignored.
    body = RequestCreate(**{**REQUEST, "price_per_seat": 5, "departure_at": "2030-01-01T00:00:00Z"})
    assert not hasattr(body, "price_per_seat")


def test_offer_is_checked() -> None:
    offer = OfferCreate(vehicle_id=uuid.uuid4(), price_per_seat=150.555)
    assert offer.price_per_seat == 150.56
    assert offer.currency == "TRY"
    with pytest.raises(ValidationError):
        OfferCreate(vehicle_id=uuid.uuid4(), price_per_seat=20000)
    with pytest.raises(ValidationError):
        OfferCreate(vehicle_id=uuid.uuid4(), price_per_seat=100, currency="BTC")
