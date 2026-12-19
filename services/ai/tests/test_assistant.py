from unittest.mock import MagicMock, patch

import pytest
from pydantic import ValidationError

from app.assistant import AssistantRequest, answer_question
from app.settings import Settings


def test_assistant_requires_configuration() -> None:
    settings = Settings("token", "", "model", 8)
    with pytest.raises(RuntimeError):
        answer_question(AssistantRequest(question="Что проходит сегодня?"), settings)


def test_assistant_sends_only_supplied_events_and_closes_client() -> None:
    settings = Settings("token", "key", "model", 8)
    request = AssistantRequest.model_validate(
        {
            "question": "Есть джаз?",
            "events": [
                {"title": "Джаз", "category": "music", "startsAt": "2027-01-01", "venue": "Клуб"}
            ],
        }
    )
    client = MagicMock()
    client.interactions.create.return_value.output_text = "Джаз в клубе."
    with patch("app.assistant.genai.Client", return_value=client):
        assert answer_question(request, settings).answer == "Джаз в клубе."
    assert client.interactions.create.call_args.kwargs["store"] is False
    client.close.assert_called_once()


def test_assistant_rejects_oversized_question() -> None:
    with pytest.raises(ValidationError):
        AssistantRequest(question="x" * 1001)


def test_assistant_limits_conversation_history() -> None:
    with pytest.raises(ValidationError):
        AssistantRequest.model_validate(
            {
                "question": "Что ещё?",
                "history": [{"question": "Вопрос", "answer": "Ответ"}] * 6,
            }
        )
