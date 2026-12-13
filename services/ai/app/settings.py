import hmac
import os
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Settings:
    service_token: str
    gemini_api_key: str
    gemini_model: str
    gemini_timeout_seconds: float

    @classmethod
    def from_environment(cls) -> "Settings":
        environment = os.getenv("APP_ENV", "development").strip().casefold()
        configured_token = os.getenv("AI_SERVICE_TOKEN", "").strip()
        if environment == "production" and len(configured_token) < 32:
            raise ValueError("AI_SERVICE_TOKEN must contain at least 32 characters in production")
        return cls(
            service_token=configured_token or "local-development-token",
            gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip(),
            gemini_timeout_seconds=float(os.getenv("GEMINI_TIMEOUT_SECONDS", "8")),
        )

    def authorize(self, token: str | None) -> bool:
        return bool(token) and hmac.compare_digest(token, self.service_token)
