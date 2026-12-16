import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.settings import Settings


def test_gemini_model_defaults_to_flash_lite_and_can_be_overridden(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    assert Settings.from_environment().gemini_model == "gemini-3.1-flash-lite"

    monkeypatch.setenv("GEMINI_MODEL", "custom-model")
    assert Settings.from_environment().gemini_model == "custom-model"


@pytest.mark.parametrize("timeout", ["", "abc", "0", "-1", "nan", "inf", "-inf"])
def test_gemini_timeout_rejects_invalid_values(
    monkeypatch: pytest.MonkeyPatch, timeout: str
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("GEMINI_TIMEOUT_SECONDS", timeout)

    with pytest.raises(
        ValueError, match="GEMINI_TIMEOUT_SECONDS must be a finite number greater than 0"
    ):
        Settings.from_environment()


def test_gemini_timeout_accepts_positive_fractional_seconds(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("GEMINI_TIMEOUT_SECONDS", "2.5")

    assert Settings.from_environment().gemini_timeout_seconds == 2.5


def test_production_requires_a_strong_service_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)

    with pytest.raises(ValueError, match="AI_SERVICE_TOKEN"):
        Settings.from_environment()


def test_missing_environment_does_not_enable_development_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)

    with pytest.raises(ValueError, match="AI_SERVICE_TOKEN"):
        Settings.from_environment()


def test_production_rejects_the_example_development_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv(
        "AI_SERVICE_TOKEN",
        "local-development-only-token-change-before-deploy",
    )

    with pytest.raises(ValueError, match="unique AI_SERVICE_TOKEN"):
        Settings.from_environment()


def test_internal_endpoint_requires_service_token() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/recommendations/rank",
            json={"interests": ["music"], "candidates": []},
        )

    assert response.status_code == 401


def test_internal_endpoint_validates_candidate_count() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/recommendations/rank",
            headers={"X-Service-Token": "local-development-token"},
            json={"interests": ["music"], "candidates": []},
        )

    assert response.status_code == 422


def test_internal_endpoint_rejects_duplicate_candidate_ids() -> None:
    candidate = {
        "eventId": "concert-1",
        "title": "Концерт",
        "description": "",
        "category": "music",
        "startsAt": "2026-12-14T10:00:00Z",
    }
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/recommendations/rank",
            headers={"X-Service-Token": "local-development-token"},
            json={"candidates": [candidate, candidate]},
        )

    assert response.status_code == 422
    assert "Candidate event IDs must be unique" in response.text


def test_semantic_search_requires_service_token() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/events/semantic-search",
            json={
                "query": "музика поруч",
                "candidateEventIds": ["38123456-7890-1234-5678-901234567890"],
            },
        )

    assert response.status_code == 401


def test_semantic_search_rejects_duplicate_candidate_ids() -> None:
    event_id = "38123456-7890-1234-5678-901234567890"
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/events/semantic-search",
            headers={"X-Service-Token": "local-development-token"},
            json={"query": "музика поруч", "candidateEventIds": [event_id, event_id]},
        )

    assert response.status_code == 422
    assert "Candidate event IDs must be unique" in response.text


def test_semantic_search_is_unavailable_without_embedding_configuration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for name in (
        "GEMINI_API_KEY",
        "AI_INDEX_DB_HOST",
        "AI_INDEX_DB_NAME",
        "AI_INDEX_DB_USER",
        "AI_INDEX_DB_PASSWORD",
    ):
        monkeypatch.delenv(name, raising=False)

    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/events/semantic-search",
            headers={"X-Service-Token": "local-development-token"},
            json={
                "query": "музика поруч",
                "candidateEventIds": ["38123456-7890-1234-5678-901234567890"],
            },
        )

    assert response.status_code == 503


def test_internal_endpoint_returns_camel_case_event_id() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/recommendations/rank",
            headers={"X-Service-Token": "local-development-token"},
            json={
                "interests": ["music"],
                "candidates": [
                    {
                        "eventId": "concert-1",
                        "title": "Концерт",
                        "description": "",
                        "category": "music",
                        "distanceKm": 2.37,
                        "startsAt": "2026-12-14T10:00:00Z",
                    }
                ],
            },
        )

    assert response.status_code == 200
    assert response.json()["rankedEvents"][0]["eventId"] == "concert-1"
    assert response.json()["rankedEvents"][0]["score"] == 0.995
    assert "reason" not in response.json()["rankedEvents"][0]
    assert response.json()["source"] == "rules"


@pytest.mark.parametrize("interests", [[], ["спорт"]])
def test_internal_endpoint_accepts_core_contract_without_location(interests: list[str]) -> None:
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/recommendations/rank",
            headers={"X-Service-Token": "local-development-token"},
            json={
                "interests": interests,
                "candidates": [
                    {
                        "eventId": "38123456-7890-1234-5678-901234567890",
                        "title": "Концерт",
                        "description": "",
                        "category": "music",
                        "startsAt": "2026-12-14T10:00:00Z",
                        "distanceKm": None,
                    }
                ],
            },
        )

    assert response.status_code == 200
    assert response.json()["rankedEvents"][0]["eventId"] == "38123456-7890-1234-5678-901234567890"
    assert response.json()["source"] == "rules"
