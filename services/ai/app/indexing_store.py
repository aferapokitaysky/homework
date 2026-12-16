from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import asyncpg
from pgvector import Vector
from pgvector.asyncpg import register_vector


@dataclass(frozen=True, slots=True)
class StoredEventState:
    occurred_at: datetime
    message_id: UUID
    status: str
    content_hash: str | None
    model: str | None


@dataclass(frozen=True, slots=True)
class SemanticEventMatch:
    event_id: UUID
    score: float


class EventIndexStore:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    @classmethod
    async def connect(
        cls,
        host: str,
        port: int,
        database: str,
        user: str,
        password: str,
    ) -> "EventIndexStore":
        pool = await asyncpg.create_pool(
            host=host,
            port=port,
            database=database,
            user=user,
            password=password,
            min_size=0,
            max_size=4,
            command_timeout=10,
            init=register_vector,
        )
        return cls(pool)

    async def close(self) -> None:
        await self._pool.close()

    async def get_state(self, event_id: UUID) -> StoredEventState | None:
        row = await self._pool.fetchrow(
            """
            SELECT state.source_occurred_at, state.message_id, state.status,
                   embedding.content_hash, embedding.model
            FROM ai_index.event_index_state AS state
            LEFT JOIN ai_index.event_embeddings AS embedding USING (event_id)
            WHERE state.event_id = $1
            """,
            event_id,
        )
        if row is None:
            return None
        return StoredEventState(
            occurred_at=row["source_occurred_at"],
            message_id=row["message_id"],
            status=row["status"],
            content_hash=row["content_hash"],
            model=row["model"],
        )

    async def apply_event(
        self,
        event_id: UUID,
        message_id: UUID,
        occurred_at: datetime,
        status: str,
        content_hash: str | None = None,
        model: str | None = None,
        embedding: list[float] | None = None,
    ) -> bool:
        async with self._pool.acquire() as connection, connection.transaction():
            accepted_event_id = await connection.fetchval(
                """
                INSERT INTO ai_index.event_index_state AS current (
                    event_id, source_occurred_at, message_id, status
                ) VALUES ($1, $2, $3, $4)
                ON CONFLICT (event_id) DO UPDATE
                SET source_occurred_at = EXCLUDED.source_occurred_at,
                    message_id = EXCLUDED.message_id,
                    status = EXCLUDED.status
                WHERE current.source_occurred_at < EXCLUDED.source_occurred_at
                   OR (current.source_occurred_at = EXCLUDED.source_occurred_at
                       AND (
                           CASE WHEN current.status = 'public' THEN 0 ELSE 1 END
                           < CASE WHEN EXCLUDED.status = 'public' THEN 0 ELSE 1 END
                           OR (
                               CASE WHEN current.status = 'public' THEN 0 ELSE 1 END
                               = CASE WHEN EXCLUDED.status = 'public' THEN 0 ELSE 1 END
                               AND current.message_id < EXCLUDED.message_id
                           )
                       ))
                RETURNING event_id
                """,
                event_id,
                occurred_at,
                message_id,
                status,
            )
            if accepted_event_id is None:
                return False

            if status != "public":
                await connection.execute(
                    "DELETE FROM ai_index.event_embeddings WHERE event_id = $1",
                    event_id,
                )
            elif embedding is not None and content_hash is not None and model is not None:
                await connection.execute(
                    """
                    INSERT INTO ai_index.event_embeddings (
                        event_id, content_hash, model, embedding, indexed_at
                    ) VALUES ($1, $2, $3, $4, now())
                    ON CONFLICT (event_id) DO UPDATE
                    SET content_hash = EXCLUDED.content_hash,
                        model = EXCLUDED.model,
                        embedding = EXCLUDED.embedding,
                        indexed_at = EXCLUDED.indexed_at
                    """,
                    event_id,
                    content_hash,
                    model,
                    Vector(embedding),
                )
            elif content_hash is None or model is None:
                raise ValueError("Public event writes require a content hash and model")

        return True

    async def search_public_candidates(
        self,
        embedding: list[float],
        candidate_ids: list[UUID],
        model: str,
        limit: int,
    ) -> list[SemanticEventMatch]:
        if not candidate_ids:
            return []

        rows = await self._pool.fetch(
            """
            SELECT embedding.event_id,
                   1 - (embedding.embedding <=> $1) AS score
            FROM ai_index.event_embeddings AS embedding
            JOIN ai_index.event_index_state AS state USING (event_id)
            WHERE embedding.event_id = ANY($2::uuid[])
              AND embedding.model = $3
              AND state.status = 'public'
            ORDER BY embedding.embedding <=> $1, embedding.event_id
            LIMIT $4
            """,
            Vector(embedding),
            candidate_ids,
            model,
            limit,
        )
        return [
            SemanticEventMatch(
                event_id=row["event_id"],
                score=max(0.0, min(1.0, float(row["score"]))),
            )
            for row in rows
        ]
