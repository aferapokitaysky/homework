import asyncio
import os
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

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

            outsider_id = uuid4()
            matches = await store.search_public_candidates(
                embedding=[0.01] * 768,
                candidate_ids=[event_id, outsider_id],
                model="integration-test",
                limit=5,
            )
            assert [match.event_id for match in matches] == [event_id]
            assert matches[0].score == pytest.approx(1)

            applied = await store.apply_event(
                event_id=event_id,
                message_id=first_message_id,
                occurred_at=occurred_at,
                status="private",
            )
            assert applied is True
            state = await store.get_state(event_id)
            assert state is not None
            assert state.status == "private"
            assert state.content_hash is None
            assert (
                await store.search_public_candidates(
                    embedding=[0.01] * 768,
                    candidate_ids=[event_id],
                    model="integration-test",
                    limit=5,
                )
                == []
            )

            applied = await store.apply_event(
                event_id=event_id,
                message_id=later_message_id,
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

            reverse_event_id = uuid4()
            try:
                applied = await store.apply_event(
                    event_id=reverse_event_id,
                    message_id=first_message_id,
                    occurred_at=occurred_at,
                    status="private",
                )
                assert applied is True

                applied = await store.apply_event(
                    event_id=reverse_event_id,
                    message_id=later_message_id,
                    occurred_at=occurred_at,
                    status="public",
                    content_hash="c" * 64,
                    model="integration-test",
                    embedding=[0.03] * 768,
                )
                assert applied is False
                state = await store.get_state(reverse_event_id)
                assert state is not None
                assert state.status == "private"
                assert state.content_hash is None
            finally:
                await store._pool.execute(
                    "DELETE FROM ai_index.event_index_state WHERE event_id = $1",
                    reverse_event_id,
                )

            tie_event_id = uuid4()
            low_message_id = UUID("00000000-0000-0000-0000-000000000001")
            high_message_id = UUID("00000000-0000-0000-0000-000000000002")
            try:
                assert await store.apply_event(
                    event_id=tie_event_id,
                    message_id=high_message_id,
                    occurred_at=occurred_at,
                    status="private",
                )
                assert (
                    await store.apply_event(
                        event_id=tie_event_id,
                        message_id=low_message_id,
                        occurred_at=occurred_at,
                        status="private",
                    )
                    is False
                )
                state = await store.get_state(tie_event_id)
                assert state is not None
                assert state.message_id == high_message_id
            finally:
                await store._pool.execute(
                    "DELETE FROM ai_index.event_index_state WHERE event_id = $1",
                    tie_event_id,
                )
        finally:
            await store._pool.execute(
                "DELETE FROM ai_index.event_index_state WHERE event_id = $1",
                event_id,
            )
            await store.close()

    asyncio.run(run())
