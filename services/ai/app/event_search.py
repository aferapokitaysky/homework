import os
from dataclasses import dataclass
from uuid import UUID

from app.event_embedder import GeminiEventEmbedder
from app.indexing_store import EventIndexStore, SemanticEventMatch


@dataclass(frozen=True, slots=True)
class SemanticSearchSettings:
    database_host: str
    database_port: int
    database_name: str
    database_user: str
    database_password: str
    embedding_model: str
    embedding_dimensions: int
    gemini_api_key: str
    gemini_timeout_seconds: float

    @classmethod
    def from_environment(cls) -> "SemanticSearchSettings | None":
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            return None

        database_host = os.getenv("AI_INDEX_DB_HOST", "").strip()
        database_name = os.getenv("AI_INDEX_DB_NAME", "").strip()
        database_user = os.getenv("AI_INDEX_DB_USER", "").strip()
        database_password = os.getenv("AI_INDEX_DB_PASSWORD", "").strip()
        missing = [
            name
            for name, value in (
                ("AI_INDEX_DB_HOST", database_host),
                ("AI_INDEX_DB_NAME", database_name),
                ("AI_INDEX_DB_USER", database_user),
                ("AI_INDEX_DB_PASSWORD", database_password),
            )
            if not value
        ]
        if missing:
            raise ValueError(f"Missing semantic search configuration: {', '.join(missing)}")

        port = int(os.getenv("AI_INDEX_DB_PORT", "5432").strip())
        dimensions = int(os.getenv("AI_INDEX_EMBEDDING_DIMENSIONS", "768").strip())
        timeout = float(os.getenv("AI_INDEX_GEMINI_TIMEOUT_SECONDS", "15").strip())
        if not 1 <= port <= 65535 or dimensions != 768 or not 0 < timeout <= 120:
            raise ValueError("Semantic search configuration is outside supported limits")

        return cls(
            database_host=database_host,
            database_port=port,
            database_name=database_name,
            database_user=database_user,
            database_password=database_password,
            embedding_model=os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-2").strip(),
            embedding_dimensions=dimensions,
            gemini_api_key=api_key,
            gemini_timeout_seconds=timeout,
        )


class SemanticEventSearch:
    def __init__(
        self,
        store: EventIndexStore,
        embedder: GeminiEventEmbedder,
        model: str,
    ) -> None:
        self._store = store
        self._embedder = embedder
        self._model = model

    async def search(
        self,
        query: str,
        candidate_ids: list[UUID],
        limit: int = 200,
    ) -> list[SemanticEventMatch]:
        if not 1 <= len(candidate_ids) <= 500:
            raise ValueError("Semantic search requires between 1 and 500 candidates")
        normalized_query = " ".join(query.split())
        embedding = await self._embedder.embed(normalized_query)
        return await self._store.search_public_candidates(
            embedding=embedding,
            candidate_ids=candidate_ids,
            model=self._model,
            limit=limit,
        )
