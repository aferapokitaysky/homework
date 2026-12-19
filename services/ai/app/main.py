import logging
from contextlib import asynccontextmanager
from typing import Annotated

import asyncpg
from fastapi import Depends, FastAPI, Header, HTTPException, Request, status

from app.assistant import AssistantRequest, AssistantResponse, answer_question
from app.event_embedder import GeminiEventEmbedder
from app.event_search import SemanticEventSearch, SemanticSearchSettings
from app.indexing_store import EventIndexStore
from app.models import (
    RankedEvent,
    RankingRequest,
    RankingResponse,
    SemanticSearchRequest,
    SemanticSearchResponse,
)
from app.recommender import Recommender
from app.settings import Settings

logger = logging.getLogger(__name__)
settings = Settings.from_environment()
recommender = Recommender(settings)


@asynccontextmanager
async def lifespan(application: FastAPI):
    try:
        search_settings = SemanticSearchSettings.from_environment()
    except ValueError as error:
        logger.error("Semantic event search configuration is invalid: %s", error)
        search_settings = None
    index_store = None
    embedder = None
    searcher = None
    if search_settings is not None:
        try:
            index_store = await EventIndexStore.connect(
                host=search_settings.database_host,
                port=search_settings.database_port,
                database=search_settings.database_name,
                user=search_settings.database_user,
                password=search_settings.database_password,
            )
            embedder = GeminiEventEmbedder(
                api_key=search_settings.gemini_api_key,
                model=search_settings.embedding_model,
                dimensions=search_settings.embedding_dimensions,
                timeout_seconds=search_settings.gemini_timeout_seconds,
            )
            searcher = SemanticEventSearch(index_store, embedder, search_settings.embedding_model)
        except (OSError, asyncpg.PostgresError, TimeoutError):
            logger.exception("Semantic event search could not connect to its index")
            if index_store is not None:
                await index_store.close()
            if embedder is not None:
                embedder.close()
            index_store = None
            embedder = None

    application.state.semantic_search = searcher
    yield
    recommender.close()
    if index_store is not None:
        await index_store.close()
    if embedder is not None:
        embedder.close()


app = FastAPI(
    title="Poruch AI Service",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    lifespan=lifespan,
)


def authenticate_service(
    token: Annotated[str | None, Header(alias="X-Service-Token")] = None,
) -> None:
    if not settings.authorize(token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid service credentials",
        )


@app.get("/health/live", include_in_schema=False)
def live() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/ready", include_in_schema=False)
def ready() -> dict[str, str]:
    return {"status": "ok", "mode": "gemini" if settings.gemini_api_key else "rules"}


@app.post(
    "/internal/v1/recommendations/rank",
    response_model=RankingResponse,
    dependencies=[Depends(authenticate_service)],
)
def rank(request: RankingRequest) -> RankingResponse:
    return recommender.rank(request)


@app.post(
    "/internal/v1/events/semantic-search",
    response_model=SemanticSearchResponse,
    dependencies=[Depends(authenticate_service)],
)
async def semantic_search(
    search_request: SemanticSearchRequest,
    request: Request,
) -> SemanticSearchResponse:
    searcher: SemanticEventSearch | None = getattr(request.app.state, "semantic_search", None)
    if searcher is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Semantic search is unavailable",
        )

    try:
        matches = await searcher.search(
            query=search_request.query,
            candidate_ids=search_request.candidate_event_ids,
        )
    except Exception:
        logger.exception("Semantic event search failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Semantic search is unavailable",
        ) from None

    return SemanticSearchResponse(
        matches=[RankedEvent(event_id=str(item.event_id), score=item.score) for item in matches],
        source="gemini",
    )

@app.post(
    "/internal/v1/assistant",
    response_model=AssistantResponse,
    dependencies=[Depends(authenticate_service)],
)
def assistant(request: AssistantRequest) -> AssistantResponse:
    try:
        return answer_question(request, settings)
    except Exception:
        logger.warning("Event assistant is unavailable")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail="Assistant is unavailable") from None
