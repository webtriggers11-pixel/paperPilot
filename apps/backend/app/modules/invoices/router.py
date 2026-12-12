import asyncio
import logging
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from kombu.exceptions import OperationalError as QueueError
from pydantic import AwareDatetime, BaseModel, ConfigDict
from sqlalchemy import ColumnElement, Date, cast, extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.http import Cursor, CursorPage, Database, Services, read_page
from app.core.infrastructure import Infrastructure
from app.core.storage import FileStorage
from app.modules.audit import log
from app.modules.auth.access import Admin, Member, Membership
from app.modules.invoices.intake import (
    HEAD_SIZE,
    MAX_FILE_SIZE,
    QUEUE_FAILED,
    clean_name,
    is_pdf,
    send_check,
)
from app.modules.invoices.models import FINISHED, Invoice, InvoiceStatus
from app.modules.invoices.stored import StoredResult, read_stored
from app.modules.organizations.models import Organization, Prompt, User

logger = logging.getLogger(__name__)

# How far back the daily figures of a summary go.
DAYS = 14


class InvoiceSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    file_name: str
    file_size: int
    page_count: int | None
    status: InvoiceStatus
    failure_reason: str | None
    created_at: datetime
    finished_at: datetime | None
    # `email` when a connected Gmail mailbox brought it in (FEAT-004).
    source: Literal["upload", "email"]


class InvoiceOut(InvoiceSummary):
    # From the email's From and Subject headers; plain text, null for uploads.
    email_sender: str | None
    email_subject: str | None
    checking_at: datetime | None
    extracting_at: datetime | None
    can_retry: bool
    # Always the current shape, whatever shape is stored (ADR-0025).
    result: StoredResult | None
    prompt_version: int | None = None
    model: str | None
    # What every read of this invoice cost so far, in US dollars, shown before a Read again.
    cost_usd: float | None


class OrganizationRef(BaseModel):
    id: UUID
    name: str


class Cost(BaseModel):
    """What the AI service billed for this invoice, in US dollars, at the prices of that day."""

    model_config = ConfigDict(from_attributes=True)

    input_tokens: int | None
    output_tokens: int | None
    cost_usd: float | None
    price_input_per_million: float | None
    price_output_per_million: float | None


class AdminInvoice(InvoiceSummary, Cost):
    organization: OrganizationRef


class AdminInvoiceOut(InvoiceOut, Cost):
    """One invoice of any organization, for support: the client's view plus who and what it cost."""

    organization: OrganizationRef
    uploaded_by: str


class Day(BaseModel):
    date: date
    done: int
    failed: int


class ClientSummary(BaseModel):
    total: int
    done: int
    failed: int
    in_progress: int
    average_seconds: float | None
    days: list[Day]


class AdminSummary(BaseModel):
    organizations: int
    users: int
    invoices: int
    done: int
    failed: int
    in_progress: int
    days: list[Day]


def _storage(request: Request) -> FileStorage:
    return request.app.state.storage


Storage = Annotated[FileStorage, Depends(_storage)]

client_router = APIRouter(prefix="/client", tags=["client invoices"])
admin_router = APIRouter(prefix="/admin", tags=["invoices"])


@client_router.post("/invoices", status_code=202)
async def upload_invoice(
    file: UploadFile,
    member: Member,
    request: Request,
    db: Database,
    storage: Storage,
    services: Services,
) -> InvoiceOut:
    if file.size is None or file.size > MAX_FILE_SIZE:
        raise HTTPException(413, "The file is larger than 10 MB.")
    if not is_pdf(await file.read(HEAD_SIZE)):
        raise HTTPException(415, "Only PDF files can be uploaded.")
    await file.seek(0)

    invoice = Invoice(
        organization_id=member.organization.id,
        uploaded_by=member.user.id,
        file_name=clean_name(file.filename),
        search_text=clean_name(file.filename),
        file_size=file.size,
    )
    db.add(invoice)
    await db.flush()
    committing = False
    try:
        await asyncio.to_thread(storage.save, invoice.id, file.file)
        _audit(db, request, member, invoice, "invoice.uploaded")
        committing = True
        await db.commit()
    except BaseException:
        # An error from the commit may come after PostgreSQL saved the row (BUG-009).
        if not committing or not await _was_saved(services, invoice.id):
            await asyncio.to_thread(storage.delete, invoice.id)
        raise
    await _start(db, request, member, invoice)
    return await _invoice_out(db, invoice)


async def _was_saved(services: Infrastructure, invoice_id: UUID) -> bool:
    """Whether the row exists, asked on a new connection. True when that cannot be told: a file
    without a row only takes room, a row without its file is lost data (BUG-009)."""
    try:
        async with services.sessions() as fresh:
            return await fresh.get(Invoice, invoice_id) is not None
    except Exception as error:
        logger.error("could not tell if invoice=%s was saved: %s", invoice_id, type(error).__name__)
        return True


