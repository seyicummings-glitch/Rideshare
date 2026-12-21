from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field, field_validator

from app.services.ride_rules import normalize_plate

CURRENCIES = ("TRY", "EUR", "USD", "GBP")


def _clean_text(value: str) -> str:
    return " ".join(value.split())


# ---------------------------------------------------------------- drivers


class DriverApplicationResponse(BaseModel):
    id: int
    status: str
    license_holder_name: str | None
    license_number: str
    license_issued_on: date | None
    license_expiry: date
    date_of_birth: date | None = None
    vehicle_make: str | None = None
    vehicle_model: str | None = None
    vehicle_color: str | None = None
    vehicle_year: int | None = None
    vehicle_plate: str | None = None
    vehicle_seats: int | None = None
    admin_note: str | None
    created_at: datetime
    reviewed_at: datetime | None


class VehicleCreateRequest(BaseModel):
    make: str = Field(min_length=1, max_length=40)
    model: str = Field(min_length=1, max_length=40)
    color: str = Field(min_length=1, max_length=30)
    year: int = Field(ge=1980, le=2100)
    plate: str = Field(min_length=2, max_length=20)
    seats: int = Field(ge=1, le=8, description="Seats available to passengers")

    @field_validator("make", "model", "color")
    @classmethod
    def clean(cls, value: str) -> str:
        cleaned = _clean_text(value)
        if not cleaned:
            raise ValueError("Required")
        return cleaned

    @field_validator("plate")
    @classmethod
    def clean_plate(cls, value: str) -> str:
        plate = normalize_plate(value)
        if not 2 <= len(plate) <= 15:
            raise ValueError("Enter a valid plate number")
        return plate


class VehicleResponse(BaseModel):
    id: UUID
    make: str
    model: str
    color: str
    year: int
    plate: str
    seats: int


# ---------------------------------------------------------------- rides


class Place(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = _clean_text(value)
        if len(cleaned) < 2:
            raise ValueError("Enter a place name")
        return cleaned


class RideCreateRequest(BaseModel):
    vehicle_id: UUID
    origin: Place
    destination: Place
    departure_at: AwareDatetime
    seats: int = Field(ge=1, le=8)
    price_per_seat: float = Field(ge=0, le=10000)
    currency: Literal["TRY", "EUR", "USD", "GBP"] = "TRY"
    instant_booking: bool = True
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("price_per_seat")
    @classmethod
    def two_decimals(cls, value: float) -> float:
        return round(value, 2)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class PersonSummary(BaseModel):
    id: UUID
    full_name: str
    rating_avg: float
    rating_count: int
    avatar_url: str | None = None


class VehicleSummary(BaseModel):
    make: str
    model: str
    color: str
    year: int
    plate: str | None = Field(
        default=None, description="Shown only to the driver and confirmed passengers"
    )


class RideResponse(BaseModel):
    id: UUID
    status: str
    origin: Place
    destination: Place
    departure_at: datetime
    seats_total: int
    seats_available: int
    price_per_seat: float
    currency: str
    instant_booking: bool
    notes: str | None
    driver: PersonSummary
    vehicle: VehicleSummary
    origin_distance_km: float | None = None
    destination_distance_km: float | None = None
    my_booking_id: UUID | None = None
    my_booking_status: str | None = None


# ---------------------------------------------------------------- bookings


class BookingCreateRequest(BaseModel):
    seats: int = Field(default=1, ge=1, le=8)
    message: str | None = Field(default=None, max_length=300)

    @field_validator("message")
    @classmethod
    def clean_message(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class BookingResponse(BaseModel):
    id: UUID
    ride_id: UUID
    seats: int
    status: str
    message: str | None
    late_cancel: bool
    created_at: datetime
    paid_at: datetime | None = None
    passenger: PersonSummary | None = None
    ride: RideResponse | None = None
