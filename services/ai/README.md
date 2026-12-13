# AI service

Internal FastAPI service for ranking event candidates. The Core API remains responsible for authentication, candidate visibility, and the final response to the client.

## Run locally

```bash
cd services/ai
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload
```

The service uses deterministic ranking when `GEMINI_API_KEY` is unset. To enable Gemini, set `GEMINI_API_KEY` and optionally `GEMINI_MODEL`. The service-to-service endpoint requires `X-Service-Token`; set `AI_SERVICE_TOKEN` to a strong value outside local development.

## Endpoint

`POST /internal/v1/recommendations/rank` accepts up to 50 candidate events and up to 20 interests. Only event identifiers, short public descriptions, categories, start times, and rounded distances belong in this request. It must not contain account identifiers, exact coordinates, private messages, or tokens.

`GET /health/live` and `GET /health/ready` provide container health checks.
