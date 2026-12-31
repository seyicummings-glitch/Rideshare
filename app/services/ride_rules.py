"""Business rules for drivers, rides and bookings.

Pure functions with no database access, so they can be unit tested.
"""

import math
from datetime import UTC, date, datetime, timedelta

from app.core.errors import AppError

MIN_LEAD_TIME = timedelta(minutes=15)       # a ride must leave at least 15 min from now
MAX_ADVANCE = timedelta(days=90)            # and at most 90 days ahead
DRIVER_RIDE_GAP = timedelta(hours=1)        # no two rides by one driver within 1 hour
LATE_CANCEL_WINDOW = timedelta(hours=2)     # cancelling a confirmed seat closer than this is "late"
MAX_SEARCH_WINDOW = timedelta(days=31)
DEFAULT_SEARCH_WINDOW = timedelta(days=7)

# Driver statuses that may (re)apply.
CAN_APPLY = frozenset({"none", "rejected", "needs_info"})
OPEN_APPLICATION = frozenset({"submitted", "under_review", "needs_info"})

ADMIN_DECISIONS = {
    "under_review": "under_review",
    "approve": "approved",
    "reject": "rejected",
    "needs_info": "needs_info",
}

JPEG_MAGIC = b"\xff\xd8\xff"


def now_utc() -> datetime:
    return datetime.now(UTC)


def ensure_can_apply(driver_status: str) -> None:
    if driver_status == "approved":
        raise AppError(409, "ALREADY_DRIVER", "You are already an approved driver")
    if driver_status == "suspended":
        raise AppError(403, "DRIVER_SUSPENDED", "Your driver account is suspended")
    if driver_status not in CAN_APPLY:
        raise AppError(409, "APPLICATION_PENDING", "Your application is being reviewed")


def ensure_license_valid(expiry: date, today: date | None = None) -> None:
    today = today or now_utc().date()
    if expiry <= today:
        raise AppError(422, "LICENSE_EXPIRED", "Your driving licence has expired")


MAX_LICENSE_AGE_YEARS = 80


def ensure_license_issued_ok(issued: date, expiry: date, today: date | None = None) -> None:
    today = today or now_utc().date()
    if issued > today:
        raise AppError(422, "LICENSE_ISSUE_DATE", "The issue date cannot be in the future")
    if issued.year < today.year - MAX_LICENSE_AGE_YEARS:
        raise AppError(422, "LICENSE_ISSUE_DATE", "Check the issue date of your licence")
    if issued >= expiry:
        raise AppError(422, "LICENSE_ISSUE_DATE", "The issue date must be before the expiry date")


MIN_DRIVER_AGE = 18
MIN_LICENSE_HELD_YEARS = 1


def years_between(start: date, end: date) -> int:
    """Whole years from `start` to `end` (birthday-style)."""
    return end.year - start.year - ((end.month, end.day) < (start.month, start.day))


def ensure_adult(date_of_birth: date, today: date | None = None) -> None:
    today = today or now_utc().date()
    age = years_between(date_of_birth, today)
    if date_of_birth >= today or age > 100:
        raise AppError(422, "DATE_OF_BIRTH", "Check your date of birth")
    if age < MIN_DRIVER_AGE:
        raise AppError(422, "TOO_YOUNG", f"Drivers must be at least {MIN_DRIVER_AGE} years old")


def ensure_license_held(issued: date, today: date | None = None) -> None:
    today = today or now_utc().date()
    if years_between(issued, today) < MIN_LICENSE_HELD_YEARS:
        raise AppError(
            422, "LICENSE_TOO_NEW", "You need to have held your licence for at least 1 year"
        )


def clean_holder_name(name: str) -> str:
    cleaned = " ".join(name.split())
    if len(cleaned) < 2 or not any(ch.isalpha() for ch in cleaned):
        raise AppError(422, "LICENSE_NAME", "Enter your name as it is written on the licence")
    return cleaned


def ensure_jpeg(content: bytes) -> None:
    if not content.startswith(JPEG_MAGIC):
        raise AppError(422, "INVALID_PHOTO", "Photos must be JPEG images")


