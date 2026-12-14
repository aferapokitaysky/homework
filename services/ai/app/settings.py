import hmac
import math
import os
from dataclasses import dataclass

DEVELOPMENT_TOKEN = "local-development-only-token-change-before-deploy"
DEFAULT_GEMINI_TIMEOUT_SECONDS = 8.0


def _parse_gemini_timeout(value: str) -> float:
    try:
        timeout = float(value)
    except ValueError as error:
        raise ValueError("GEMINI_TIMEOUT_SECONDS must be a finite number greater than 0") from error

    if not math.isfinite(timeout) or timeout <= 0:
        raise ValueError("GEMINI_TIMEOUT_SECONDS must be a finite number greater than 0")

    return timeout


@dataclass(frozen=True, slots=True)
class Settings:
    service_token: str
    gemini_api_key: str
    gemini_model: str
    gemini_timeout_seconds: float

    @classmethod
    def from_environment(cls) -> "Settings":
        environment = os.getenv("APP_ENV", "").strip().casefold()
        configured_token = os.getenv("AI_SERVICE_TOKEN", "").strip()
        if environment != "development" and (
            len(configured_token) < 32 or configured_token == DEVELOPMENT_TOKEN
        ):
            raise ValueError(
                "Set a unique AI_SERVICE_TOKEN of at least 32 characters outside development"
            )
        gemini_timeout = _parse_gemini_timeout(
            os.getenv("GEMINI_TIMEOUT_SECONDS", str(DEFAULT_GEMINI_TIMEOUT_SECONDS)).strip()
        )
        return cls(
            service_token=configured_token or "local-development-token",
            gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite").strip(),
            gemini_timeout_seconds=gemini_timeout,
        )

    def authorize(self, token: str | None) -> bool:
        return bool(token) and hmac.compare_digest(token, self.service_token)
