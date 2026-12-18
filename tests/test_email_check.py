import pytest

from app.core.errors import AppError
from app.services import email_check


async def test_valid_email_lowercased(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_mx(domain: str) -> bool:
        return True

    monkeypatch.setattr(email_check, "has_mx_record", fake_mx)
    assert await email_check.validate_real_email("  Ayse@Gmail.COM ") == "ayse@gmail.com"


@pytest.mark.parametrize("email", ["not-an-email", "a@b", "@gmail.com", "a b@gmail.com"])
async def test_invalid_format(email: str) -> None:
    with pytest.raises(AppError) as exc:
        await email_check.validate_real_email(email, check_mx=False)
    assert exc.value.code == "EMAIL_INVALID"


@pytest.mark.parametrize("email", ["x@mailinator.com", "x@10minutemail.com", "x@example.com"])
async def test_disposable_blocked(email: str) -> None:
    with pytest.raises(AppError) as exc:
        await email_check.validate_real_email(email, check_mx=False)
    assert exc.value.code == "EMAIL_DISPOSABLE"


async def test_no_mx(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_mx(domain: str) -> bool:
        return False

    monkeypatch.setattr(email_check, "has_mx_record", fake_mx)
    with pytest.raises(AppError) as exc:
        await email_check.validate_real_email("x@no-mail-domain.dev")
    assert exc.value.code == "EMAIL_NO_MX"
