"""What reading invoices costs: tokens and US dollars, for the admin's Usage page."""

from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel
from sqlalchemy import ColumnElement, Date, cast, desc, func, select

from app.core.http import Database
from app.modules.auth.access import Admin
from app.modules.invoices.models import Invoice
from app.modules.organizations.models import Organization

# The most organizations listed; the rest are added up in one line.
TOP = 50


class Prices(BaseModel):
    """The prices new reads are worked out at. Each invoice keeps the prices it was read at."""

    model: str
    # US dollars per million tokens.
    input_per_million: float
    output_per_million: float


def _prices(request: Request) -> Prices:
    return request.app.state.prices


class Figures(BaseModel):
    """Reads that the AI service answered (and billed), useful or not."""

    reads: int
    pages: int
    input_tokens: int
    output_tokens: int
    cost_usd: float
    cost_per_read: float | None
    cost_per_page: float | None
    input_tokens_per_read: float | None
    output_tokens_per_read: float | None


class OrganizationUsage(Figures):
    id: UUID
    name: str


class DayUsage(BaseModel):
    date: date
    reads: int
    cost_usd: float


class ModelUsage(BaseModel):
    model: str
    reads: int
    cost_usd: float


class Usage(BaseModel):
    since: date
    prices: Prices
    totals: Figures
    # Failed reads were billed too.
    failed_reads: int
    failed_cost_usd: float
    models: list[ModelUsage]
    organizations: list[OrganizationUsage]
    other_organizations: Figures | None
    days: list[DayUsage]


router = APIRouter(prefix="/admin/usage", tags=["usage"])


@router.get("")
async def usage(
    _: Admin,
    db: Database,
    prices: Annotated[Prices, Depends(_prices)],
    days: int = Query(30, ge=1, le=366, description="How many days back, today included."),
) -> Usage:
    since = datetime.now(UTC).date() - timedelta(days=days - 1)
    read = [
        Invoice.created_at >= datetime.combine(since, time(), UTC),
        Invoice.cost_usd.is_not(None),
    ]
    totals = (await db.execute(select(*_sums()).where(*read))).one()
    failed = (
        await db.execute(
            select(func.count(), func.coalesce(func.sum(Invoice.cost_usd), 0)).where(
                *read, Invoice.status == "failed"
            )
        )
    ).one()

    models = await db.execute(
        select(Invoice.model, func.count(), func.sum(Invoice.cost_usd))
        .where(*read)
        .group_by(Invoice.model)
        .order_by(desc(func.sum(Invoice.cost_usd)))
    )
    by_organization = list(
        await db.execute(
            select(Organization.id, Organization.name, *_sums())
            .join(Organization, Organization.id == Invoice.organization_id)
            .where(*read)
            .group_by(Organization.id, Organization.name)
            .order_by(desc(func.sum(Invoice.cost_usd)), Organization.name)
        )
    )
    on = cast(func.timezone("UTC", Invoice.created_at), Date)
    per_day = {
        day: (count, cost)
        for day, count, cost in await db.execute(
            select(on, func.count(), func.sum(Invoice.cost_usd)).where(*read).group_by(on)
        )
    }
    rest = by_organization[TOP:]
    return Usage(
        since=since,
        prices=prices,
        totals=_figures(*totals),
        failed_reads=failed[0],
        failed_cost_usd=float(failed[1]),
        models=[
            ModelUsage(model=model or "unknown", reads=count, cost_usd=float(cost or 0))
            for model, count, cost in models
        ],
        organizations=[
            OrganizationUsage(id=id, name=name, **_figures(*sums).model_dump())
            for id, name, *sums in by_organization[:TOP]
        ],
        other_organizations=_figures(*[sum(row[i] or 0 for row in rest) for i in range(2, 7)])
        if rest
        else None,
        days=[
            DayUsage(
                date=day,
                reads=per_day.get(day, (0, 0))[0],
                cost_usd=float(per_day.get(day, (0, 0))[1] or 0),
            )
            for day in (since + timedelta(days=n) for n in range(days))
        ],
    )


def _sums() -> list[ColumnElement]:
    return [
        func.count(),
        func.coalesce(func.sum(Invoice.page_count), 0),
        func.coalesce(func.sum(Invoice.input_tokens), 0),
        func.coalesce(func.sum(Invoice.output_tokens), 0),
        func.coalesce(func.sum(Invoice.cost_usd), 0),
    ]


def _figures(
    reads: int, pages: int, input_tokens: int, output_tokens: int, cost: Decimal
) -> Figures:
    cost_usd = float(cost)
    return Figures(
        reads=reads,
        pages=pages,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cost_usd=cost_usd,
        cost_per_read=cost_usd / reads if reads else None,
        cost_per_page=cost_usd / pages if pages else None,
        input_tokens_per_read=input_tokens / reads if reads else None,
        output_tokens_per_read=output_tokens / reads if reads else None,
    )
