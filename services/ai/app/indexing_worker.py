import asyncio
import logging
import signal
from contextlib import suppress
from typing import Any

import aio_pika
from aio_pika.abc import AbstractIncomingMessage

from app.event_embedder import GeminiEventEmbedder
from app.event_indexing import index_event_message
from app.indexing_messages import EventIndexMessage, InvalidEventMessage
from app.indexing_settings import IndexingSettings
from app.indexing_store import EventIndexStore

logger = logging.getLogger(__name__)

DOMAIN_EXCHANGE = "poruch.domain-events"
INDEX_QUEUE = "poruch.ai.event-indexing"
RETRY_EXCHANGE = "poruch.ai.indexing-retry"
RETRY_QUEUE = "poruch.ai.indexing-retry"
DEAD_LETTER_QUEUE = "poruch.ai.indexing-dead-letter"
EVENT_ROUTING_KEYS = ("event.created", "event.updated", "event.cancelled")


class EventIndexingWorker:
    def __init__(
        self,
        settings: IndexingSettings,
        store: EventIndexStore | None = None,
        embedder: GeminiEventEmbedder | None = None,
    ) -> None:
        self._settings = settings
        self._store = store
        self._embedder = embedder

    async def run(self, stop: asyncio.Event) -> None:
        connection = await aio_pika.connect_robust(
            host=self._settings.rabbitmq_host,
            port=self._settings.rabbitmq_port,
            login=self._settings.rabbitmq_user,
            password=self._settings.rabbitmq_password,
            virtualhost="/",
            timeout=10,
        )
        try:
            publisher = await connection.channel(publisher_confirms=True, on_return_raises=True)
            consumer = await connection.channel()
            await consumer.set_qos(prefetch_count=self._settings.prefetch_count)
            queue = await self._declare_topology(consumer)
            if not self._settings.gemini_api_key:
                logger.warning(
                    "Gemini API key is missing; durable event queue consumption is paused"
                )
                await stop.wait()
                return

            if self._store is None:
                self._store = await EventIndexStore.connect(
                    self._settings.database_host,
                    self._settings.database_port,
                    self._settings.database_name,
                    self._settings.database_user,
                    self._settings.database_password,
                )
            if self._embedder is None:
                self._embedder = GeminiEventEmbedder(
                    self._settings.gemini_api_key,
                    self._settings.gemini_embedding_model,
                    self._settings.embedding_dimensions,
                    self._settings.gemini_timeout_seconds,
                )

            logger.info("AI event index worker is consuming the durable event queue")
            async with queue.iterator() as iterator:
                stop_task = asyncio.create_task(stop.wait())
                try:
                    while not stop.is_set():
                        next_message = asyncio.create_task(iterator.__anext__())
                        done, _ = await asyncio.wait(
                            (next_message, stop_task),
                            return_when=asyncio.FIRST_COMPLETED,
                        )
                        if stop_task in done:
                            next_message.cancel()
                            with suppress(asyncio.CancelledError, StopAsyncIteration):
                                await next_message
                            break
                        try:
                            message = next_message.result()
                        except StopAsyncIteration:
                            break
                        await self._handle(message, publisher)
                finally:
                    stop_task.cancel()
                    with suppress(asyncio.CancelledError):
                        await stop_task
        finally:
            await connection.close()
            if self._embedder is not None:
                self._embedder.close()
            if self._store is not None:
                await self._store.close()

    async def _declare_topology(self, channel: Any) -> Any:
        exchange = await channel.declare_exchange(
            DOMAIN_EXCHANGE,
            aio_pika.ExchangeType.TOPIC,
            durable=True,
        )
        retry_exchange = await channel.declare_exchange(
            RETRY_EXCHANGE,
            aio_pika.ExchangeType.TOPIC,
            durable=True,
        )
        await channel.declare_queue(DEAD_LETTER_QUEUE, durable=True)
        retry_queue = await channel.declare_queue(
            RETRY_QUEUE,
            durable=True,
            arguments={
                "x-message-ttl": self._settings.retry_delay_ms,
                "x-dead-letter-exchange": DOMAIN_EXCHANGE,
            },
        )
        for routing_key in EVENT_ROUTING_KEYS:
            await retry_queue.bind(retry_exchange, routing_key=routing_key)
        queue = await channel.declare_queue(INDEX_QUEUE, durable=True)
        for routing_key in EVENT_ROUTING_KEYS:
            await queue.bind(exchange, routing_key=routing_key)
        return queue

    async def _handle(
        self,
        message: AbstractIncomingMessage,
        publisher: Any,
    ) -> None:
        try:
            routing_key = message.routing_key or ""
            event = EventIndexMessage.parse_body(message.body, routing_key)
            if self._store is None or self._embedder is None:
                raise RuntimeError("AI indexing dependencies are unavailable")
            result = await index_event_message(event, self._store, self._embedder, self._settings)
            await message.ack()
            logger.info(
                "Handled event indexing message %s as %s",
                event.message_id,
                result.status,
            )
        except InvalidEventMessage as error:
            logger.warning("Invalid AI indexing message was sent to dead-letter queue: %s", error)
            await self._dead_letter(message, publisher, "invalid-message")
        except asyncio.CancelledError:
            raise
        except Exception as error:
            await self._retry_or_dead_letter(message, publisher, error)

    async def _retry_or_dead_letter(
        self,
        message: AbstractIncomingMessage,
        publisher: Any,
        error: Exception,
    ) -> None:
        headers = dict(message.headers or {})
        raw_retry_count = headers.get("x-retry-count", 0)
        if isinstance(raw_retry_count, bytes):
            raw_retry_count = raw_retry_count.decode("ascii", errors="ignore")
        if not isinstance(raw_retry_count, (int, float, str)):
            raw_retry_count = 0
        try:
            retry_count = max(0, int(raw_retry_count))
        except (TypeError, ValueError):
            retry_count = 0

        if retry_count >= self._settings.max_retries:
            logger.error(
                "AI indexing message exhausted retries and will be dead-lettered (%s)",
                type(error).__name__,
            )
            await self._dead_letter(message, publisher, "retries-exhausted")
            return

        headers["x-retry-count"] = retry_count + 1
        headers["x-last-error"] = type(error).__name__
        retry_message = aio_pika.Message(
            body=message.body,
            headers=headers,
            message_id=message.message_id,
            type=message.type,
            content_type=message.content_type,
            delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
        )
        try:
            retry_exchange = await publisher.get_exchange(RETRY_EXCHANGE)
            await retry_exchange.publish(
                retry_message,
                routing_key=message.routing_key,
                mandatory=True,
            )
        except Exception:
            logger.exception("Could not publish AI indexing retry; original message is requeued")
            await message.nack(requeue=True)
            return
        await message.ack()

    async def _dead_letter(
        self,
        message: AbstractIncomingMessage,
        publisher: Any,
        reason: str,
    ) -> None:
        headers = dict(message.headers or {})
        headers["x-dead-letter-reason"] = reason
        dead_message = aio_pika.Message(
            body=message.body,
            headers=headers,
            message_id=message.message_id,
            type=message.type,
            content_type=message.content_type,
            delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
        )
        try:
            await publisher.default_exchange.publish(
                dead_message,
                routing_key=DEAD_LETTER_QUEUE,
                mandatory=True,
            )
        except Exception:
            logger.exception(
                "Could not publish AI indexing dead letter; original message is requeued"
            )
            await message.nack(requeue=True)
            return
        await message.ack()


async def run_worker() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    settings = IndexingSettings.from_environment()
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for signal_name in ("SIGINT", "SIGTERM"):
        signal_value = getattr(signal, signal_name)
        with suppress(NotImplementedError):
            loop.add_signal_handler(signal_value, stop.set)

    await EventIndexingWorker(settings).run(stop)


if __name__ == "__main__":
    asyncio.run(run_worker())
