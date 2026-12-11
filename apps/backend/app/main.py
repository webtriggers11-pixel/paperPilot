from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI

from app.core import problems
from app.core.config import Settings
from app.core.infrastructure import Infrastructure
from app.core.request_id import RequestIdMiddleware
from app.modules.health.router import router as health

API_PREFIX = "/api/v1"


def create_app(settings: Settings | None = None) -> FastAPI:
    """Application factory: `uvicorn app.main:create_app --factory`."""
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        infrastructure = Infrastructure(settings)
        app.state.checks = infrastructure.checks()
        try:
            yield
        finally:
            await infrastructure.close()

    app = FastAPI(
        title="PaperPilot API",
        version="0.1.0",
        lifespan=lifespan,
        openapi_url=f"{API_PREFIX}/openapi.json",
        docs_url=f"{API_PREFIX}/docs",
        redoc_url=None,
    )
    app.state.check_timeout = settings.health_check_timeout_seconds
    app.add_middleware(RequestIdMiddleware)
    problems.install(app)

    api = APIRouter(prefix=API_PREFIX, responses=problems.OPENAPI_RESPONSES)
    # One line per module in app/modules/.
    api.include_router(health)
    app.include_router(api)
    return app
