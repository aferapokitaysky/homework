import asyncio
import json
from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import UUID

import pytest

import app.event_embedder as event_embedder_module
from app.event_embedder import GeminiEventEmbedder
from app.event_indexing import index_event_message
from app.event_ordering import incoming_event_wins
from app.indexing_messages import (
    EventIndexMessage,
    InvalidEventMessage,
    content_hash,
    sanitized_document_text,
)
from app.indexing_settings import IndexingSettings

EVENT_ID = UUID("38123456-7890-1234-5678-901234567890")
MESSAGE_ID = UUID("48123456-7890-1234-5678-901234567890")
OCCURRED_AT = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)


def make_message(
    event_type: str = "event.created",
    visibility: str = "Public",
    title: str = "Настільні ігри",
    description: str = "Зустріч у суботу",
) -> EventIndexMessage:
    body: dict[str, object] = {
        "EventId": str(MESSAGE_ID),
        "EventType": event_type,
        "SchemaVersion": 1,
        "OccurredAt": OCCURRED_AT.isoformat(),
        "AggregateId": str(EVENT_ID),
    }
    if event_type != "event.cancelled":
        body["Event"] = {
            "Visibility": visibility,
            "Title": title,
            "Description": description,
            "Category": "games",
            "StartsAt": "2026-12-19T18:00:00+02:00",
            "email": "private@example.org",
            "phone": "+380 67 123 45 67",
            "telegram": "@privateuser",
            "website": "https://example.org/event",
            "latitude": 49.0628392,
            "longitude": 33.4149693,
            "organizer": "Private organizer",
        }
    return EventIndexMessage.parse_body(json.dumps(body).encode(), event_type)


def make_tombstone_message(status: str) -> EventIndexMessage:
    if status == "private":
        return make_message(visibility="Private")
    return make_message(event_type="event.cancelled")


def settings() -> IndexingSettings:
    return IndexingSettings(
        database_host="localhost",
        database_port=5432,
        database_name="test",
        database_user="ai",
        database_password="password",
        rabbitmq_host="localhost",
        rabbitmq_port=5672,
        rabbitmq_user="user",
        rabbitmq_password="password",
        gemini_api_key="key",
        gemini_embedding_model="gemini-embedding-2",
        embedding_dimensions=3,
        gemini_timeout_seconds=5,
        max_retries=5,
        retry_delay_ms=10000,
        prefetch_count=1,
    )


class FakeStore:
    def __init__(self, previous: object | None = None) -> None:
        self.previous = previous
        self.writes: list[dict[str, object]] = []

    async def get_state(self, _: UUID) -> object | None:
        return self.previous

    async def apply_event(self, **values: object) -> bool:
        if self.previous is not None and not incoming_event_wins(
            occurred_at=values["occurred_at"],
            status=values["status"],
            message_id=values["message_id"],
            current_occurred_at=self.previous.occurred_at,
            current_status=self.previous.status,
            current_message_id=self.previous.message_id,
        ):
            return False
        self.writes.append(values)
        self.previous = SimpleNamespace(
            occurred_at=values["occurred_at"],
            status=values["status"],
            message_id=values["message_id"],
            content_hash=values.get("content_hash"),
            model=values.get("model"),
        )
        return True


class FakeEmbedder:
    def __init__(self) -> None:
        self.inputs: list[str] = []

    async def embed(self, text: str) -> list[float]:
        self.inputs.append(text)
        return [0.1, 0.2, 0.3]


def test_message_parser_accepts_existing_pascal_case_outbox_envelope() -> None:
    message = make_message()

    assert message.aggregate_id == EVENT_ID
    assert message.event is not None
    assert message.event.title == "Настільні ігри"


def test_message_parser_accepts_core_outbox_payload_wrapper() -> None:
    body = {
        "EventId": str(MESSAGE_ID),
        "EventType": "event.created",
        "SchemaVersion": 1,
        "OccurredAt": OCCURRED_AT.isoformat(),
        "AggregateId": str(EVENT_ID),
        "Payload": {
            "event": {
                "visibility": "Public",
                "title": "Настільні ігри",
                "description": "Зустріч у суботу",
                "category": "games",
                "startsAt": "2026-12-19T18:00:00+02:00",
            }
        },
    }

    message = EventIndexMessage.parse_body(json.dumps(body).encode(), "event.created")

    assert message.event is not None
    assert message.event.title == "Настільні ігри"


def test_private_tombstone_accepts_visibility_without_event_details() -> None:
    body = {
        "EventId": str(MESSAGE_ID),
        "EventType": "event.updated",
        "SchemaVersion": 1,
        "OccurredAt": OCCURRED_AT.isoformat(),
        "AggregateId": str(EVENT_ID),
        "Payload": {"event": {"visibility": "Private"}},
    }

    message = EventIndexMessage.parse_body(json.dumps(body).encode(), "event.updated")

    assert message.event is not None
    assert message.event.visibility == "Private"
    assert message.event.title == ""


