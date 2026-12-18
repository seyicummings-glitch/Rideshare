import pytest

from app.services.password_policy import Rule, Strength, check_password


def test_strong_password_passes() -> None:
    result = check_password("Blue#Harbor42", "Ayse Demir", "ayse.demir@gmail.com")
    assert result.ok
    assert result.strength is Strength.STRONG


@pytest.mark.parametrize(
    ("password", "missing"),
    [
        ("blue#harbor42", Rule.UPPERCASE),
        ("BLUE#HARBOR42", Rule.LOWERCASE),
        ("Blue#Harbor", Rule.DIGIT),
        ("BlueHarbor42", Rule.SPECIAL),
        ("Bh#4", Rule.LENGTH),
    ],
)
def test_each_rule(password: str, missing: Rule) -> None:
    result = check_password(password)
    assert missing in result.failed
    assert result.strength is not Strength.STRONG


def test_too_long() -> None:
    result = check_password("Aa1!" * 33)
    assert Rule.LENGTH in result.failed


def test_fair_when_three_classes() -> None:
    assert check_password("BlueHarbor42").strength is Strength.FAIR


def test_weak_when_short() -> None:
    assert check_password("abc").strength is Strength.WEAK


def test_common_password_rejected() -> None:
    result = check_password("P@ssw0rd")
    assert Rule.NOT_COMMON in result.failed


def test_name_rejected() -> None:
    result = check_password("Demir#2026x", "Ayse Demir", "a@b.com")
    assert Rule.NO_PERSONAL_INFO in result.failed


def test_email_local_part_rejected() -> None:
    result = check_password("Xx#alex.k2026", "Someone Else", "alex.k@gmail.com")
    assert Rule.NO_PERSONAL_INFO in result.failed


def test_short_name_parts_ignored() -> None:
    result = check_password("Blue#Harbor42", "Al Bo", "al@x.com")
    assert result.ok


def test_messages_listed() -> None:
    result = check_password("password")
    assert "Add an uppercase letter" in result.messages()
