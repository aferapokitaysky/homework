from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, status

from app.models import RankingRequest, RankingResponse
from app.recommender import Recommender
from app.settings import Settings

settings = Settings.from_environment()
recommender = Recommender(settings)


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    recommender.close()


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
