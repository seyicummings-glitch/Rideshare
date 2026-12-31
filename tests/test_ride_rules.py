import uuid
from datetime import UTC, date, datetime, timedelta

import pytest

from app.core.errors import AppError
from app.services import ride_rules as rules

NOW = datetime(2027, 1, 10, 12, 0, tzinfo=UTC)


def _code(fn, *args, **kwargs) -> str:
    with pytest.raises(AppError) as exc:
        fn(*args, **kwargs)
    return exc.value.code


# ----------------------------------------------------------------- applying


@pytest.mark.parametrize("status", ["none", "rejected", "needs_info"])
def test_can_apply(status: str) -> None:
    rules.ensure_can_apply(status)


@pytest.mark.parametrize(
    ("status", "code"),
    [
        ("approved", "ALREADY_DRIVER"),
        ("suspended", "DRIVER_SUSPENDED"),
        ("submitted", "APPLICATION_PENDING"),
        ("under_review", "APPLICATION_PENDING"),
    ],
)
def test_cannot_apply(status: str, code: str) -> None:
    assert _code(rules.ensure_can_apply, status) == code


def test_expired_license_rejected() -> None:
    today = date(2027, 1, 10)
    assert _code(rules.ensure_license_valid, today, today) == "LICENSE_EXPIRED"
    rules.ensure_license_valid(date(2027, 1, 11), today)


def test_jpeg_check() -> None:
    rules.ensure_jpeg(b"\xff\xd8\xff\xe0rest")
    assert _code(rules.ensure_jpeg, b"\x89PNG\r\n") == "INVALID_PHOTO"


def test_only_approved_drivers_offer_rides() -> None:
    rules.ensure_driver("approved")
    assert _code(rules.ensure_driver, "submitted") == "DRIVER_NOT_APPROVED"
    assert _code(rules.ensure_driver, "suspended") == "DRIVER_SUSPENDED"


# ----------------------------------------------------------------- rides


def test_departure_window() -> None:
    rules.ensure_departure_ok(NOW + timedelta(minutes=15), NOW)
    rules.ensure_departure_ok(NOW + timedelta(days=90), NOW)
    assert _code(rules.ensure_departure_ok, NOW + timedelta(minutes=14), NOW) == (
        "DEPARTURE_TOO_SOON"
    )
    assert _code(rules.ensure_departure_ok, NOW + timedelta(days=91), NOW) == "DEPARTURE_TOO_FAR"


def test_seats_must_fit_vehicle() -> None:
    rules.ensure_seats_fit_vehicle(4, 4)
    assert _code(rules.ensure_seats_fit_vehicle, 5, 4) == "TOO_MANY_SEATS"


def test_search_window_defaults_to_a_week_from_now() -> None:
    start, end = rules.search_window(None, None, NOW)
    assert start == NOW
    assert end == NOW + timedelta(days=7)


def test_search_window_never_starts_in_the_past() -> None:
    start, _ = rules.search_window(NOW - timedelta(days=1), NOW + timedelta(days=1), NOW)
    assert start == NOW


def test_search_window_limits() -> None:
    assert _code(rules.search_window, NOW + timedelta(days=2), NOW + timedelta(days=1), NOW) == (
        "INVALID_DATE_RANGE"
    )
    assert _code(rules.search_window, NOW, NOW + timedelta(days=32), NOW) == "INVALID_DATE_RANGE"


# ----------------------------------------------------------------- bookings


def _bookable(**overrides):
    args = {
        "ride_status": "scheduled",
        "departure_at": NOW + timedelta(hours=3),
        "driver_id": uuid.uuid4(),
        "passenger_id": uuid.uuid4(),
        "seats_available": 2,
        "seats_wanted": 1,
        "now": NOW,
    }
    args.update(overrides)
    return args


def test_bookable() -> None:
    rules.ensure_bookable(**_bookable())
    rules.ensure_bookable(**_bookable(seats_wanted=2))


def test_cannot_book_own_ride() -> None:
    me = uuid.uuid4()
    assert _code(rules.ensure_bookable, **_bookable(driver_id=me, passenger_id=me)) == "OWN_RIDE"


