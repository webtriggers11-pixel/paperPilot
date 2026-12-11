import asyncio
import logging
from typing import Literal

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel

from app.core.infrastructure import Check

logger = logging.getLogger(__name__)

type State = Literal["ok", "unavailable"]


class Liveness(BaseModel):
    status: Literal["ok"] = "ok"


class Readiness(BaseModel):
    status: State
    services: dict[str, State]


router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live")
async def live() -> Liveness:
    """The process is up. Does not touch any other service."""
    return Liveness()


@router.get("/ready", responses={503: {"model": Readiness, "description": "Not ready"}})
async def ready(request: Request, response: Response) -> Readiness:
    """Every service the API depends on answers."""
    checks: dict[str, Check] = request.app.state.checks
    timeout: float = request.app.state.check_timeout
    states = await asyncio.gather(*(_run(name, check, timeout) for name, check in checks.items()))
    healthy = all(state == "ok" for state in states)
    if not healthy:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return Readiness(
        status="ok" if healthy else "unavailable",
        services=dict(zip(checks, states, strict=True)),
    )


async def _run(name: str, check: Check, timeout_seconds: float) -> State:
    try:
        async with asyncio.timeout(timeout_seconds):
            await check()
    except Exception as error:
        # Only the type: driver messages can contain hosts and credentials.
        logger.warning("readiness check failed: %s (%s)", name, type(error).__name__)
        return "unavailable"
    return "ok"
