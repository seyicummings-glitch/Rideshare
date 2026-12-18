"""Email checks: format, MX record and disposable domains."""

import dns.asyncresolver
import dns.exception
import dns.resolver
from disposable_email_domains import blocklist
from email_validator import EmailNotValidError, validate_email

from app.core.errors import AppError

# Extra domains to block on top of the community blocklist.
EXTRA_BLOCKED_DOMAINS: frozenset[str] = frozenset({"example.com", "example.org", "test.com"})


def normalise_email(email: str) -> str:
    return email.strip().lower()


def check_format(email: str) -> str:
    try:
        result = validate_email(email, check_deliverability=False)
    except EmailNotValidError as exc:
        raise AppError(422, "EMAIL_INVALID", "Enter a valid email address") from exc
    return result.normalized.lower()


def is_disposable(domain: str) -> bool:
    domain = domain.lower()
    if domain in EXTRA_BLOCKED_DOMAINS:
        return True
    parts = domain.split(".")
    # Also catch subdomains of blocked domains (mail.tempmail.com).
    return any(".".join(parts[i:]) in blocklist for i in range(len(parts) - 1))


async def has_mx_record(domain: str) -> bool:
    resolver = dns.asyncresolver.Resolver()
    resolver.lifetime = 4.0
    try:
        answer = await resolver.resolve(domain, "MX")
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer, dns.resolver.NoNameservers):
        return False
    except dns.exception.Timeout:
        raise AppError(
            503, "EMAIL_CHECK_UNAVAILABLE", "We could not check your email. Try again"
        ) from None
    # A "null MX" (RFC 7505) means the domain accepts no mail.
    return any(str(record.exchange) not in (".", "") for record in answer)


async def validate_real_email(email: str, check_mx: bool = True) -> str:
    normalised = check_format(normalise_email(email))
    domain = normalised.rsplit("@", 1)[1]
    if is_disposable(domain):
        raise AppError(422, "EMAIL_DISPOSABLE", "Disposable email addresses are not allowed")
    if check_mx and not await has_mx_record(domain):
        raise AppError(422, "EMAIL_NO_MX", "This email domain cannot receive mail")
    return normalised
