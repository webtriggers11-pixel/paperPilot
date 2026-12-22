from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, LargeBinary, Numeric, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Record
from app.modules.invoices.errors import Spent

type InvoiceStatus = Literal["queued", "checking", "extracting", "done", "failed"]

FINISHED = ("done", "failed")
# After this long without progress the job is lost, e.g. the API stopped before sending it.
LOST_IN_QUEUE = timedelta(minutes=2)
# Longer than all retries of one step together.
LOST_IN_WORK = timedelta(minutes=20)
# Given to an invoice whose job RabbitMQ gave up on (BUG-008, ADR-0023).
STOPPED = "Reading stopped before it finished. Try again."


def _plus[N: (int, Decimal)](kept: N | None, added: N | None) -> N | None:
    """A sum where nothing known stays unknown."""
    if added is None:
        return kept
    return added if kept is None else kept + added


class Invoice(Record):
    __tablename__ = "invoices"

    organization_id: Mapped[UUID] = mapped_column(ForeignKey("organizations.id"))
    uploaded_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    file_name: Mapped[str]
    file_size: Mapped[int]
    page_count: Mapped[int | None]
    status: Mapped[str] = mapped_column(server_default="queued")
    # Grows with every retry. A job carries the number it was made for, so an old job that
    # arrives late cannot touch a newer run.
    attempt: Mapped[int] = mapped_column(server_default="1")
    failure_reason: Mapped[str | None]
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    prompt_id: Mapped[UUID | None] = mapped_column(ForeignKey("prompts.id"))
    model: Mapped[str | None]
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    queued_at: Mapped[datetime] = mapped_column(server_default=func.now())
    checking_at: Mapped[datetime | None]
    extracting_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]
    # US dollars, from the prices in force when the AI service answered; those prices are kept too.
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(14, 8))
    price_input_per_million: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    price_output_per_million: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    # The file name and every value read, so a search finds an invoice by what it says.
    search_text: Mapped[str] = mapped_column(server_default="")
    # Set only for an invoice imported from a Gmail connector (FEAT-004); `source` derives from it.
    mailbox_id: Mapped[UUID | None] = mapped_column(ForeignKey("mailboxes.id"))
    # The message's From and Subject, plain text of at most 300 characters. Never logged.
    email_sender: Mapped[str | None]
    email_subject: Mapped[str | None]
    # SHA-256 of an imported file: the same bytes are imported once per organization (AC10).
    content_sha256: Mapped[bytes | None] = mapped_column(LargeBinary)

    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'checking', 'extracting', 'done', 'failed')", name="status"
        ),
        # Done means read; a Read again keeps the result it replaces until it finishes (ADR-0025).
        CheckConstraint("status <> 'done' OR result IS NOT NULL", name="done_has_result"),
        CheckConstraint(
            "(status = 'failed') = (failure_reason IS NOT NULL)", name="failed_has_reason"
        ),
        Index("ix_invoices_organization_id_id", "organization_id", "id"),
        # Newest first within a status, for one organization or for all of them.
        Index("ix_invoices_status_id", "status", "id"),
        Index("ix_invoices_organization_id_status_id", "organization_id", "status", "id"),
        # Trigrams let "contains" searches use an index.
        Index(
            "ix_invoices_search_text",
            "search_text",
            postgresql_using="gin",
            postgresql_ops={"search_text": "gin_trgm_ops"},
        ),
        CheckConstraint(
            "(mailbox_id IS NULL) = (content_sha256 IS NULL)", name="imported_has_sha256"
        ),
        Index(
            "uq_invoices_organization_id_content_sha256",
            "organization_id",
            "content_sha256",
            unique=True,
            postgresql_where=text("mailbox_id IS NOT NULL"),
        ),
        # Today's imports of an organization, for the daily limit.
        Index(
            "ix_invoices_organization_id_created_at_imported",
            "organization_id",
            "created_at",
            postgresql_where=text("mailbox_id IS NOT NULL"),
        ),
    )

    @property
    def source(self) -> Literal["upload", "email"]:
        return "email" if self.mailbox_id else "upload"

    @property
    def can_retry(self) -> bool:
        if self.status in FINISHED:
            return self.status == "failed"
        if self.status == "queued":
            return datetime.now(UTC) - self.queued_at > LOST_IN_QUEUE
        last_step = self.extracting_at or self.checking_at or self.queued_at
        return datetime.now(UTC) - last_step > LOST_IN_WORK

    def restart(self) -> None:
        self.attempt += 1
        self.status = "queued"
        self.queued_at = datetime.now(UTC)
        # The result stays: a Read again merges the edits into the next one (ADR-0025). An
        # invoice that never finished has none.
        self.failure_reason = self.prompt_id = None
        if self.result is None:
            # Kept with a result: edits name pages, also when the new read fails (BUG-013).
            self.page_count = None
        # What earlier reads cost stays: it was billed (BUG-006, ADR-0019).
        self.checking_at = self.extracting_at = self.finished_at = None

    def record(self, spent: Spent, *, latest: bool = True) -> None:
        """Adds what the AI service's answer cost, useful or not, to what earlier reads cost.

        The model and prices are those of the latest read. A read whose answer was not used
        (`latest=False`) adds its cost but names the model only when none is named yet.
        """
        if latest or self.model is None:
            self.model = spent.model
            self.price_input_per_million = spent.price_input_per_million
            self.price_output_per_million = spent.price_output_per_million
        self.input_tokens = _plus(self.input_tokens, spent.input_tokens)
        self.output_tokens = _plus(self.output_tokens, spent.output_tokens)
        self.cost_usd = _plus(self.cost_usd, spent.cost_usd)

    def fail(self, reason: str) -> None:
        self.status = "failed"
        self.failure_reason = reason
        self.finished_at = datetime.now(UTC)


class InvoiceEdit(Record):
    """One change to an invoice's result, by a person or by a Read again (ADR-0025).

    Rows are only ever added. `path` is relative to `moderated`, or `prediction` for a Read
    again; `before` and `after` are the JSON values at that path, null when there was none.
    """

    __tablename__ = "invoice_edits"

    invoice_id: Mapped[UUID] = mapped_column(ForeignKey("invoices.id"))
    organization_id: Mapped[UUID] = mapped_column(ForeignKey("organizations.id"))
    actor_kind: Mapped[str]
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    version: Mapped[int]
    path: Mapped[str]
    before: Mapped[Any] = mapped_column(JSONB(none_as_null=True), nullable=True)
    after: Mapped[Any] = mapped_column(JSONB(none_as_null=True), nullable=True)

    __table_args__ = (
        CheckConstraint("actor_kind IN ('user', 'admin')", name="actor_kind"),
        Index("ix_invoice_edits_invoice_id_id", "invoice_id", "id"),
    )
