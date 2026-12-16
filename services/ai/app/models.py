from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        extra="forbid",
        populate_by_name=True,
        str_strip_whitespace=True,
    )


class EventCandidate(ApiModel):
    event_id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=400)
    category: str = Field(min_length=1, max_length=48, pattern=r"^[A-Za-z0-9_-]+$")
    distance_km: float | None = Field(default=None, ge=0, le=500)
    starts_at: datetime

    @field_validator("distance_km")
    @classmethod
    def round_distance(cls, value: float | None) -> float | None:
        return round(value * 2) / 2 if value is not None else None


class RankingRequest(ApiModel):
    interests: list[Annotated[str, Field(min_length=1, max_length=64)]] = Field(
        default_factory=list, max_length=20
    )
    candidates: list[EventCandidate] = Field(min_length=1, max_length=50)

    @model_validator(mode="after")
    def require_unique_candidate_ids(self) -> "RankingRequest":
        event_ids = [candidate.event_id for candidate in self.candidates]
        if len(event_ids) != len(set(event_ids)):
            raise ValueError("Candidate event IDs must be unique")
        return self


class RankedEvent(ApiModel):
    event_id: str
    score: float = Field(ge=0, le=1)


class RankingResponse(ApiModel):
    ranked_events: list[RankedEvent]
    source: Literal["gemini", "rules"]


class SemanticSearchRequest(ApiModel):
    query: str = Field(min_length=3, max_length=300)
    candidate_event_ids: list[UUID] = Field(min_length=1, max_length=500)

    @field_validator("candidate_event_ids")
    @classmethod
    def validate_candidate_ids(cls, values: list[UUID]) -> list[UUID]:
        if len(values) != len(set(values)):
            raise ValueError("Candidate event IDs must be unique")
        return values


class SemanticSearchResponse(ApiModel):
    matches: list[RankedEvent]
    source: Literal["gemini"]


class GeminiRanking(ApiModel):
    ranked_events: list[RankedEvent]
