"""Building blocks every endpoint uses."""

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.infrastructure import Infrastructure


def infrastructure(request: Request) -> Infrastructure:
    return request.app.state.infrastructure


async def database_session(
    infrastructure: Annotated[Infrastructure, Depends(infrastructure)],
) -> AsyncIterator[AsyncSession]:
    """One session per request. Endpoints commit; anything uncommitted is rolled back."""
    async with infrastructure.sessions() as session:
        yield session


Services = Annotated[Infrastructure, Depends(infrastructure)]
Database = Annotated[AsyncSession, Depends(database_session)]


class Page[T](BaseModel):
    items: list[T]
    total: int


class _Paging(BaseModel):
    limit: int = Query(20, ge=1, le=100)
    offset: int = Query(0, ge=0)


Paging = Annotated[_Paging, Depends()]


def refuse_other_sites(request: Request) -> None:
    """Stops other websites from sending changes with a signed-in visitor's cookie.

    Browsers always send Origin with such requests; tools that send none carry no
    visitor's cookie either.
    """
    origin = request.headers.get("origin")
    if (
        request.method not in ("GET", "HEAD", "OPTIONS")
        and origin is not None
        and origin not in request.app.state.allowed_origins
    ):
        raise HTTPException(403, "This site may not send changes to PaperPilot.")
