"""Building blocks every endpoint uses."""

from collections.abc import AsyncIterator
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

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

# Counting stops here: an exact figure past it costs a full scan and tells a person nothing more.
COUNT_LIMIT = 10_000


class CursorPage[T](BaseModel):
    """Newest first. Ask for the next page with `before=<next>`; `next` is null on the last page.

    Only the first page is counted (`total` is null after it), and only up to COUNT_LIMIT:
    `total_is_limited` says there are more than `total`.
    """

    items: list[T]
    next: UUID | None
    total: int | None
    total_is_limited: bool = False


class _Cursor(BaseModel):
    limit: int = Query(20, ge=1, le=100)
    before: UUID | None = Query(None, description="The `next` of the page before this one.")


Cursor = Annotated[_Cursor, Depends()]


async def read_page(
    db: AsyncSession, query: Select[Any], id_column: InstrumentedAttribute[UUID], cursor: _Cursor
) -> tuple[list[Any], UUID | None, int | None, bool]:
    """Rows of one page by time-ordered id (an index walk, however deep), plus the capped count.

    The first thing selected must be the record whose id pages. Returns the rows, the cursor for
    the next page and, on the first page only, the count.
    """
    total: int | None = None
    limited = False
    if cursor.before is None:
        ids = query.with_only_columns(id_column).limit(COUNT_LIMIT + 1).subquery()
        counted = await db.scalar(select(func.count()).select_from(ids)) or 0
        total, limited = min(counted, COUNT_LIMIT), counted > COUNT_LIMIT
    if cursor.before is not None:
        query = query.where(id_column < cursor.before)
    rows = list(await db.execute(query.order_by(id_column.desc()).limit(cursor.limit + 1)))
    more = len(rows) > cursor.limit
    rows = rows[: cursor.limit]
    return rows, (rows[-1][0].id if more else None), total, limited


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