class _Search(BaseModel):
    search: str = Query(
        "",
        max_length=200,
        description="Words that must all appear in the file name or in a value read "
        "from the invoice (supplier, invoice number, an item...).",
    )
    uploaded_after: AwareDatetime | None = Query(None, description="Uploaded at or after.")
    uploaded_before: AwareDatetime | None = Query(None, description="Uploaded before.")


Search = Annotated[_Search, Depends()]


def _matching(search: _Search, status: InvoiceStatus | None) -> list[ColumnElement[bool]]:
    matches: list[ColumnElement[bool]] = []
    if status:
        matches.append(Invoice.status == status)
    # Each word on its own, so "kaveri 0912" finds the supplier's invoice number 0912.
    for word in search.search.split()[:10]:
        matches.append(Invoice.search_text.icontains(word, autoescape=True))
    if search.uploaded_after:
        matches.append(Invoice.created_at >= search.uploaded_after)
    if search.uploaded_before:
        matches.append(Invoice.created_at < search.uploaded_before)
    return matches


@client_router.get("/invoices")
async def list_invoices(
    member: Member,
    db: Database,
    cursor: Cursor,
    search: Search,
    status: InvoiceStatus | None = None,
) -> CursorPage[InvoiceSummary]:
    query = select(Invoice).where(
        Invoice.organization_id == member.organization.id, *_matching(search, status)
    )
    rows, after, total, limited = await read_page(db, query, Invoice.id, cursor)
    return CursorPage(
        items=[InvoiceSummary.model_validate(invoice) for (invoice,) in rows],
        next=after,
        total=total,
        total_is_limited=limited,
    )


@client_router.get("/invoices/{invoice_id}")
async def get_invoice(invoice_id: UUID, member: Member, db: Database) -> InvoiceOut:
    return await _invoice_out(db, await _find(db, member, invoice_id))


@client_router.get("/invoices/{invoice_id}/file", response_class=FileResponse)
async def get_invoice_file(
    invoice_id: UUID, member: Member, db: Database, storage: Storage
) -> FileResponse:
    return await _file_response(storage, await _find(db, member, invoice_id))


@client_router.post("/invoices/{invoice_id}/retry", status_code=202)
async def retry_invoice(
    invoice_id: UUID, member: Member, request: Request, db: Database
) -> InvoiceOut:
    invoice = await _find(db, member, invoice_id, lock=True)
    if not invoice.can_retry:
        raise HTTPException(409, "Only a failed invoice can be retried.")
    invoice.restart()
    _audit(db, request, member, invoice, "invoice.retried")
    await db.commit()
    await _start(db, request, member, invoice)
    return await _invoice_out(db, invoice)


@client_router.get("/summary")
async def client_summary(member: Member, db: Database) -> ClientSummary:
    mine = Invoice.organization_id == member.organization.id
    average = await db.scalar(
        select(func.avg(extract("epoch", Invoice.finished_at - Invoice.queued_at))).where(
            mine, Invoice.status == "done"
        )
    )
    counts = await _counts(db, mine)
    return ClientSummary(
        total=counts.pop("invoices"),
        average_seconds=None if average is None else round(float(average), 1),
        days=await _days(db, mine),
        **counts,
    )


@admin_router.get("/invoices")
async def list_all_invoices(
    _: Admin,
    db: Database,
    cursor: Cursor,
    search: Search,
    organization_id: UUID | None = None,
    status: InvoiceStatus | None = None,
) -> CursorPage[AdminInvoice]:
    matches = _matching(search, status)
    if organization_id:
        matches.append(Invoice.organization_id == organization_id)
    query = (
        select(Invoice, Organization.name)
        .join(Organization, Organization.id == Invoice.organization_id)
        .where(*matches)
    )
    rows, after, total, limited = await read_page(db, query, Invoice.id, cursor)
    items = [
        AdminInvoice(
            **InvoiceSummary.model_validate(invoice).model_dump(),
            **Cost.model_validate(invoice).model_dump(),
            organization=OrganizationRef(id=invoice.organization_id, name=name),
        )
        for invoice, name in rows
    ]
    return CursorPage(items=items, next=after, total=total, total_is_limited=limited)


@admin_router.get("/invoices/{invoice_id}")
async def get_any_invoice(invoice_id: UUID, _: Admin, db: Database) -> AdminInvoiceOut:
    invoice = await _find_any(db, invoice_id)
    out = await _invoice_out(db, invoice)
    organization, uploader = (
        await db.execute(
            select(Organization.name, User.full_name)
            .join(User, User.id == invoice.uploaded_by)
            .where(Organization.id == invoice.organization_id)
        )
    ).one()
    return AdminInvoiceOut(
        **{**dict(out), **dict(Cost.model_validate(invoice))},
        organization=OrganizationRef(id=invoice.organization_id, name=organization),
        uploaded_by=uploader,
    )


@admin_router.get("/invoices/{invoice_id}/file", response_class=FileResponse)
async def get_any_invoice_file(
    invoice_id: UUID, _: Admin, db: Database, storage: Storage
) -> FileResponse:
    return await _file_response(storage, await _find_any(db, invoice_id))


