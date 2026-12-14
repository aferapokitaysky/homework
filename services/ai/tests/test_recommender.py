import json
from types import SimpleNamespace

import pytest

import app.recommender as recommender_module
from app.models import EventCandidate, RankingRequest
from app.recommender import Recommender
from app.settings import Settings


def test_rules_rank_interest_match_before_distance() -> None:
    request = RankingRequest(
        interests=["sport"],
        candidates=[
            EventCandidate(
                event_id="near",
                title="Кава",
                category="meetup",
                distance_km=1,
                starts_at="2026-12-14T10:00:00Z",
            ),
            EventCandidate(
                event_id="match",
                title="Біг у парку",
                category="sport",
                distance_km=20,
                starts_at="2026-12-14T10:00:00Z",
            ),
        ],
    )
    recommender = Recommender(Settings("test-token", "", "unused", 1))

    result = recommender.rank(request)

    assert result.source == "rules"
    assert [item.event_id for item in result.ranked_events] == ["match", "near"]


def test_rules_result_is_stable_for_equal_scores() -> None:
    request = RankingRequest(
        interests=["music"],
        candidates=[
            EventCandidate(
                event_id=event_id,
                title="Концерт",
                category="music",
                distance_km=5,
                starts_at="2026-12-14T10:00:00Z",
            )
            for event_id in ["b", "a"]
        ],
    )
    recommender = Recommender(Settings("test-token", "", "unused", 1))

    result = recommender.rank(request)

    assert [item.event_id for item in result.ranked_events] == ["a", "b"]


def test_candidate_distance_is_rounded_to_half_kilometer() -> None:
    event = EventCandidate(
        event_id="event",
        title="Зустріч",
        category="meetup",
        distance_km=2.37,
        starts_at="2026-12-14T10:00:00Z",
    )

    assert event.distance_km == 2.5


def test_gemini_result_is_accepted_when_every_candidate_is_ranked_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeInteractions:
        def create(self, **kwargs: object) -> SimpleNamespace:
            assert kwargs["store"] is False
            request_data = str(kwargs["input"])
            assert "38123456789" not in request_data
            assert "private@example.org" not in request_data
            assert "Концерт" not in request_data
            assert '"category": "music"' in request_data
            return SimpleNamespace(
                output_text=json.dumps(
                    {
                        "rankedEvents": [
                            {"eventId": "known-2", "score": 0.8, "reason": "збіг"},
                            {"eventId": "known-1", "score": 0.7, "reason": "поруч"},
                        ]
                    }
                )
            )

    class FakeClient:
        interactions = FakeInteractions()

        def __init__(self, api_key: str) -> None:
            assert api_key == "test-key"

        def close(self) -> None:
            pass

    monkeypatch.setattr(recommender_module.genai, "Client", FakeClient)
    request = RankingRequest(
        interests=["music"],
        candidates=[
            EventCandidate(
                event_id="known-1",
                title="Концерт 38123456789",
                description="private@example.org",
                category="music",
                distance_km=2,
                starts_at="2026-12-14T10:00:00Z",
            ),
            EventCandidate(
                event_id="known-2",
                title="Зустріч",
                category="meetup",
                distance_km=5,
                starts_at="2026-12-15T10:00:00Z",
            ),
        ],
    )

    result = Recommender(Settings("token", "test-key", "model", 1)).rank(request)

    assert result.source == "gemini"
    assert [item.event_id for item in result.ranked_events] == ["known-2", "known-1"]


@pytest.mark.parametrize(
    "ranked_events",
    [
        [{"eventId": "known-1", "score": 0.8, "reason": "неповний список"}],
        [
            {"eventId": "known-1", "score": 0.8, "reason": "повтор"},
            {"eventId": "known-1", "score": 0.7, "reason": "повтор"},
        ],
        [
            {"eventId": "known-1", "score": 0.8, "reason": "збіг"},
            {"eventId": "unknown", "score": 0.7, "reason": "невідома подія"},
        ],
    ],
)
def test_incomplete_or_invalid_gemini_result_uses_complete_rules_ranking(
    monkeypatch: pytest.MonkeyPatch,
    ranked_events: list[dict[str, object]],
) -> None:
    class FakeInteractions:
        def create(self, **_: object) -> SimpleNamespace:
            return SimpleNamespace(output_text=json.dumps({"rankedEvents": ranked_events}))

    class FakeClient:
        interactions = FakeInteractions()

        def __init__(self, api_key: str) -> None:
            assert api_key == "test-key"

        def close(self) -> None:
            pass

    monkeypatch.setattr(recommender_module.genai, "Client", FakeClient)
    request = RankingRequest(
        interests=["music"],
        candidates=[
            EventCandidate(
                event_id=event_id,
                title="Концерт" if event_id == "known-1" else "Зустріч",
                category="music" if event_id == "known-1" else "meetup",
                distance_km=2,
                starts_at="2026-12-14T10:00:00Z",
            )
            for event_id in ["known-1", "known-2"]
        ],
    )

    result = Recommender(Settings("token", "test-key", "model", 1)).rank(request)

    assert result.source == "rules"
    assert {item.event_id for item in result.ranked_events} == {"known-1", "known-2"}


def test_gemini_failure_uses_rules(monkeypatch: pytest.MonkeyPatch) -> None:
    class FakeInteractions:
        def create(self, **_: object) -> None:
            raise TimeoutError("provider timeout")

    class FakeClient:
        interactions = FakeInteractions()

        def __init__(self, api_key: str) -> None:
            assert api_key == "test-key"

        def close(self) -> None:
            pass

    monkeypatch.setattr(recommender_module.genai, "Client", FakeClient)
    request = RankingRequest(
        interests=["music"],
        candidates=[
            EventCandidate(
                event_id="known",
                title="Концерт",
                category="music",
                distance_km=2,
                starts_at="2026-12-14T10:00:00Z",
            )
        ],
    )

    result = Recommender(Settings("token", "test-key", "model", 1)).rank(request)

    assert result.source == "rules"
    assert result.ranked_events[0].event_id == "known"
