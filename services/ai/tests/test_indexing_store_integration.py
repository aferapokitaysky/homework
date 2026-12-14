import asyncio
import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.indexing_store import EventIndexStore


@pytest.mark.integration
def test_postgres_store_upserts_tombstones_and_rejects_stale_messages() -> None:
    host = os.getenv("AI_INDEX_TEST_DATABASE_HOST")
    password = os.getenv("AI_INDEX_TEST_DATABASE_PASSWORD")
    if not host or not password:
        pytest.skip("Set AI_INDEX_TEST_DATABASE_HOST and AI_INDEX_TEST_DATABASE_PASSWORD")

    async def run() -> None:
        store = await EventIndexStore.connect(
            host=host,
            port=int(os.getenv("AI_INDEX_TEST_DATABASE_PORT", "5432")),
            database=os.getenv("AI_INDEX_TEST_DATABASE_NAME", "poruch"),
            user=os.getenv("AI_INDEX_TEST_DATABASE_USER", "poruch_ai_index"),
            password=password,
        )
        event_id = uuid4()
        first_message_id = uuid4()
        later_message_id = uuid4()
        occurred_at = datetime.now(UTC)
        try:
            applied = await store.apply_event(
                event_id=event_id,
                message_id=first_message_id,
                occurred_at=occurred_at,
                status="public",
                content_hash="a" * 64,
                model="integration-test",
                embedding=[0.01] * 768,
            )
            assert applied is True
            state = await store.get_state(event_id)
            assert state is not None
            assert state.content_hash == "a" * 64
            assert state.model == "integration-test"

            applied = await store.apply_event(
                event_id=event_id,
                message_id=first_message_id,
                occurred_at=occurred_at,
                status="private",
            )
            assert applied is False

            applied = await store.apply_event(
                event_id=event_id,
                message_id=later_message_id,
                occurred_at=occurred_at + timedelta(seconds=1),
                status="private",
            )
            assert applied is True
            state = await store.get_state(event_id)
            assert state is not None
            assert state.status == "private"
            assert state.content_hash is None

            applied = await store.apply_event(
                event_id=event_id,
                message_id=first_message_id,
                occurred_at=occurred_at,
                status="public",
                content_hash="b" * 64,
                model="integration-test",
                embedding=[0.02] * 768,
            )
            assert applied is False
            state = await store.get_state(event_id)
            assert state is not None
            assert state.status == "private"
            assert state.content_hash is None

            count = await store._pool.fetchval(
                "SELECT count(*) FROM ai_index.event_embeddings WHERE event_id = $1",
                event_id,
            )
            assert count == 0
        finally:
            await store._pool.execute(
                "DELETE FROM ai_index.event_index_state WHERE event_id = $1",
                event_id,
            )
            await store.close()

    asyncio.run(run())
