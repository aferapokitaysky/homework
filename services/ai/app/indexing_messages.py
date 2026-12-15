import hashlib
import re
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AliasChoices,
    AliasPath,
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)


class InvalidEventMessage(ValueError):
    pass


MAX_EVENT_MESSAGE_BYTES = 32 * 1024


class EventDocument(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    visibility: str = Field(
        validation_alias=AliasChoices("visibility", "Visibility"), min_length=1, max_length=24
    )
    title: str = Field(default="", validation_alias=AliasChoices("title", "Title"), max_length=160)
    description: str = Field(
        default="", validation_alias=AliasChoices("description", "Description"), max_length=4000
    )
    category: str = Field(
        default="", validation_alias=AliasChoices("category", "Category"), max_length=64
    )
    starts_at: datetime | None = Field(
        default=None, validation_alias=AliasChoices("startsAt", "StartsAt", "starts_at")
    )

    @model_validator(mode="after")
    def require_public_event_fields(self) -> "EventDocument":
        if self.visibility.casefold() == "public" and (
            not self.title or not self.category or self.starts_at is None
        ):
            raise ValueError("Public events require a title, category, and start time")
        return self

    @field_validator("starts_at")
    @classmethod
    def require_timezone(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("startsAt must include a timezone")
        return value.astimezone(timezone.utc)


class EventIndexMessage(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    message_id: UUID = Field(
        validation_alias=AliasChoices("eventId", "EventId", "messageId", "MessageId")
    )
    event_type: Literal["event.created", "event.updated", "event.cancelled"] = Field(
        validation_alias=AliasChoices("eventType", "EventType", "type", "Type")
    )
    schema_version: Annotated[int, Field(ge=1, le=1)] = Field(
        validation_alias=AliasChoices("schemaVersion", "SchemaVersion")
    )
    occurred_at: datetime = Field(validation_alias=AliasChoices("occurredAt", "OccurredAt"))
    aggregate_id: UUID = Field(validation_alias=AliasChoices("aggregateId", "AggregateId"))
    event: EventDocument | None = Field(
        default=None,
        validation_alias=AliasChoices(
            "event",
            "Event",
            "data",
            "Data",
            AliasPath("payload", "event"),
            AliasPath("payload", "Event"),
            AliasPath("Payload", "event"),
            AliasPath("Payload", "Event"),
        ),
    )

    @field_validator("occurred_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("occurredAt must include a timezone")
        return value.astimezone(timezone.utc)

    @classmethod
    def parse_body(cls, body: bytes, routing_key: str) -> "EventIndexMessage":
        if len(body) > MAX_EVENT_MESSAGE_BYTES:
            raise InvalidEventMessage("Event envelope exceeds the maximum message size")
        try:
            message = cls.model_validate_json(body)
        except ValidationError as error:
            raise InvalidEventMessage("Invalid event envelope") from error
        if message.event_type != routing_key:
            raise InvalidEventMessage("RabbitMQ routing key does not match event type")
        if message.event_type in {"event.created", "event.updated"} and message.event is None:
            raise InvalidEventMessage("Public event payload is required for indexing events")
        return message


_EMAIL = re.compile(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b")
_PHONE = re.compile(r"(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)")
_COORDINATES = re.compile(r"(?<!\d)-?\d{1,2}\.\d{3,}\s*(?:[,;/]|\s)\s*-?\d{1,3}\.\d{3,}(?!\d)")
_URL = re.compile(r"(?i)\b(?:https?://|www\.|t\.me/)[^\s]+")
_HANDLE = re.compile(r"(?<![\w.])@[A-Za-z0-9_]{4,}")
_WHITESPACE = re.compile(r"\s+")


def sanitized_document_text(event: EventDocument) -> str:
    fields = (event.title, event.category, event.description)
    text = " ".join(fields)
    text = _EMAIL.sub(" ", text)
    text = _PHONE.sub(" ", text)
    text = _COORDINATES.sub(" ", text)
    text = _URL.sub(" ", text)
    text = _HANDLE.sub(" ", text)
    return _WHITESPACE.sub(" ", text).strip()[:2400]


def content_hash(text: str, model: str, dimensions: int) -> str:
    identity = f"{model}\0{dimensions}\0{text}".encode("utf-8")
    return hashlib.sha256(identity).hexdigest()
