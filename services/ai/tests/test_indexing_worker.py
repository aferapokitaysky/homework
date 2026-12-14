import asyncio
import json
from datetime import UTC, datetime
from uuid import UUID

from app.indexing_settings import IndexingSettings
from app.indexing_worker import (
    DEAD_LETTER_QUEUE,
    EventIndexingWorker,
)


def settings(max_retries: int = 2) -> IndexingSettings:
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
        embedding_dimensions=768,
        gemini_timeout_seconds=5,
        max_retries=max_retries,
        retry_delay_ms=10000,
        prefetch_count=1,
    )


class FakeMessage:
    body = b"not-json"
    routing_key = "event.created"
    message_id = "message-1"
    type = "event.created"
    content_type = "application/json"
    headers: dict[str, object] = {}

    def __init__(self) -> None:
        self.acked = False
        self.nacked = False

    async def ack(self) -> None:
        self.acked = True

    async def nack(self, requeue: bool = False) -> None:
        self.nacked = requeue


class FakeExchange:
    def __init__(self) -> None:
        self.published: list[tuple[object, str, bool]] = []

    async def publish(self, message: object, routing_key: str, mandatory: bool) -> None:
        self.published.append((message, routing_key, mandatory))


class FakePublisher:
    def __init__(self) -> None:
        self.default_exchange = FakeExchange()
        self.retry_exchange = FakeExchange()

    async def get_exchange(self, _: str) -> FakeExchange:
        return self.retry_exchange


class IndexingStore:
    def __init__(self) -> None:
        self.writes: list[dict[str, object]] = []

    async def get_state(self, _: UUID) -> None:
        return None

    async def apply_event(self, **values: object) -> bool:
        self.writes.append(values)
        return True


class IndexingEmbedder:
    def __init__(self) -> None:
        self.inputs: list[str] = []

    async def embed(self, text: str) -> list[float]:
        self.inputs.append(text)
        return [0.0] * 768


def test_invalid_envelope_is_dead_lettered_before_ack() -> None:
    async def run() -> None:
        message = FakeMessage()
        publisher = FakePublisher()
        worker = EventIndexingWorker(settings())

        await worker._handle(message, publisher)

        assert message.acked is True
        assert message.nacked is False
        assert publisher.default_exchange.published[0][1:] == (DEAD_LETTER_QUEUE, True)

    asyncio.run(run())


def test_worker_integration_indexes_public_event_before_ack() -> None:
    async def run() -> None:
        message = FakeMessage()
        message.body = json.dumps(
            {
                "EventId": "48123456-7890-1234-5678-901234567890",
                "EventType": "event.created",
                "SchemaVersion": 1,
                "OccurredAt": datetime.now(UTC).isoformat(),
                "AggregateId": "38123456-7890-1234-5678-901234567890",
                "Event": {
                    "Visibility": "Public",
                    "Title": "Вечір настільних ігор",
                    "Description": "Напишіть на private@example.org",
                    "Category": "games",
                    "StartsAt": "2026-12-19T18:00:00+02:00",
                    "Phone": "+380 67 123 45 67",
                    "Latitude": 49.0628392,
                    "Longitude": 33.4149693,
                },
            }
        ).encode()
        store = IndexingStore()
        embedder = IndexingEmbedder()
        worker = EventIndexingWorker(settings(), store, embedder)

        await worker._handle(message, FakePublisher())

        assert message.acked is True
        assert store.writes[0]["status"] == "public"
        assert "private@example.org" not in embedder.inputs[0]
        assert "380 67 123 45 67" not in embedder.inputs[0]
        assert "49.0628392" not in embedder.inputs[0]

    asyncio.run(run())


def test_retry_publish_is_confirmed_before_ack_and_increments_counter() -> None:
    async def run() -> None:
        message = FakeMessage()
        publisher = FakePublisher()
        worker = EventIndexingWorker(settings())

        await worker._retry_or_dead_letter(message, publisher, RuntimeError("db secret detail"))

        assert message.acked is True
        assert message.nacked is False
        published, routing_key, mandatory = publisher.retry_exchange.published[0]
        assert routing_key == message.routing_key
        assert mandatory is True
        assert published.headers["x-retry-count"] == 1
        assert published.headers["x-last-error"] == "RuntimeError"
        assert "db secret detail" not in str(published.headers)

    asyncio.run(run())


def test_exhausted_retry_is_dead_lettered_without_another_retry_publish() -> None:
    async def run() -> None:
        message = FakeMessage()
        message.headers = {"x-retry-count": 2}
        publisher = FakePublisher()
        worker = EventIndexingWorker(settings(max_retries=2))

        await worker._retry_or_dead_letter(message, publisher, TimeoutError())

        assert message.acked is True
        assert publisher.retry_exchange.published == []
        assert publisher.default_exchange.published[0][1:] == (DEAD_LETTER_QUEUE, True)

    asyncio.run(run())


def test_retry_publish_failure_requeues_original_message() -> None:
    class FailingExchange(FakeExchange):
        async def publish(self, *_: object, **__: object) -> None:
            raise ConnectionError("broker unavailable")

    class FailingPublisher(FakePublisher):
        def __init__(self) -> None:
            super().__init__()
            self.retry_exchange = FailingExchange()

    async def run() -> None:
        message = FakeMessage()
        publisher = FailingPublisher()
        worker = EventIndexingWorker(settings())

        await worker._retry_or_dead_letter(message, publisher, TimeoutError())

        assert message.acked is False
        assert message.nacked is True

    asyncio.run(run())
