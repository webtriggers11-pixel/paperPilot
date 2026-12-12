"""The two steps of an invoice. Runs in the workers, so it is plain synchronous code.

Every step may be delivered more than once: it does nothing unless the invoice still waits
for exactly this step and attempt.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.storage import FileStorage
from app.modules.audit import log
from app.modules.invoices.errors import PermanentError, Spent
from app.modules.invoices.extraction import GeminiExtractor
from app.modules.invoices.models import Invoice
from app.modules.organizations.models import Prompt

MAX_PAGES = 30
WORKING = ("checking", "extracting")


@dataclass(frozen=True)
class Job:
    invoice_id: UUID
    attempt: int
    request_id: str


class Processor:
    def __init__(
        self, sessions: sessionmaker[Session], storage: FileStorage, extractor: GeminiExtractor
    ) -> None:
        self._sessions = sessions
        self._storage = storage
        self._extractor = extractor

    def check(self, job: Job) -> bool:
        """Opens the PDF. True when the invoice is ready for extraction."""
        with self._waiting(job, "queued", "checking") as invoice:
            if invoice is None:
                return False
            invoice.status = "checking"
            invoice.checking_at = invoice.checking_at or datetime.now(UTC)

        page_count = count_pages(self._storage.path(job.invoice_id))

        with self._waiting(job, "checking") as invoice:
            if invoice is None:
                return False
            invoice.page_count = page_count
        return True

    def extract(self, job: Job) -> None:
        with self._waiting(job, "checking", "extracting") as invoice:
            if invoice is None:
                return
            invoice.status = "extracting"
            invoice.extracting_at = invoice.extracting_at or datetime.now(UTC)
            prompt = self._newest_prompt(invoice)
            invoice.prompt_id = prompt.id
            body, header, line = prompt.body, prompt.header_fields, prompt.line_fields

        # No transaction is open during the slow call.
        pdf = self._storage.path(job.invoice_id).read_bytes()
        reading = self._extractor.read(pdf, body, header, line)

        with self._waiting(job, "extracting") as invoice:
            if invoice is not None:
                invoice.status = "done"
                invoice.finished_at = datetime.now(UTC)
                invoice.result = reading.extraction.with_required(header, line).model_dump()
                invoice.search_text = f"{invoice.file_name}\n{reading.extraction.words()}"
                for spent in reading.spent:
                    invoice.record(spent)
                self._audit(invoice, job, "invoice.done")
                return
        # Another delivery of this job got there first, but this read was billed too.
        self.keep(job, reading.spent)

    def fail(self, job: Job, reason: str, spent: tuple[Spent, ...] = ()) -> None:
        with self._waiting(job, "queued", "checking", "extracting") as invoice:
            if invoice is not None:
                invoice.fail(reason)
                for each in spent:  # the AI service answered and billed it, uselessly
                    invoice.record(each)
                self._audit(invoice, job, "invoice.failed", reason=reason)
                return
        self.keep(job, spent)

    def keep(self, job: Job, spent: tuple[Spent, ...], *, latest: bool = False) -> None:
        """Adds what billed answers cost, whatever became of the job: the AI service charged it.

        `latest` when these may be the newest reads of the invoice (a temporary failure). They
        name its model only while the invoice still waits for this job: a duplicate delivery
        or an older attempt must not relabel another read's result.
        """
        if not spent:
            return
        with self._sessions.begin() as db:
            invoice = db.get(Invoice, job.invoice_id, with_for_update=True)
            if invoice is not None:
                current = invoice.attempt == job.attempt and invoice.status in WORKING
                for each in spent:
                    invoice.record(each, latest=latest and current)

    @contextmanager
    def _waiting(self, job: Job, *statuses: str) -> Iterator[Invoice | None]:
        """The locked invoice, or None when this job is outdated. Commits at the end."""
        with self._sessions.begin() as db:
            yield db.scalar(
                select(Invoice)
                .where(
                    Invoice.id == job.invoice_id,
                    Invoice.attempt == job.attempt,
                    Invoice.status.in_(statuses),
                )
                .with_for_update()
            )

    def _newest_prompt(self, invoice: Invoice) -> Prompt:
        db = Session.object_session(invoice)
        return db.scalars(
            select(Prompt)
            .where(Prompt.organization_id == invoice.organization_id)
            .order_by(Prompt.version.desc())
            .limit(1)
        ).one()

    def _audit(self, invoice: Invoice, job: Job, action: str, **details: str) -> None:
        log.record(
            Session.object_session(invoice),
            job.request_id,
            action,
            actor_id=None,
            organization_id=invoice.organization_id,
            target_id=invoice.id,
            **details,
        )


def count_pages(path: Path) -> int:
    try:
        reader = PdfReader(path)
        # Some PDFs are only protected against editing; those open with an empty password.
        locked = reader.is_encrypted and not reader.decrypt("")
        pages = 0 if locked else len(reader.pages)
    except FileNotFoundError:
        raise
    except Exception as error:  # pypdf raises many types for damaged files
        raise PermanentError("This PDF is damaged and cannot be opened.") from error
    if locked:
        raise PermanentError("This PDF is protected with a password.")
    if pages == 0:
        raise PermanentError("This PDF has no pages.")
    if pages > MAX_PAGES:
        raise PermanentError(f"This PDF has {pages} pages. The limit is {MAX_PAGES}.")
    return pages