# Pick-up and drop-off closer than this are the same spot: there is no trip.
MIN_TRIP_METRES = 300


def metres_between(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    rad = math.pi / 180
    d_lat = (lat2 - lat1) * rad
    d_lng = (lng2 - lng1) * rad
    h = (
        math.sin(d_lat / 2) ** 2
        + math.cos(lat1 * rad) * math.cos(lat2 * rad) * math.sin(d_lng / 2) ** 2
    )
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


def ensure_different_places(
    from_lat: float, from_lng: float, to_lat: float, to_lng: float
) -> None:
    if metres_between(from_lat, from_lng, to_lat, to_lng) < MIN_TRIP_METRES:
        raise AppError(
            422, "SAME_PLACE", "Where you leave from and where you go must be different places"
        )


def ensure_driver(driver_status: str) -> None:
    if driver_status == "suspended":
        raise AppError(403, "DRIVER_SUSPENDED", "Your driver account is suspended")
    if driver_status != "approved":
        raise AppError(403, "DRIVER_NOT_APPROVED", "Become an approved driver to offer rides")


def ensure_departure_ok(departure_at: datetime, now: datetime | None = None) -> None:
    now = now or now_utc()
    if departure_at < now + MIN_LEAD_TIME:
        raise AppError(422, "DEPARTURE_TOO_SOON", "Departure must be at least 15 minutes from now")
    if departure_at > now + MAX_ADVANCE:
        raise AppError(422, "DEPARTURE_TOO_FAR", "Rides can be offered up to 90 days ahead")


def ensure_seats_fit_vehicle(seats_total: int, vehicle_seats: int) -> None:
    if seats_total > vehicle_seats:
        raise AppError(
            422,
            "TOO_MANY_SEATS",
            f"This vehicle has {vehicle_seats} passenger seats",
            {"vehicle_seats": vehicle_seats},
        )


def search_window(
    departure_from: datetime | None,
    departure_to: datetime | None,
    now: datetime | None = None,
) -> tuple[datetime, datetime]:
    now = now or now_utc()
    start = max(departure_from or now, now)
    end = departure_to or start + DEFAULT_SEARCH_WINDOW
    if end <= start:
        raise AppError(422, "INVALID_DATE_RANGE", "The end of the range must be after the start")
    if end - start > MAX_SEARCH_WINDOW:
        raise AppError(422, "INVALID_DATE_RANGE", "Search at most 31 days at a time")
    return start, end


def initial_booking_status(instant_booking: bool) -> str:
    return "confirmed" if instant_booking else "pending"


def ensure_bookable(
    *,
    ride_status: str,
    departure_at: datetime,
    driver_id: object,
    passenger_id: object,
    seats_available: int,
    seats_wanted: int,
    now: datetime | None = None,
) -> None:
    now = now or now_utc()
    if driver_id == passenger_id:
        raise AppError(409, "OWN_RIDE", "You cannot book your own ride")
    if ride_status != "scheduled" or departure_at <= now:
        raise AppError(409, "RIDE_NOT_AVAILABLE", "This ride can no longer be booked")
    if seats_wanted > seats_available:
        raise AppError(
            409,
            "NOT_ENOUGH_SEATS",
            "Not enough seats left",
            {"seats_available": seats_available},
        )


def is_late_cancel(departure_at: datetime, now: datetime | None = None) -> bool:
    now = now or now_utc()
    return departure_at - now < LATE_CANCEL_WINDOW


def ensure_before_departure(departure_at: datetime, now: datetime | None = None) -> None:
    now = now or now_utc()
    if departure_at <= now:
        raise AppError(409, "RIDE_DEPARTED", "The ride has already left")


def can_see_plate(
    *, viewer_id: object, driver_id: object, viewer_booking_status: str | None
) -> bool:
    """The plate is shown only to the driver and to passengers with a confirmed seat."""
    return viewer_id == driver_id or viewer_booking_status == "confirmed"


def normalize_plate(value: str) -> str:
    return "".join(ch for ch in value.upper() if ch.isalnum())