@pytest.mark.parametrize(
    "overrides",
    [
        {"ride_status": "cancelled"},
        {"ride_status": "completed"},
        {"departure_at": NOW},
        {"departure_at": NOW - timedelta(minutes=1)},
    ],
)
def test_closed_or_departed_ride_not_bookable(overrides: dict) -> None:
    assert _code(rules.ensure_bookable, **_bookable(**overrides)) == "RIDE_NOT_AVAILABLE"


def test_not_enough_seats() -> None:
    assert _code(rules.ensure_bookable, **_bookable(seats_wanted=3)) == "NOT_ENOUGH_SEATS"


def test_initial_booking_status() -> None:
    assert rules.initial_booking_status(True) == "confirmed"
    assert rules.initial_booking_status(False) == "pending"


def test_late_cancel_window() -> None:
    assert rules.is_late_cancel(NOW + timedelta(hours=1, minutes=59), NOW)
    assert not rules.is_late_cancel(NOW + timedelta(hours=2), NOW)


def test_cannot_change_after_departure() -> None:
    rules.ensure_before_departure(NOW + timedelta(seconds=1), NOW)
    assert _code(rules.ensure_before_departure, NOW, NOW) == "RIDE_DEPARTED"


def test_plate_visibility() -> None:
    driver, other = uuid.uuid4(), uuid.uuid4()
    assert rules.can_see_plate(viewer_id=driver, driver_id=driver, viewer_booking_status=None)
    assert rules.can_see_plate(viewer_id=other, driver_id=driver, viewer_booking_status="confirmed")
    for status in (None, "pending", "rejected", "cancelled_by_passenger"):
        assert not rules.can_see_plate(
            viewer_id=other, driver_id=driver, viewer_booking_status=status
        )


def test_normalize_plate() -> None:
    assert rules.normalize_plate(" 34 abc-123 ") == "34ABC123"



def test_license_issue_date_rules() -> None:
    today = date(2026, 12, 20)
    rules.ensure_license_issued_ok(date(2018, 5, 1), date(2028, 5, 1), today)
    for issued, expiry in (
        (date(2027, 1, 1), date(2030, 1, 1)),  # in the future
        (date(1900, 1, 1), date(2030, 1, 1)),  # far too old
        (date(2026, 1, 1), date(2026, 1, 1)),  # not before expiry
    ):
        with pytest.raises(AppError) as exc:
            rules.ensure_license_issued_ok(issued, expiry, today)
        assert exc.value.code == "LICENSE_ISSUE_DATE"


def test_holder_name_is_cleaned() -> None:
    assert rules.clean_holder_name("  Ada   Lovelace ") == "Ada Lovelace"
    with pytest.raises(AppError):
        rules.clean_holder_name("12")


# ---- driver application steps ------------------------------------------------------


def test_driver_must_be_adult() -> None:
    from datetime import date

    from app.core.errors import AppError
    from app.services.ride_rules import ensure_adult

    today = date(2026, 12, 20)
    ensure_adult(date(2008, 12, 20), today)  # 18 today
    with pytest.raises(AppError) as err:
        ensure_adult(date(2008, 12, 21), today)
    assert err.value.code == "TOO_YOUNG"
    with pytest.raises(AppError):
        ensure_adult(date(2027, 1, 1), today)


def test_licence_held_for_a_year() -> None:
    from datetime import date

    from app.core.errors import AppError
    from app.services.ride_rules import ensure_license_held

    today = date(2026, 12, 20)
    ensure_license_held(date(2025, 12, 20), today)
    with pytest.raises(AppError) as err:
        ensure_license_held(date(2025, 12, 21), today)
    assert err.value.code == "LICENSE_TOO_NEW"


def test_same_place_rejected() -> None:
    with pytest.raises(AppError) as exc:
        rules.ensure_different_places(35.3296, 33.3615, 35.3297, 33.3616)
    assert exc.value.code == "SAME_PLACE"


def test_different_places_allowed() -> None:
    rules.ensure_different_places(35.24, 33.45, 35.3296, 33.3615)
    assert round(rules.metres_between(35.24, 33.45, 35.3296, 33.3615) / 1000) == 13
