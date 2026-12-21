from functools import lru_cache
from typing import Annotated, Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: Literal["development", "staging", "production"] = "development"

    supabase_url: str
    supabase_anon_key: str
    supabase_service_role_key: str
    supabase_jwt_secret: str | None = None

    database_url: str
    public_api_url: str = "http://localhost:8000"
    cors_origins: Annotated[list[str], NoDecode] = []

    liveness_provider: Literal["basic", "rekognition", "server"] = "basic"
    face_model_path: str = "models/face_landmarker.task"
    aws_region: str = "eu-central-1"
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    face_match_threshold: float = 90.0

    cron_secret: str
    hibp_enabled: bool = True
    # Google Places / Geocoding, for address search. Address search is off when empty.
    google_maps_api_key: str | None = None
    # Key used by the map shown inside the app. Falls back to google_maps_api_key.
    google_maps_browser_key: str | None = None
    # Optional: only needed if "enhanced push security" is turned on in Expo.
    expo_access_token: str | None = None
    check_mx: bool = True

    # Legal text versions the user accepts at registration.
    terms_version: str = "2026-12"
    privacy_version: str = "2026-12"
    biometric_version: str = "2026-12"

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @field_validator("supabase_url", "public_api_url")
    @classmethod
    def strip_slash(cls, value: str) -> str:
        return value.rstrip("/")

    @model_validator(mode="after")
    def production_rules(self) -> "Settings":
        if self.environment == "production":
            if self.liveness_provider == "basic":
                raise ValueError("LIVENESS_PROVIDER=basic is not allowed in production")
            if not self.hibp_enabled or not self.check_mx:
                raise ValueError("HIBP and MX checks must be enabled in production")
            if len(self.cron_secret) < 32:
                raise ValueError("CRON_SECRET must be at least 32 characters in production")
        return self

    @property
    def email_verified_redirect(self) -> str:
        return f"{self.public_api_url}/api/v1/auth/email-verified"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
