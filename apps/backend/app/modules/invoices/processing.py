"""The two steps of an invoice. Runs in the workers, so it is plain synchronous code.

Every step may be delivered more than once: it does nothing unless the invoice still waits
for exactly this step and attempt.
"""

import logging
import tempfile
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
from app.modules.invoices.ocr import Ocr
from app.modules.invoices.pages import locate, page_texts, scanned
from app.modules.invoices.result import Extraction
from app.modules.invoices.stored import (
    Located,
    fresh_result,
    merge_reread,
    metadata_for,
    read_stored,
    search_text,
)
from app.modules.organizations.models import Prompt

logger = logging.getLogger(__name__)

MAX_PAGES = 30
WORKING = ("checking", "extracting")


@dataclass(frozen=True)
class Job:
    invoice_id: UUID
    attempt: int
    request_id: str


class Processor:
    def __init__(
        self,
        sessions: sessionmaker[Session],
        storage: FileStorage,
        extractor: GeminiExtractor,
        ocr: Ocr | None = None,
    ) -> None:
        """Without `ocr`, scanned pages get no text layer and their values no page."""
        self._sessions = sessions
        self._storage = storage
        self._extractor = extractor
        self._ocr = ocr

    def check(self, job: Job) -> bool:
        """Opens the PDF. True when the invoice is ready for extraction."""
        with self._waiting(job, "queued", "checking") as invoice:
            if invoice is None:
                return False
            invoice.status = "checking"
            invoice.checking_at = invoice.checking_at or datetime.now(UTC)

        page_count = count_pages(self._storage.path(job.invoice_id))
        # Slow, so outside any transaction; a retry or a Read again reuses the copy.
        self._add_text_layer(job)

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
        extraction = reading.extraction.with_required(header, line)
        located = self._find_pages(job, extraction)

        with self._waiting(job, "extracting") as invoice:
            if invoice is not None:
                invoice.status = "done"
                invoice.finished_at = datetime.now(UTC)
                for spent in reading.spent:
                    invoice.record(spent)
                # After the two above: the metadata names the read's time and model.
                fresh = fresh_result(extraction, located, metadata_for(invoice))
                previous = invoice.result  # kept by a Read again (ADR-0025)
                invoice.result = (
                    merge_reread(read_stored(previous, invoice), fresh) if previous else fresh
                )
                invoice.search_text = search_text(invoice.file_name, invoice.result)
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

    def _add_text_layer(self, job: Job) -> None:
        """Gives scanned pages a text layer, in a copy beside the upload (ADR-0026).

        Never fails the invoice: without the copy, values on those pages only get no page.
        """
        if self._ocr is None or self._storage.text_copy_path(job.invoice_id).exists():
            return
        source = self._storage.path(job.invoice_id)
        try:
            pages = scanned(page_texts(source))
        except Exception as error:  # pypdf raises many types for damaged files
            logger.warning("no text check, invoice=%s: %s", job.invoice_id, type(error).__name__)
            return
        if not pages:
            return
        with tempfile.TemporaryDirectory(prefix="text-copy-") as folder:
            made = Path(folder) / "copy.pdf"
            if self._ocr.make_text_copy(source, made, pages, invoice=job.invoice_id):
                self._storage.save_text_copy(job.invoice_id, made)

    def _find_pages(self, job: Job, extraction: Extraction) -> Located | None:
        """The page of each value, from the text copy when there is one. None when the text
        cannot be read: every page is then unknown, and the invoice is still read."""
        copy = self._storage.text_copy_path(job.invoice_id)
        source = copy if copy.exists() else self._storage.path(job.invoice_id)
        try:
            return locate(extraction, page_texts(source))
        except Exception as error:  # pypdf raises many types for damaged files
            logger.warning("no pages found, invoice=%s: %s", job.invoice_id, type(error).__name__)
            return None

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
