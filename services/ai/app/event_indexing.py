import logging
from dataclasses import dataclass

from app.event_embedder import GeminiEventEmbedder
from app.event_ordering import incoming_event_wins
from app.indexing_messages import (
    EventIndexMessage,
    InvalidEventMessage,
    content_hash,
    sanitized_document_text,
)
from app.indexing_settings import IndexingSettings
from app.indexing_store import EventIndexStore

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class IndexResult:
    status: str
    indexed: bool


async def index_event_message(
    message: EventIndexMessage,
    store: EventIndexStore,
    embedder: GeminiEventEmbedder,
    settings: IndexingSettings,
) -> IndexResult:
    if message.event_type == "event.cancelled":
        applied = await store.apply_event(
            event_id=message.aggregate_id,
            message_id=message.message_id,
            occurred_at=message.occurred_at,
            status="cancelled",
        )
        return IndexResult(status="cancelled" if applied else "stale", indexed=False)

    event = message.event
    if event is None:
        raise ValueError("Indexing event is missing its event payload")

    if event.visibility.casefold() != "public":
        applied = await store.apply_event(
            event_id=message.aggregate_id,
            message_id=message.message_id,
            occurred_at=message.occurred_at,
            status="private",
        )
        return IndexResult(status="private" if applied else "stale", indexed=False)

    document = sanitized_document_text(event)
    if not document:
        raise InvalidEventMessage("Public event has no indexable text after privacy filtering")

    digest = content_hash(
        document,
        settings.gemini_embedding_model,
        settings.embedding_dimensions,
    )
    previous = await store.get_state(message.aggregate_id)
    if previous is not None:
        if not incoming_event_wins(
            occurred_at=message.occurred_at,
            status="public",
            message_id=message.message_id,
            current_occurred_at=previous.occurred_at,
            current_status=previous.status,
            current_message_id=previous.message_id,
        ):
            if (
                previous.occurred_at == message.occurred_at
                and previous.status == "public"
                and previous.message_id == message.message_id
            ):
                return IndexResult(status="duplicate", indexed=False)
            return IndexResult(status="stale", indexed=False)

    embedding = None
    if (
        previous is None
        or previous.status != "public"
        or previous.content_hash != digest
        or previous.model != settings.gemini_embedding_model
    ):
        embedding = await embedder.embed(document)

    applied = await store.apply_event(
        event_id=message.aggregate_id,
        message_id=message.message_id,
        occurred_at=message.occurred_at,
        status="public",
        content_hash=digest,
        model=settings.gemini_embedding_model,
        embedding=embedding,
    )
    if not applied:
        logger.info("Skipped stale AI event indexing message for %s", message.aggregate_id)
        return IndexResult(status="stale", indexed=False)
    return IndexResult(status="public", indexed=embedding is not None)