def test_message_parser_rejects_routing_key_mismatch() -> None:
    body = {
        "EventId": str(MESSAGE_ID),
        "EventType": "event.created",
        "SchemaVersion": 1,
        "OccurredAt": OCCURRED_AT.isoformat(),
        "AggregateId": str(EVENT_ID),
        "Event": {
            "Visibility": "Public",
            "Title": "Подія",
            "Description": "",
            "Category": "meetup",
            "StartsAt": OCCURRED_AT.isoformat(),
        },
    }
    with pytest.raises(InvalidEventMessage, match="routing key"):
        EventIndexMessage.parse_body(json.dumps(body).encode(), "event.updated")


def test_message_parser_requires_event_document_for_create_and_update() -> None:
    body = {
        "EventId": str(MESSAGE_ID),
        "EventType": "event.updated",
        "SchemaVersion": 1,
        "OccurredAt": OCCURRED_AT.isoformat(),
        "AggregateId": str(EVENT_ID),
    }

    with pytest.raises(InvalidEventMessage, match="payload is required"):
        EventIndexMessage.parse_body(json.dumps(body).encode(), "event.updated")


def test_message_parser_rejects_oversized_envelope() -> None:
    with pytest.raises(InvalidEventMessage, match="maximum message size"):
        EventIndexMessage.parse_body(b" " * (32 * 1024 + 1), "event.created")


def test_gemini_document_excludes_contact_location_and_account_fields() -> None:
    document = make_message(
        description="Зустріч у суботу за координатами 49.0628392 33.4149693"
    ).event
    assert document is not None

    result = sanitized_document_text(document)

    assert "Настільні ігри" in result
    assert "Зустріч у суботу" in result
    assert "private@example.org" not in result
    assert "380 67 123 45 67" not in result
    assert "49.0628392" not in result
    assert "privateuser" not in result
    assert "example.org" not in result
    assert "Private organizer" not in result


def test_content_hash_includes_model_and_dimension_configuration() -> None:
    assert content_hash("event", "model-a", 768) != content_hash("event", "model-b", 768)
    assert content_hash("event", "model-a", 768) != content_hash("event", "model-a", 3072)


@pytest.mark.parametrize("tombstone_status", ["private", "cancelled"])
def test_equal_timestamp_tombstone_wins_over_public_in_both_orders(
    tombstone_status: str,
) -> None:
    public_id = UUID("38123456-0000-0000-0000-000000000001")
    tombstone_id = UUID("38123456-0000-0000-0000-000000000002")

    assert incoming_event_wins(
        OCCURRED_AT, tombstone_status, tombstone_id, OCCURRED_AT, "public", public_id
    )
    assert not incoming_event_wins(
        OCCURRED_AT, "public", public_id, OCCURRED_AT, tombstone_status, tombstone_id
    )


@pytest.mark.parametrize("tombstone_status", ["private", "cancelled"])
def test_indexing_keeps_tombstone_when_public_message_arrives_after_it(
    tombstone_status: str,
) -> None:
    async def run() -> None:
        store = FakeStore()
        embedder = FakeEmbedder()
        tombstone = make_tombstone_message(tombstone_status)
        public = make_message()

        await index_event_message(tombstone, store, embedder, settings())
        result = await index_event_message(public, store, embedder, settings())

        assert result.status == "stale"
        assert embedder.inputs == []
        assert store.previous.status == tombstone_status

    asyncio.run(run())


@pytest.mark.parametrize("tombstone_status", ["private", "cancelled"])
def test_indexing_applies_tombstone_when_public_message_arrives_first(
    tombstone_status: str,
) -> None:
    async def run() -> None:
        store = FakeStore()
        embedder = FakeEmbedder()

        public_result = await index_event_message(make_message(), store, embedder, settings())
        tombstone_result = await index_event_message(
            make_tombstone_message(tombstone_status), store, embedder, settings()
        )

        assert public_result.indexed is True
        assert tombstone_result.status == tombstone_status
        assert store.previous.status == tombstone_status
        assert len(embedder.inputs) == 1
        assert store.writes[-1]["status"] == tombstone_status

    asyncio.run(run())


def test_equal_timestamp_same_status_uses_uuid_tie_break() -> None:
    lower_id = UUID("38123456-0000-0000-0000-000000000001")
    higher_id = UUID("38123456-0000-0000-0000-000000000002")

    assert incoming_event_wins(OCCURRED_AT, "public", higher_id, OCCURRED_AT, "public", lower_id)
    assert not incoming_event_wins(
        OCCURRED_AT, "public", lower_id, OCCURRED_AT, "public", higher_id
    )


