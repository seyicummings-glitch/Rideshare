from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

SUPPORTED_LANGUAGES = ("en", "tr", "ar", "ru", "fr", "fa")


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    language: str = "en"
    accept_terms: bool
    accept_privacy: bool
    accept_biometric_retention: bool

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(cleaned) < 2 or not any(ch.isalpha() for ch in cleaned):
            raise ValueError("Enter your full name")
        return cleaned

    @field_validator("language")
    @classmethod
    def known_language(cls, value: str) -> str:
        return value if value in SUPPORTED_LANGUAGES else "en"


class MessageResponse(BaseModel):
    message: str


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class SessionResponse(BaseModel):
    access_token: str
    refresh_token: str
    expires_in: int
    expires_at: int | None = None
    token_type: str = "bearer"
    account_status: str


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=10, max_length=512)


class EmailRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class ResetPasswordRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    code: str = Field(min_length=6, max_length=10, pattern=r"^\d+$")
    new_password: str = Field(min_length=1, max_length=128)


class ProfileResponse(BaseModel):
    id: UUID
    full_name: str
    email: str
    status: str
    role: str
    driver_status: str
    language: str
    country: str | None
    face_verified_at: datetime | None
    rating_avg: float
    rating_count: int
    created_at: datetime


class ProfileUpdateRequest(BaseModel):
    language: str | None = None
    country: str | None = Field(default=None, min_length=2, max_length=2)

    @field_validator("language")
    @classmethod
    def known_language(cls, value: str | None) -> str | None:
        if value is not None and value not in SUPPORTED_LANGUAGES:
            raise ValueError("Unsupported language")
        return value

    @field_validator("country")
    @classmethod
    def upper_country(cls, value: str | None) -> str | None:
        return value.upper() if value else value


class GoogleCompleteRequest(BaseModel):
    accept_all: bool = False
    language: str = "en"

    @field_validator("language")
    @classmethod
    def known_language(cls, value: str) -> str:
        return value if value in SUPPORTED_LANGUAGES else "en"


class GoogleCompleteResponse(BaseModel):
    needs_consent: bool
    account_status: str | None = None
