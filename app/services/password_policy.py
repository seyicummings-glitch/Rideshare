"""Password rules. The mobile app mirrors these for the live meter, but the
backend is the authority.

Strong = every rule passes. Fair = valid length and 3 of the 4 character
classes. Weak = anything else.
"""

import re
from dataclasses import dataclass, field
from enum import StrEnum

MIN_LENGTH = 8
MAX_LENGTH = 128


class Strength(StrEnum):
    WEAK = "weak"
    FAIR = "fair"
    STRONG = "strong"


class Rule(StrEnum):
    LENGTH = "length"
    UPPERCASE = "uppercase"
    LOWERCASE = "lowercase"
    DIGIT = "digit"
    SPECIAL = "special"
    NOT_COMMON = "not_common"
    NO_PERSONAL_INFO = "no_personal_info"
    NOT_LEAKED = "not_leaked"


RULE_MESSAGES: dict[Rule, str] = {
    Rule.LENGTH: f"Use {MIN_LENGTH} to {MAX_LENGTH} characters",
    Rule.UPPERCASE: "Add an uppercase letter",
    Rule.LOWERCASE: "Add a lowercase letter",
    Rule.DIGIT: "Add a digit",
    Rule.SPECIAL: "Add a special character",
    Rule.NOT_COMMON: "Do not use a common password",
    Rule.NO_PERSONAL_INFO: "Do not include your name or email",
    Rule.NOT_LEAKED: "This password appeared in a data breach. Choose another one",
}

# Small local list; the full check is the breach lookup (HIBP), which covers
# every widely used password.
COMMON_PASSWORDS: frozenset[str] = frozenset(
    {
        "password", "password1", "password123", "passw0rd", "p@ssw0rd", "p@ssword1",
        "123456", "12345678", "123456789", "1234567890", "qwerty", "qwerty123",
        "qwertyuiop", "abc123", "111111", "123123", "iloveyou", "admin", "admin123",
        "welcome", "welcome1", "letmein", "monkey", "dragon", "football", "baseball",
        "sunshine", "princess", "master", "shadow", "superman", "trustno1", "login",
        "starwars", "whatever", "freedom", "hello123", "charlie", "aa123456",
        "changeme", "secret", "zaq12wsx", "1q2w3e4r", "1qaz2wsx", "asdfghjkl",
    }
)

_NON_ALNUM = re.compile(r"[^0-9a-z]")


@dataclass
class PasswordCheck:
    strength: Strength
    failed: list[Rule] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.failed

    def messages(self) -> list[str]:
        return [RULE_MESSAGES[rule] for rule in self.failed]


def _normalise(value: str) -> str:
    return _NON_ALNUM.sub("", value.lower())


def _personal_tokens(full_name: str, email: str) -> list[str]:
    tokens = [part for part in re.split(r"[\s\-'.]+", full_name.lower()) if len(part) >= 3]
    local_part = email.lower().split("@", 1)[0]
    tokens += [part for part in re.split(r"[._+\-]+", local_part) if len(part) >= 3]
    if len(local_part) >= 3:
        tokens.append(local_part)
    return list({_normalise(t) for t in tokens if len(_normalise(t)) >= 3})


def _is_special(ch: str) -> bool:
    return not ch.isalnum() and not ch.isspace()


def check_password(password: str, full_name: str = "", email: str = "") -> PasswordCheck:
    failed: list[Rule] = []

    length_ok = MIN_LENGTH <= len(password) <= MAX_LENGTH
    has_upper = any(ch.isupper() for ch in password)
    has_lower = any(ch.islower() for ch in password)
    has_digit = any(ch.isdigit() for ch in password)
    has_special = any(_is_special(ch) for ch in password)

    if not length_ok:
        failed.append(Rule.LENGTH)
    if not has_upper:
        failed.append(Rule.UPPERCASE)
    if not has_lower:
        failed.append(Rule.LOWERCASE)
    if not has_digit:
        failed.append(Rule.DIGIT)
    if not has_special:
        failed.append(Rule.SPECIAL)

    lowered = password.lower()
    stripped = re.sub(r"[^a-z0-9@]+$", "", lowered)
    if lowered in COMMON_PASSWORDS or stripped in COMMON_PASSWORDS:
        failed.append(Rule.NOT_COMMON)

    normalised = _normalise(password)
    email_lower = email.strip().lower()
    if (email_lower and email_lower in lowered) or any(
        token in normalised for token in _personal_tokens(full_name, email_lower)
    ):
        failed.append(Rule.NO_PERSONAL_INFO)

    classes = sum([has_upper, has_lower, has_digit, has_special])
    if not failed:
        strength = Strength.STRONG
    elif length_ok and classes >= 3:
        strength = Strength.FAIR
    else:
        strength = Strength.WEAK
    return PasswordCheck(strength=strength, failed=failed)
