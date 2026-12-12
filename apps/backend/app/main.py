from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI

from app.core import problems
from app.core.config import Settings
from app.core.http import refuse_other_sites
from app.core.infrastructure import Infrastructure
from app.core.queue import create_queue
from app.core.request_id import RequestIdMiddleware
from app.core.storage import FileStorage
from app.modules.audit.router import router as audit
from app.modules.auth.router import admin_router as admin_auth
from app.modules.auth.router import client_router as client_auth
from app.modules.health.router import router as health
from app.modules.invoices.router import admin_router as admin_invoices
from app.modules.invoices.router import client_router as client_invoices
from app.modules.invoices.usage import Prices
from app.modules.invoices.usage import router as usage
from app.modules.mailboxes.gmail import Google
from app.modules.mailboxes.router import router as mailboxes
from app.modules.mailboxes.secrets import TokenBox
from app.modules.organizations.router import router as organizations

API_PREFIX = "/api/v1"


def create_app(settings: Settings | None = None) -> FastAPI:
    """Application factory: `uvicorn app.main:create_app --factory`."""
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        infrastructure = Infrastructure(settings)
        app.state.infrastructure = infrastructure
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
    app.state.allowed_origins = settings.allowed_origins
    app.state.cookie_secure = settings.cookie_secure
    app.state.queue = create_queue(settings)
    app.state.storage = FileStorage(settings.storage_dir)
    # Gmail import (ADR-0021): both None while it is not configured. Tests swap in a fake Google.
    app.state.google = Google.from_settings(settings)
    app.state.token_box = TokenBox.from_settings(settings)
    app.state.mailbox_since_days = settings.mailbox_since_days
    # The model that reads every invoice; the careful one reads only some again (ADR-0020).
    app.state.prices = (
        Prices(
            model=settings.gemini_first_model,
            input_per_million=float(settings.ai_first_price_input_per_million),
            output_per_million=float(settings.ai_first_price_output_per_million),
        )
        if settings.gemini_first_model
        else Prices(
            model=settings.gemini_model,
            input_per_million=float(settings.ai_price_input_per_million),
            output_per_million=float(settings.ai_price_output_per_million),
        )
    )
    app.add_middleware(RequestIdMiddleware)
    problems.install(app)

    api = APIRouter(
        prefix=API_PREFIX,
        responses=problems.OPENAPI_RESPONSES,
        dependencies=[Depends(refuse_other_sites)],
    )
    # One line per module in app/modules/.
    for router in (
        health,
        admin_auth,
        client_auth,
        organizations,
        audit,
        client_invoices,
        admin_invoices,
        usage,
        mailboxes,
    ):
        api.include_router(router)
    app.include_router(api)
    return app
