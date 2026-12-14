import math
import os
from dataclasses import dataclass


def _integer(name: str, default: int, minimum: int, maximum: int) -> int:
    raw_value = os.getenv(name, str(default)).strip()
    try:
        value = int(raw_value)
    except ValueError as error:
        raise ValueError(f"{name} must be an integer from {minimum} to {maximum}") from error
    if not minimum <= value <= maximum:
        raise ValueError(f"{name} must be an integer from {minimum} to {maximum}")
    return value


@dataclass(frozen=True, slots=True)
class IndexingSettings:
    database_host: str
    database_port: int
    database_name: str
    database_user: str
    database_password: str
    rabbitmq_host: str
    rabbitmq_port: int
    rabbitmq_user: str
    rabbitmq_password: str
    gemini_api_key: str
    gemini_embedding_model: str
    embedding_dimensions: int
    gemini_timeout_seconds: float
    max_retries: int
    retry_delay_ms: int
    prefetch_count: int

    @classmethod
    def from_environment(cls) -> "IndexingSettings":
        timeout = float(os.getenv("AI_INDEX_GEMINI_TIMEOUT_SECONDS", "15").strip())
        if not math.isfinite(timeout) or timeout <= 0 or timeout > 120:
            raise ValueError(
                "AI_INDEX_GEMINI_TIMEOUT_SECONDS must be greater than 0 and at most 120"
            )

        values = cls(
            database_host=os.getenv("AI_INDEX_DB_HOST", "postgres").strip(),
            database_port=_integer("AI_INDEX_DB_PORT", 5432, 1, 65535),
            database_name=os.getenv("AI_INDEX_DB_NAME", "poruch").strip(),
            database_user=os.getenv("AI_INDEX_DB_USER", "poruch_ai_index").strip(),
            database_password=os.getenv("AI_INDEX_DB_PASSWORD", "").strip(),
            rabbitmq_host=os.getenv("AI_INDEX_RABBITMQ_HOST", "rabbitmq").strip(),
            rabbitmq_port=_integer("AI_INDEX_RABBITMQ_PORT", 5672, 1, 65535),
            rabbitmq_user=os.getenv("RABBITMQ_USER", "").strip(),
            rabbitmq_password=os.getenv("RABBITMQ_PASSWORD", "").strip(),
            gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            gemini_embedding_model=os.getenv(
                "GEMINI_EMBEDDING_MODEL", "gemini-embedding-2"
            ).strip(),
            embedding_dimensions=_integer("AI_INDEX_EMBEDDING_DIMENSIONS", 768, 768, 768),
            gemini_timeout_seconds=timeout,
            max_retries=_integer("AI_INDEX_MAX_RETRIES", 5, 1, 20),
            retry_delay_ms=_integer("AI_INDEX_RETRY_DELAY_MS", 10000, 1000, 300000),
            prefetch_count=_integer("AI_INDEX_PREFETCH_COUNT", 4, 1, 64),
        )
        required = {
            "AI_INDEX_DB_HOST": values.database_host,
            "AI_INDEX_DB_NAME": values.database_name,
            "AI_INDEX_DB_USER": values.database_user,
            "AI_INDEX_DB_PASSWORD": values.database_password,
            "AI_INDEX_RABBITMQ_HOST": values.rabbitmq_host,
            "RABBITMQ_USER": values.rabbitmq_user,
            "RABBITMQ_PASSWORD": values.rabbitmq_password,
            "GEMINI_EMBEDDING_MODEL": values.gemini_embedding_model,
        }
        missing = [name for name, value in required.items() if not value]
        if missing:
            raise ValueError(f"Missing required AI indexer configuration: {', '.join(missing)}")
        return values
