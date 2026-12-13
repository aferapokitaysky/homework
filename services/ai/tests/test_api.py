import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.settings import Settings


def test_production_requires_a_strong_service_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)

    with pytest.raises(ValueError, match="AI_SERVICE_TOKEN"):
        Settings.from_environment()


def test_internal_endpoint_requires_service_token() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/recommendations/rank",
            json={"interests": ["музика"], "candidates": []},
        )

    assert response.status_code == 401


def test_internal_endpoint_validates_candidate_count() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/recommendations/rank",
            headers={"X-Service-Token": "local-development-token"},
            json={"interests": ["музика"], "candidates": []},
        )

    assert response.status_code == 422


def test_internal_endpoint_returns_camel_case_event_id() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/recommendations/rank",
            headers={"X-Service-Token": "local-development-token"},
            json={
                "interests": ["музика"],
                "candidates": [
                    {
                        "eventId": "concert-1",
                        "title": "Концерт",
                        "description": "",
                        "category": "музика",
                        "distanceKm": 2.37,
                        "startsAt": "2026-12-14T10:00:00Z",
                    }
                ],
            },
        )

    assert response.status_code == 200
    assert response.json()["rankedEvents"][0]["eventId"] == "concert-1"
    assert response.json()["rankedEvents"][0]["score"] == 0.995
    assert response.json()["source"] == "rules"
