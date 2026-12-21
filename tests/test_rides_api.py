import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import app
from app.schemas.rides import BookingCreateRequest, RideCreateRequest, VehicleCreateRequest
from app.services.rides_repo import ride_from_row

# No `with`: the lifespan (database connection) does not run.
client = TestClient(app)

RIDE = {
    "vehicle_id": str(uuid.uuid4()),
    "origin": {"name": "Girne", "lat": 35.34, "lng": 33.32},
    "destination": {"name": "Lefkosa", "lat": 35.19, "lng": 33.36},
    "departure_at": "2027-01-10T08:00:00+03:00",
    "seats": 3,
    "price_per_seat": 150,
}


# ----------------------------------------------------------------- auth required


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/api/v1/driver/application"),
        ("get", "/api/v1/driver/vehicles"),
        ("post", "/api/v1/driver/vehicles"),
        ("post", "/api/v1/rides"),
        ("get", "/api/v1/rides/search?from_lat=1&from_lng=1&to_lat=1&to_lng=1"),
        ("get", "/api/v1/rides/mine"),
        ("get", f"/api/v1/rides/{uuid.uuid4()}"),
        ("post", f"/api/v1/rides/{uuid.uuid4()}/bookings"),
        ("get", "/api/v1/bookings/mine"),
        ("post", f"/api/v1/bookings/{uuid.uuid4()}/cancel"),
        ("get", "/api/v1/admin/driver-applications"),
    ],
)
def test_new_endpoints_require_login(method: str, path: str) -> None:
    response = getattr(client, method)(path)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"


def test_endpoints_are_documented() -> None:
    paths = client.get("/api/v1/openapi.json").json()["paths"]
    for path in (
        "/api/v1/driver/application",
        "/api/v1/driver/vehicles",
        "/api/v1/rides",
        "/api/v1/rides/search",
        "/api/v1/rides/{ride_id}/bookings",
        "/api/v1/bookings/{booking_id}/accept",
        "/api/v1/admin/driver-applications/{application_id}/decision",
    ):
        assert path in paths


# ----------------------------------------------------------------- request checks


def test_ride_needs_timezone() -> None:
    with pytest.raises(ValidationError):
        RideCreateRequest(**{**RIDE, "departure_at": "2027-01-10T08:00:00"})


def test_ride_rejects_bad_coordinates_and_currency() -> None:
    with pytest.raises(ValidationError):
        RideCreateRequest(**{**RIDE, "origin": {"name": "X Place", "lat": 95, "lng": 0}})
    with pytest.raises(ValidationError):
        RideCreateRequest(**{**RIDE, "currency": "BTC"})


def test_ride_price_rounded_and_notes_trimmed() -> None:
    ride = RideCreateRequest(**{**RIDE, "price_per_seat": 99.999, "notes": "   "})
    assert ride.price_per_seat == 100.0
    assert ride.notes is None
    assert ride.currency == "TRY"
    assert ride.instant_booking is True


def test_vehicle_plate_is_normalized() -> None:
    vehicle = VehicleCreateRequest(
        make=" Toyota ", model="Corolla", color="White", year=2019, plate="ab 123", seats=4
    )
    assert vehicle.plate == "AB123"
    assert vehicle.make == "Toyota"
    with pytest.raises(ValidationError):
        VehicleCreateRequest(make="A", model="B", color="C", year=2019, plate="--", seats=4)
    with pytest.raises(ValidationError):
        VehicleCreateRequest(make="A", model="B", color="C", year=2019, plate="AB1", seats=9)


def test_booking_seat_limits() -> None:
    assert BookingCreateRequest().seats == 1
    with pytest.raises(ValidationError):
        BookingCreateRequest(seats=0)


# ----------------------------------------------------------------- ride output


def _row(viewer_status: str | None, driver_id: uuid.UUID) -> dict:
    return {
        "id": uuid.uuid4(),
        "status": "scheduled",
        "origin_name": "Girne",
        "origin_lat": 35.34,
        "origin_lng": 33.32,
        "destination_name": "Lefkosa",
        "destination_lat": 35.19,
        "destination_lng": 33.36,
        "departure_at": datetime.now(UTC) + timedelta(hours=5),
        "seats_total": 3,
        "seats_available": 2,
        "price_per_seat": 150.0,
        "currency": "TRY",
        "instant_booking": True,
        "notes": None,
        "driver_id": driver_id,
        "driver_name": "Ayse",
        "driver_rating_avg": 4.8,
        "driver_rating_count": 12,
        "driver_avatar_path": None,
        "make": "Toyota",
        "model": "Corolla",
        "color": "White",
        "year": 2019,
        "plate": "AB123",
        "my_booking_id": uuid.uuid4() if viewer_status else None,
        "my_booking_status": viewer_status,
    }


def test_plate_hidden_from_strangers() -> None:
    driver = uuid.uuid4()
    stranger = uuid.uuid4()
    assert ride_from_row(_row(None, driver), stranger).vehicle.plate is None
    assert ride_from_row(_row("pending", driver), stranger).vehicle.plate is None
    assert ride_from_row(_row("confirmed", driver), stranger).vehicle.plate == "AB123"
    assert ride_from_row(_row(None, driver), driver).vehicle.plate == "AB123"