@admin_router.get("/summary")
async def admin_summary(_: Admin, db: Database) -> AdminSummary:
    organizations = await db.scalar(select(func.count()).select_from(Organization))
    users = await db.scalar(select(func.count()).select_from(User).where(User.role == "member"))
    return AdminSummary(
        organizations=organizations or 0,
        users=users or 0,
        days=await _days(db),
        **await _counts(db),
    )


async def _counts(db: AsyncSession, *where: ColumnElement[bool]) -> dict[str, int]:
    rows = await db.execute(
        select(Invoice.status, func.count()).where(*where).group_by(Invoice.status)
    )
    by_status = {status: count for status, count in rows}
    total = sum(by_status.values())
    finished = {status: by_status.get(status, 0) for status in FINISHED}
    return {"invoices": total, **finished, "in_progress": total - sum(finished.values())}


async def _days(db: AsyncSession, *where: ColumnElement[bool]) -> list[Day]:
    """Finished invoices by the UTC day of their upload, oldest first, today last."""
    today = datetime.now(UTC).date()
    days = [today - timedelta(days=ago) for ago in reversed(range(DAYS))]
    uploaded_on = cast(func.timezone("UTC", Invoice.created_at), Date)
    rows = await db.execute(
        select(uploaded_on, Invoice.status, func.count())
        .where(*where, Invoice.status.in_(FINISHED))
        .where(Invoice.created_at >= datetime.combine(days[0], time(), UTC))
        .group_by(uploaded_on, Invoice.status)
    )
    counts = {(day, status): count for day, status, count in rows}
    return [
        Day(date=day, **{status: counts.get((day, status), 0) for status in FINISHED})
        for day in days
    ]


async def _find(
    db: AsyncSession, member: Membership, invoice_id: UUID, *, lock: bool = False
) -> Invoice:
    query = select(Invoice).where(
        Invoice.id == invoice_id, Invoice.organization_id == member.organization.id
    )
    invoice = await db.scalar(query.with_for_update() if lock else query)
    if invoice is None:
        raise HTTPException(404, "This invoice does not exist.")
    return invoice


async def _start(db: AsyncSession, request: Request, member: Membership, invoice: Invoice) -> None:
    """Queues a saved invoice. The worker must be able to find it, so commit first."""
    queue = request.app.state.queue
    try:
        # Celery has no async client; the thread keeps other requests moving.
        await asyncio.to_thread(
            send_check, queue, invoice.id, invoice.attempt, request.state.request_id
        )
    except QueueError as error:
        logger.error("could not queue invoice %s: %s", invoice.id, type(error).__name__)
        await db.refresh(invoice, with_for_update=True)
        if invoice.status != "queued":
            return  # RabbitMQ had received it; only its confirmation was lost.
        reason = QUEUE_FAILED
        invoice.fail(reason)
        _audit(db, request, member, invoice, "invoice.failed", reason=reason)
        await db.commit()
        raise HTTPException(503, reason) from error


async def _find_any(db: AsyncSession, invoice_id: UUID) -> Invoice:
    invoice = await db.get(Invoice, invoice_id)
    if invoice is None:
        raise HTTPException(404, "This invoice does not exist.")
    return invoice


def _pdf_to_show(storage: FileStorage, invoice_id: UUID) -> Path | None:
    """The OCR'd copy when there is one, so scans have a text layer (ADR-0026); else the upload."""
    for path in (storage.text_copy_path(invoice_id), storage.path(invoice_id)):
        if path.is_file():
            return path
    return None


async def _file_response(storage: FileStorage, invoice: Invoice) -> FileResponse:
    path = await asyncio.to_thread(_pdf_to_show, storage, invoice.id)
    if path is None:
        logger.error("the file of invoice %s is missing", invoice.id)
        raise HTTPException(404, "The file of this invoice is missing.")
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=invoice.file_name,
        content_disposition_type="inline",
        headers={"Cache-Control": "private, no-cache"},
    )


async def _invoice_out(db: AsyncSession, invoice: Invoice) -> InvoiceOut:
    await db.refresh(invoice)
    facts = {
        name: getattr(invoice, name)
        for name in InvoiceOut.model_fields
        if name not in {"result", "prompt_version"}
    }
    result = None if invoice.result is None else read_stored(invoice.result, invoice)
    out = InvoiceOut(**facts, result=result)
    if invoice.prompt_id:
        out.prompt_version = await db.scalar(
            select(Prompt.version).where(Prompt.id == invoice.prompt_id)
        )
    return out


def _audit(
    db: AsyncSession,
    request: Request,
    member: Membership,
    invoice: Invoice,
    action: str,
    **details: Any,
) -> None:
    log.record(
        db,
        request,
        action,
        actor_id=member.user.id,
        organization_id=invoice.organization_id,
        target_id=invoice.id,
        **details,
    )
