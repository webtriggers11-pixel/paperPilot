import asyncio
import logging
from collections.abc import Callable, Coroutine
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse
from fastapi.routing import APIRoute
from kombu.exceptions import OperationalError as QueueError
from pydantic import AwareDatetime, BaseModel, ConfigDict
from sqlalchemy import ColumnElement, Date, cast, extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.core.http import Cursor, CursorPage, Database, Services, read_page
from app.core.infrastructure import Infrastructure
from app.core.storage import FileStorage
from app.modules.audit import log
from app.modules.auth.access import Admin, Member, Membership
from app.modules.invoices.editing import (
    Actor,
    EditRejected,
    ResultEdit,
    apply_edit,
    history_rows,
)
from app.modules.invoices.intake import (
    HEAD_SIZE,
    MAX_FILE_SIZE,
    QUEUE_FAILED,
    clean_name,
    is_pdf,
    send_check,
)
from app.modules.invoices.models import FINISHED, Invoice, InvoiceEdit, InvoiceStatus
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


class EditActor(BaseModel):
    kind: Literal["user", "admin"]
    id: UUID
    name: str


class InvoiceEditOut(BaseModel):
    """One change in an invoice's history (ADR-0025). `path` is relative to `moderated`, or
    `prediction` for a Read again, whose `before` is the reading it replaced."""

    id: UUID
    at: datetime
    version: int
    actor: EditActor
    path: str
    before: Any
    after: Any


def _storage(request: Request) -> FileStorage:
    return request.app.state.storage


Storage = Annotated[FileStorage, Depends(_storage)]

client_router = APIRouter(prefix="/client", tags=["client invoices"])
admin_router = APIRouter(prefix="/admin", tags=["invoices"])

# The largest result edit: it bounds one `add_table` (ADR-0027).
MAX_EDIT_BODY = 2 * 1024 * 1024
_EDIT_TOO_LARGE = "The change is larger than 2 MB."


class _CappedRequest(Request):
    """A request whose body is refused past MAX_EDIT_BODY, by its stated length before a byte
    is read, else by counting while it is read."""

    async def body(self) -> bytes:
        if not hasattr(self, "_body"):
            stated = self.headers.get("content-length", "")
            if stated.isdigit() and int(stated) > MAX_EDIT_BODY:
                raise HTTPException(413, _EDIT_TOO_LARGE)
            chunks: list[bytes] = []
            size = 0
            async for chunk in self.stream():
                size += len(chunk)
                if size > MAX_EDIT_BODY:
                    raise HTTPException(413, _EDIT_TOO_LARGE)
                chunks.append(chunk)
            self._body = b"".join(chunks)
        return self._body


class _CappedRoute(APIRoute):
    # FastAPI reads and parses the body before any dependency runs, so the cap sits on the
    # request the route hands to FastAPI, not in a dependency.
    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def capped(request: Request) -> Response:
            return await handler(_CappedRequest(request.scope, request.receive))

        return capped


def _capped_patch[E: Callable[..., Any]](router: APIRouter, path: str) -> Callable[[E], E]:
    def register(endpoint: E) -> E:
        router.add_api_route(path, endpoint, methods=["PATCH"], route_class_override=_CappedRoute)
        return endpoint

    return register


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
        _audit(db, request, _user(member), invoice, "invoice.uploaded")
        committing = True
        await db.commit()
    except BaseException:
        # An error from the commit may come after PostgreSQL saved the row (BUG-009).
        if not committing or not await _was_saved(services, invoice.id):
            await asyncio.to_thread(storage.delete, invoice.id)
        raise
    await _start(db, request, _user(member), invoice)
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


# A list shows neither, and a result can be hundreds of kB (BUG-014). Reading one from a listed
# invoice raises instead of quietly asking the database once a row.
_LISTED = (defer(Invoice.result, raiseload=True), defer(Invoice.search_text, raiseload=True))