def test_settings_reject_vector_dimension_incompatible_with_database_schema(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AI_INDEX_EMBEDDING_DIMENSIONS", "3072")

    with pytest.raises(ValueError, match="AI_INDEX_EMBEDDING_DIMENSIONS"):
        IndexingSettings.from_environment()


def test_gemini_embedder_uses_configured_model_timeout_and_dimensions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeModels:
        def embed_content(self, **values: object) -> object:
            assert values["model"] == "configured-embedding-model"
            assert values["contents"] == "public event text"
            assert values["config"].output_dimensionality == 3
            return SimpleNamespace(embeddings=[SimpleNamespace(values=[0.1, 0.2, 0.3])])

    class FakeClient:
        models = FakeModels()

        def __init__(self, api_key: str, http_options: object) -> None:
            assert api_key == "configured-key"
            assert http_options.timeout == 2500

        def close(self) -> None:
            pass

    monkeypatch.setattr(event_embedder_module.genai, "Client", FakeClient)
    embedder = GeminiEventEmbedder("configured-key", "configured-embedding-model", 3, 2.5)

    result = asyncio.run(embedder.embed("public event text"))

    assert result == [0.1, 0.2, 0.3]
    embedder.close()


def test_private_event_deletes_embedding_without_calling_gemini() -> None:
    async def run() -> None:
        store = FakeStore()
        embedder = FakeEmbedder()
        result = await index_event_message(
            make_message(visibility="Private"), store, embedder, settings()
        )

        assert result.status == "private"
        assert embedder.inputs == []
        assert store.writes[0]["status"] == "private"
        assert store.writes[0].get("embedding") is None

    asyncio.run(run())


def test_private_tombstone_never_sends_event_details_to_embedder() -> None:
    async def run() -> None:
        body = {
            "EventId": str(MESSAGE_ID),
            "EventType": "event.updated",
            "SchemaVersion": 1,
            "OccurredAt": OCCURRED_AT.isoformat(),
            "AggregateId": str(EVENT_ID),
            "Payload": {"event": {"visibility": "Private"}},
        }
        message = EventIndexMessage.parse_body(json.dumps(body).encode(), "event.updated")
        store = FakeStore()
        embedder = FakeEmbedder()

        result = await index_event_message(message, store, embedder, settings())

        assert result.status == "private"
        assert store.writes[0]["status"] == "private"
        assert embedder.inputs == []

    asyncio.run(run())


def test_cancelled_event_removes_embedding_without_gemini() -> None:
    async def run() -> None:
        store = FakeStore()
        embedder = FakeEmbedder()
        result = await index_event_message(
            make_message(event_type="event.cancelled"), store, embedder, settings()
        )

        assert result.status == "cancelled"
        assert store.writes[0]["status"] == "cancelled"
        assert embedder.inputs == []

    asyncio.run(run())


def test_public_event_indexes_only_sanitized_allowlisted_text() -> None:
    async def run() -> None:
        store = FakeStore()
        embedder = FakeEmbedder()
        result = await index_event_message(make_message(), store, embedder, settings())

        assert result.status == "public"
        assert result.indexed is True
        assert len(embedder.inputs) == 1
        assert "private@example.org" not in embedder.inputs[0]
        assert "380 67 123 45 67" not in embedder.inputs[0]
        assert "49.0628392" not in embedder.inputs[0]
        assert "Private organizer" not in embedder.inputs[0]
        assert store.writes[0]["embedding"] == [0.1, 0.2, 0.3]

    asyncio.run(run())


def test_duplicate_message_does_not_call_gemini_again() -> None:
    async def run() -> None:
        event = make_message()
        assert event.event is not None
        document = sanitized_document_text(event.event)
        previous = SimpleNamespace(
            occurred_at=OCCURRED_AT,
            message_id=MESSAGE_ID,
            status="public",
            content_hash=content_hash(document, "gemini-embedding-2", 3),
            model="gemini-embedding-2",
        )
        store = FakeStore(previous)
        embedder = FakeEmbedder()
        result = await index_event_message(event, store, embedder, settings())

        assert result.status == "duplicate"
        assert embedder.inputs == []
        assert store.writes == []

    asyncio.run(run())


def test_older_public_event_does_not_replace_newer_state() -> None:
    async def run() -> None:
        newer_message_id = UUID("58123456-7890-1234-5678-901234567890")
        previous = SimpleNamespace(
            occurred_at=OCCURRED_AT.replace(hour=13),
            message_id=newer_message_id,
            status="public",
            content_hash="newer-hash",
            model="gemini-embedding-2",
        )
        store = FakeStore(previous)
        embedder = FakeEmbedder()
        result = await index_event_message(make_message(), store, embedder, settings())

        assert result.status == "stale"
        assert embedder.inputs == []
        assert store.writes == []

    asyncio.run(run())