@client_router.get("/invoices")
async def list_invoices(
    member: Member,
    db: Database,
    cursor: Cursor,
    search: Search,
    status: InvoiceStatus | None = None,
) -> CursorPage[InvoiceSummary]:
    query = (
        select(Invoice)
        .where(Invoice.organization_id == member.organization.id, *_matching(search, status))
        .options(*_LISTED)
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
    _audit(db, request, _user(member), invoice, "invoice.retried")
    await db.commit()
    await _start(db, request, _user(member), invoice)
    return await _invoice_out(db, invoice)


@_capped_patch(client_router, "/invoices/{invoice_id}/result")
async def edit_result(
    invoice_id: UUID, body: ResultEdit, member: Member, request: Request, db: Database
) -> StoredResult:
    invoice = await _find(db, member, invoice_id, lock=True)
    return await _edit(db, request, _user(member), invoice, body)


@client_router.get("/invoices/{invoice_id}/edits")
async def list_edits(
    invoice_id: UUID, member: Member, db: Database, cursor: Cursor
) -> CursorPage[InvoiceEditOut]:
    return await _edits(db, await _find(db, member, invoice_id), cursor)


@client_router.post("/invoices/{invoice_id}/read-again", status_code=202)
async def read_again(
    invoice_id: UUID, member: Member, request: Request, db: Database
) -> InvoiceOut:
    invoice = await _find(db, member, invoice_id, lock=True)
    await _read_again(db, request, _user(member), invoice)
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
        .options(*_LISTED)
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
    return await _admin_invoice_out(db, await _find_any(db, invoice_id))


async def _admin_invoice_out(db: AsyncSession, invoice: Invoice) -> AdminInvoiceOut:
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


@_capped_patch(admin_router, "/invoices/{invoice_id}/result")
async def edit_any_result(
    invoice_id: UUID, body: ResultEdit, admin: Admin, request: Request, db: Database
) -> StoredResult:
    invoice = await _find_any(db, invoice_id, lock=True)
    return await _edit(db, request, _admin(admin), invoice, body)


@admin_router.get("/invoices/{invoice_id}/edits")
async def list_any_edits(
    invoice_id: UUID, _: Admin, db: Database, cursor: Cursor
) -> CursorPage[InvoiceEditOut]:
    return await _edits(db, await _find_any(db, invoice_id), cursor)


@admin_router.post("/invoices/{invoice_id}/read-again", status_code=202)
async def read_any_again(
    invoice_id: UUID, admin: Admin, request: Request, db: Database
) -> AdminInvoiceOut:
    invoice = await _find_any(db, invoice_id, lock=True)
    await _read_again(db, request, _admin(admin), invoice)
    return await _admin_invoice_out(db, invoice)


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


async def _start(db: AsyncSession, request: Request, actor: Actor, invoice: Invoice) -> None:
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
        _audit(db, request, actor, invoice, "invoice.failed", reason=reason)
        await db.commit()
        raise HTTPException(503, reason) from error


async def _find_any(db: AsyncSession, invoice_id: UUID, *, lock: bool = False) -> Invoice:
    invoice = await db.get(Invoice, invoice_id, with_for_update=lock)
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


def _user(member: Membership) -> Actor:
    return Actor("user", member.user.id, member.user.full_name)


def _admin(user: User) -> Actor:
    return Actor("admin", user.id, user.full_name)


async def _edit(
    db: AsyncSession, request: Request, actor: Actor, invoice: Invoice, body: ResultEdit
) -> StoredResult:
    """Applies a PATCH to a locked invoice: the version is checked under the lock, so of two
    edits sent at one version exactly one is saved (AC7). History and audit go in the same
    transaction as the edit (AC11)."""
    # A failed invoice with a result is one whose Read again failed: people keep working on the
    # earlier reading, and Try again merges their edits like any new read (BUG-013).
    if invoice.status not in FINISHED:
        raise HTTPException(409, "This invoice is being read again.")
    if invoice.result is None:
        raise HTTPException(409, "This invoice has no result to edit.")
    if body.version != read_stored(invoice.result, invoice).version:
        raise HTTPException(409, "Changed by someone else. The latest version is shown.")
    try:
        changes = apply_edit(invoice, body.ops, actor)
    except EditRejected as error:
        # Fixed text that names the change's position, never what was sent (AC8).
        raise HTTPException(422, str(error)) from None
    stored = StoredResult.model_validate(invoice.result)
    db.add_all(history_rows(invoice.id, invoice.organization_id, stored.version, changes, actor))
    # The count only: the values are invoice contents.
    _audit(
        db, request, actor, invoice, "invoice.edited", version=stored.version, changes=len(changes)
    )
    await db.commit()
    return stored


async def _edits(db: AsyncSession, invoice: Invoice, cursor: Cursor) -> CursorPage[InvoiceEditOut]:
    """The invoice's history, newest first, with each editor's name."""
    query = (
        select(InvoiceEdit, User.full_name)
        .join(User, User.id == InvoiceEdit.actor_id)
        .where(InvoiceEdit.invoice_id == invoice.id)
    )
    rows, after, total, limited = await read_page(db, query, InvoiceEdit.id, cursor)
    items = [
        InvoiceEditOut(
            id=edit.id,
            at=edit.created_at,
            version=edit.version,
            actor=EditActor(kind=edit.actor_kind, id=edit.actor_id, name=name),
            path=edit.path,
            before=edit.before,
            after=edit.after,
        )
        for edit, name in rows
    ]
    return CursorPage[InvoiceEditOut](
        items=items, next=after, total=total, total_is_limited=limited
    )


async def _read_again(db: AsyncSession, request: Request, actor: Actor, invoice: Invoice) -> None:
    """Queues a done invoice for a new read (AC20). The result stays on the row and the worker
    merges people's edits into the new read; the reading it replaces goes into the history."""
    if invoice.status != "done" or invoice.result is None:
        raise HTTPException(409, "Only a finished invoice can be read again.")
    stored = read_stored(invoice.result, invoice)
    db.add(
        InvoiceEdit(
            invoice_id=invoice.id,
            organization_id=invoice.organization_id,
            actor_kind=actor.kind,
            actor_id=actor.id,
            version=stored.version,
            path="prediction",
            before=stored.prediction.model_dump(mode="json"),
            after=None,
        )
    )
    _audit(db, request, actor, invoice, "invoice.read_again")
    invoice.restart()
    await db.commit()
    await _start(db, request, actor, invoice)


def _audit(
    db: AsyncSession,
    request: Request,
    actor: Actor,
    invoice: Invoice,
    action: str,
    **details: Any,
) -> None:
    log.record(
        db,
        request,
        action,
        actor_id=actor.id,
        organization_id=invoice.organization_id,
        target_id=invoice.id,
        **details,
    )
