"""One check of one Gmail connector: new PDF attachments become invoices (AC9-AC12, ADR-0021).

Runs in the `worker-mail` worker, so it is plain synchronous code. A check may be delivered more
than once and may run beside another: the `checking_until` lease lets one run, and the
seen-message ledger, written in the same transaction as the invoices, stops a message from being
imported twice.

Logs carry connector and invoice IDs only: never a token, an address, a sender or a subject.
"""

import hashlib
import logging
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from io import BytesIO
from typing import Any
from uuid import UUID

from kombu.exceptions import OperationalError as QueueError
from sqlalchemy import create_engine, func, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.core.storage import FileStorage
from app.modules.audit import log
from app.modules.invoices.intake import (
    MAX_FILE_SIZE,
    QUEUE_FAILED,
    TaskSender,
    clean_name,
    is_pdf,
    send_check,
)
from app.modules.invoices.models import Invoice
from app.modules.mailboxes.gmail import (
    Google,
    GoogleError,
    GoogleRefused,
    GoogleUnavailable,
    UnreadableAttachment,
)
from app.modules.mailboxes.gmail import decode_data as decode_gmail_data
from app.modules.mailboxes.models import ACTIVE, RUNNING, Mailbox, SeenMessage
from app.modules.mailboxes.secrets import TokenBox, TokenUnreadable
from app.modules.organizations.models import Organization

logger = logging.getLogger(__name__)

LEASE = timedelta(minutes=10)
# After this long a check takes no new messages; the rest wait for the next one. The task's soft
# time limit (540 s) and the lease (600 s) are both longer.
TAKE_MESSAGES_FOR = timedelta(seconds=480)
MESSAGES_PER_CHECK = 50
LONGEST_WAIT = timedelta(hours=1)
MOST_DOUBLINGS = 16
# PDFs taken from one message; the rest are counted as skipped and never downloaded.
PDFS_PER_MESSAGE = 20
NAME_LIMIT = 255
HEADER_LIMIT = 300

# Fixed texts for `last_error`: never Google's own.
UNAVAILABLE = "Gmail did not answer. PaperPilot tries again later."
DAILY_LIMIT = "Daily import limit reached."
TOO_MANY = (
    "More emails match than one check can list, so the oldest may not be imported. "
    "Narrow the filter or choose a later start date."
)
UNEXPECTED = "The check failed. PaperPilot tries again later."
# Why a check stopped early without an error: paused, disconnected or suspended meanwhile.
NOT_ACTIVE = "not_active"

type Clock = Callable[[], datetime]


def refused(status: int | None) -> str:
    return f"Gmail refused a request (HTTP {status})."


@dataclass
class Checked:
    """What one check did. `stopped` says why it ended early, if it did."""

    imported: int = 0
    skipped: int = 0
    stopped: str | None = None
    # Gmail's listing ended before the oldest matches (BUG-010).
    cut_short: bool = False
    invoice_ids: list[UUID] = field(default_factory=list)


@dataclass(frozen=True)
class _Lease:
    mailbox_id: UUID
    organization_id: UUID
    connected_by: UUID
    token_ciphertext: bytes | None
    key_version: str | None
    since: datetime
    filter: str | None
    failed_checks: int
    until: datetime


@dataclass(frozen=True)
class _Pdf:
    name: str
    data: bytes


@dataclass(frozen=True)
class _Message:
    id: str
    received_at: datetime | None
    sender: str | None
    subject: str | None
    pdfs: list[_Pdf]
    # Candidates that were not usable: too large, or not a PDF inside.
    skipped: int


class _Stop(Exception):
    """Ends a check early without counting as a failure."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class Importer:
    def __init__(
        self,
        sessions: sessionmaker[Session],
        storage: FileStorage,
        google: Google | None,
        box: TokenBox | None,
        settings: Settings,
        clock: Clock = lambda: datetime.now(UTC),
    ) -> None:
        self._sessions = sessions
        self._storage = storage
        self._google = google
        self._box = box
        self._window = timedelta(days=settings.mailbox_since_days)
        self._interval = timedelta(seconds=settings.mailbox_check_seconds)
        self._daily_limit = settings.mailbox_daily_limit
        self._clock = clock

    def check(self, mailbox_id: UUID, request_id: str, queue: TaskSender) -> Checked | None:
        """Imports the oldest unseen messages of one connector. None when it was skipped:
        another check holds its lease, it is not active, or email import is not configured."""
        google, box = self._google, self._box
        if google is None or box is None:
            logger.warning("email import is not configured, mailbox=%s skipped", mailbox_id)
            return None
        started = self._clock()
        lease = self._lease(mailbox_id, started)
        if lease is None:
            logger.info("mailbox=%s skipped: not active or already being checked", mailbox_id)
            return None
        checked = Checked()
        try:
            self._run(google, box, lease, request_id, queue, started, checked)
        except _Stop as stop:
            checked.stopped = stop.reason
            # Paused or disconnected meanwhile is no error; the daily limit is shown.
            error = DAILY_LIMIT if stop.reason == DAILY_LIMIT else None
            self._finish(lease, request_id, checked, error=error)
        except (TokenUnreadable, GoogleRefused) as error:
            logger.warning("mailbox=%s needs reconnect: %s", mailbox_id, type(error).__name__)
            checked.stopped = "needs_reconnect"
            self._needs_reconnect(lease, request_id, checked)
        except GoogleError as error:
            logger.warning(
                "mailbox=%s check failed: %s %s", mailbox_id, type(error).__name__, error.status
            )
            text = UNAVAILABLE if isinstance(error, GoogleUnavailable) else refused(error.status)
            checked.stopped = "failed"
            self._finish(lease, request_id, checked, error=text, failed=True)
        except BaseException as error:
            # The type only: a database error's text can hold the values of its statement.
            logger.error("mailbox=%s check failed: %s", mailbox_id, type(error).__name__)
            try:
                self._finish(lease, request_id, checked, error=UNEXPECTED, failed=True)
            except Exception as also:
                # The lease then simply expires.
                logger.error("mailbox=%s lease kept: %s", mailbox_id, type(also).__name__)
            raise
        else:
            self._finish(lease, request_id, checked, error=TOO_MANY if checked.cut_short else None)
        logger.info(
            "mailbox=%s checked: imported=%s skipped=%s",
            mailbox_id,
            checked.imported,
            checked.skipped,
        )
        return checked

    # The steps

    def _run(
        self,
        google: Google,
        box: TokenBox,
        lease: _Lease,
        request_id: str,
        queue: TaskSender,
        started: datetime,
        checked: Checked,
    ) -> None:
        access = google.refresh(self._token(box, lease))
        after = self._after(lease)
        unseen, checked.cut_short = self._unseen(google, lease, access, after)
        for message_id in unseen:
            if self._clock() - started > TAKE_MESSAGES_FOR:
                break
            try:
                message = self._read(google, access, message_id, after)
            except GoogleError as error:
                if not _gone(error):
                    # Unavailable, the sign-in refused, a quota or a policy: about the account,
                    # not this message. The check stops and the message stays unseen.
                    raise
                # Deleted since it was listed: skipped and seen, so it no longer holds back
                # newer mail (BUG-010).
                logger.warning(
                    "mailbox=%s message skipped: HTTP %s", lease.mailbox_id, error.status
                )
                message = _Message(message_id, None, None, None, [], skipped=1)
            new = self._save(lease, message, checked)
            for invoice_id in new:
                self._queue(queue, invoice_id, request_id, lease.organization_id)

    def _token(self, box: TokenBox, lease: _Lease) -> str:
        """The refresh token. One sealed with the previous key is sealed again with the current."""
        token, needs_reseal = box.open(lease.token_ciphertext, lease.key_version, lease.mailbox_id)
        if needs_reseal:
            ciphertext, version = box.seal(token, lease.mailbox_id)
            with self._sessions.begin() as db:
                db.execute(
                    update(Mailbox)
                    .where(
                        Mailbox.id == lease.mailbox_id,
                        Mailbox.key_version == lease.key_version,
                        Mailbox.status.in_(RUNNING),
                    )
                    .values(token_ciphertext=ciphertext, key_version=version)
                )
            logger.info("mailbox=%s token sealed with the current key", lease.mailbox_id)
        return token

    def _after(self, lease: _Lease) -> datetime:
        """The oldest mail a check lists: the start date, but at most the window before the
        newest mail already seen. A connector stopped for longer than the window still gets
        what it missed (the newest seen is from before it stopped), and a long-lived one does
        not list everything since its start date on every check (BUG-010)."""
        with self._sessions() as db:
            newest = db.scalar(
                select(func.max(SeenMessage.received_at)).where(
                    SeenMessage.mailbox_id == lease.mailbox_id
                )
            )
        if newest is None:
            return lease.since
        # A migrated or imported message can carry any date; one from the future must not move
        # the cutoff past every new mail (BUG-010 review). Mail that only starts matching later
        # (a label added, moved out of spam) and is older than this cutoff is not listed.
        return max(lease.since, min(newest, self._clock()) - self._window)

    def _unseen(
        self, google: Google, lease: _Lease, access: str, after: datetime
    ) -> tuple[list[str], bool]:
        """The oldest unseen messages that match, at most MESSAGES_PER_CHECK, and whether the
        listing was cut short before the oldest match."""
        query = f"has:attachment filename:pdf after:{int(after.timestamp())}"
        if lease.filter:
            query += f" ({lease.filter})"
        # Gmail lists newest first.
        listing = google.list_messages(access, query)
        listed = list(reversed(listing))
        with self._sessions() as db:
            seen = set(
                db.scalars(
                    select(SeenMessage.gmail_message_id).where(
                        SeenMessage.mailbox_id == lease.mailbox_id,
                        SeenMessage.gmail_message_id.in_(listed),
                    )
                )
            )
        unseen: list[str] = []
        for message_id in listed:
            if message_id not in seen and message_id not in unseen:
                unseen.append(message_id)
                if len(unseen) == MESSAGES_PER_CHECK:
                    break
        return unseen, not listing.complete

    def _read(self, google: Google, access: str, message_id: str, after: datetime) -> _Message:
        """The message's PDF attachments, downloaded and checked like an upload."""
        message = google.message(access, message_id)
        payload = message.get("payload") if isinstance(message.get("payload"), dict) else {}
        headers = _headers(payload)
        received_at = _received(message.get("internalDate"))
        # The window is kept here too, not only in Gmail's query: a filter must not widen it.
        too_old = received_at is None or received_at < after
        pdfs: list[_Pdf] = []
        skipped = 0
        # Downloads, not accepted PDFs, are counted: parts that turn out not to be PDFs must not
        # keep one message downloading past the check's lease.
        downloads = 0
        for part in _parts(payload):
            body = part.get("body") if isinstance(part.get("body"), dict) else {}
            size = body.get("size")
            if (
                too_old
                or downloads >= PDFS_PER_MESSAGE
                or not isinstance(size, int)
                or size > MAX_FILE_SIZE
            ):
                skipped += 1  # never downloaded
                continue
            downloads += 1
            data = _content(google, access, message_id, body)
            if data is None or len(data) > MAX_FILE_SIZE or not is_pdf(data):
                skipped += 1
                continue
            pdfs.append(_Pdf(clean_name(str(part.get("filename")), NAME_LIMIT), data))
        return _Message(
            id=message_id,
            received_at=received_at,
            sender=plain(headers.get("from")),
            subject=plain(headers.get("subject")),
            pdfs=pdfs,
            skipped=skipped,
        )

    def _save(self, lease: _Lease, message: _Message, checked: Checked) -> list[UUID]:
        """One transaction: the message's invoices, their files, and its seen row together.

        When the transaction fails, the files saved in it are removed: no record points to them
        (ADR-0019's exception for unsaved files, ADR-0021).
        """
        saved: list[UUID] = []
        committing = False
        try:
            with self._sessions.begin() as db:
                new, skipped = self._write(db, lease, message, saved)
                committing = True
        except BaseException:
            # An error from the commit may come after PostgreSQL saved the rows (BUG-009).
            kept = self._saved_rows(saved) if committing and saved else set()
            for invoice_id in saved:
                if invoice_id not in kept:
                    self._storage.delete(invoice_id)
            raise
        checked.imported += len(new)
        checked.skipped += skipped
        checked.invoice_ids.extend(new)
        for invoice_id in new:
            logger.info("mailbox=%s imported invoice=%s", lease.mailbox_id, invoice_id)
        return new

    def _saved_rows(self, invoice_ids: list[UUID]) -> set[UUID]:
        """Which of these invoices exist, asked on a new connection. All of them when that cannot
        be told: a file without a row only takes room, a row without its file is lost data."""
        try:
            with self._sessions() as db:
                return set(db.scalars(select(Invoice.id).where(Invoice.id.in_(invoice_ids))))
        except Exception as error:
            logger.error("could not tell which imports were saved: %s", type(error).__name__)
            return set(invoice_ids)

    def _write(
        self, db: Session, lease: _Lease, message: _Message, saved: list[UUID]
    ) -> tuple[list[UUID], int]:
        # Re-read the connector: once it is paused or disconnected nothing more is created.
        mailbox = db.scalar(
            select(Mailbox).where(Mailbox.id == lease.mailbox_id).with_for_update(key_share=True)
        )
        # Imports of one organization take turns, so the daily count and dedup are exact. NO KEY
        # UPDATE: uploads and new connectors of the organization are not held up.
        organization = db.scalar(
            select(Organization.status)
            .where(Organization.id == lease.organization_id)
            .with_for_update(key_share=True)
        )
        if mailbox is None or mailbox.status != ACTIVE or organization != "active":
            raise _Stop(NOT_ACTIVE)

        skipped = message.skipped
        fresh: list[tuple[_Pdf, bytes]] = []
        for pdf in message.pdfs:
            digest = hashlib.sha256(pdf.data).digest()
            if digest in (sha for _, sha in fresh) or self._imported(db, lease, digest):
                skipped += 1  # the same bytes are already an invoice of this organization
                continue
            fresh.append((pdf, digest))

        if fresh and self._imported_today(db, lease) + len(fresh) > self._daily_limit:
            raise _Stop(DAILY_LIMIT)

        new: list[UUID] = []
        for pdf, digest in fresh:
            invoice = Invoice(
                organization_id=lease.organization_id,
                uploaded_by=lease.connected_by,
                file_name=pdf.name,
                search_text=pdf.name,
                file_size=len(pdf.data),
                mailbox_id=lease.mailbox_id,
                email_sender=message.sender,
                email_subject=message.subject,
                content_sha256=digest,
            )
            db.add(invoice)
            db.flush()
            saved.append(invoice.id)
            self._storage.save(invoice.id, BytesIO(pdf.data))
            new.append(invoice.id)

        db.add(
            SeenMessage(
                mailbox_id=lease.mailbox_id,
                gmail_message_id=message.id,
                received_at=message.received_at,
                imported=len(new),
                skipped=skipped,
            )
        )
        mailbox.imported_count += len(new)
        mailbox.skipped_count += skipped
        if new:
            mailbox.last_imported_at = self._clock()
        return new, skipped

    def _imported(self, db: Session, lease: _Lease, digest: bytes) -> bool:
        return (
            db.scalar(
                select(Invoice.id)
                .where(
                    Invoice.organization_id == lease.organization_id,
                    Invoice.mailbox_id.is_not(None),
                    Invoice.content_sha256 == digest,
                )
                .limit(1)
            )
            is not None
        )

    @staticmethod
    def _imported_today(db: Session, lease: _Lease) -> int:
        # The database's clock, the one that set created_at; the UTC day.
        today = func.date_trunc("day", func.now(), "UTC")
        return db.scalar(
            select(func.count())
            .select_from(Invoice)
            .where(
                Invoice.organization_id == lease.organization_id,
                Invoice.mailbox_id.is_not(None),
                Invoice.created_at >= today,
            )
        )

    def _queue(
        self, queue: TaskSender, invoice_id: UUID, request_id: str, organization_id: UUID
    ) -> None:
        """Queued exactly like an upload. Without RabbitMQ the invoice fails and can be retried."""
        try:
            send_check(queue, invoice_id, 1, request_id)
        except QueueError as error:
            logger.error("could not queue invoice=%s: %s", invoice_id, type(error).__name__)
            with self._sessions.begin() as db:
                invoice = db.get(Invoice, invoice_id, with_for_update=True)
                if invoice is None or invoice.status != "queued":
                    return  # RabbitMQ had received it; only its confirmation was lost.
                invoice.fail(QUEUE_FAILED)
                log.record(
                    db,
                    request_id,
                    "invoice.failed",
                    actor_id=None,
                    organization_id=organization_id,
                    target_id=invoice_id,
                    reason=QUEUE_FAILED,
                )

    # The lease

    def _lease(self, mailbox_id: UUID, now: datetime) -> _Lease | None:
        """Compare-and-set of `checking_until`: only one check runs per connector."""
        until = now + LEASE
        organization_active = (
            select(Organization.id)
            .where(Organization.id == Mailbox.organization_id, Organization.status == "active")
            .exists()
        )
        with self._sessions.begin() as db:
            row = db.execute(
                update(Mailbox)
                .where(
                    Mailbox.id == mailbox_id,
                    Mailbox.status == ACTIVE,
                    (Mailbox.checking_until.is_(None)) | (Mailbox.checking_until < now),
                    organization_active,
                )
                .values(checking_until=until)
                .returning(
                    Mailbox.organization_id,
                    Mailbox.connected_by,
                    Mailbox.token_ciphertext,
                    Mailbox.key_version,
                    Mailbox.since,
                    Mailbox.filter,
                    Mailbox.failed_checks,
                )
            ).one_or_none()
        if row is None:
            return None
        return _Lease(mailbox_id, *row, until=until)

    @staticmethod
    def _held(db: Session, lease: _Lease) -> Mailbox | None:
        """The connector, locked, while this check still holds its lease."""
        return db.scalar(
            select(Mailbox)
            .where(Mailbox.id == lease.mailbox_id, Mailbox.checking_until == lease.until)
            .with_for_update()
        )

    def _finish(
        self,
        lease: _Lease,
        request_id: str,
        checked: Checked,
        *,
        error: str | None,
        failed: bool = False,
    ) -> None:
        """Releases the lease and sets the next check: later after each failed check."""
        now = self._clock()
        with self._sessions.begin() as db:
            mailbox = self._held(db, lease)
            if mailbox is None:
                return  # the lease expired and another check took it over
            mailbox.checking_until = None
            mailbox.last_checked_at = now
            mailbox.last_error = error
            if failed:
                mailbox.failed_checks += 1
                # The exponent is capped: 2**40 intervals no longer fit in a timedelta.
                doubling = min(mailbox.failed_checks, MOST_DOUBLINGS)
                wait = min(self._interval * 2**doubling, LONGEST_WAIT)
                mailbox.next_check_at = now + wait
            else:
                mailbox.failed_checks = 0
                # From the start of the check, so the scheduler finds it due on time.
                mailbox.next_check_at = lease.until - LEASE + self._interval
            self._audit(db, lease, request_id, checked)

    def _needs_reconnect(self, lease: _Lease, request_id: str, checked: Checked) -> None:
        with self._sessions.begin() as db:
            mailbox = self._held(db, lease)
            if mailbox is None:
                return
            mailbox.checking_until = None
            mailbox.last_checked_at = self._clock()
            if mailbox.status in RUNNING:
                mailbox.mark_needs_reconnect()
                log.record(
                    db,
                    request_id,
                    "mailbox.needs_reconnect",
                    actor_id=None,
                    organization_id=lease.organization_id,
                    target_id=lease.mailbox_id,
                    mailbox_id=str(lease.mailbox_id),
                )
            self._audit(db, lease, request_id, checked)

    @staticmethod
    def _audit(db: Session, lease: _Lease, request_id: str, checked: Checked) -> None:
        """One entry per check that imported or skipped something: counts only."""
        if checked.imported or checked.skipped:
            log.record(
                db,
                request_id,
                "mailbox.checked",
                actor_id=None,
                organization_id=lease.organization_id,
                target_id=lease.mailbox_id,
                mailbox_id=str(lease.mailbox_id),
                imported=checked.imported,
                skipped=checked.skipped,
            )


def create_importer(settings: Settings) -> Importer:
    """The worker's importer. Without the Google client or the key it skips every check."""
    engine = create_engine(settings.database_url.get_secret_value(), pool_pre_ping=True)
    return Importer(
        sessionmaker(engine, expire_on_commit=False),
        FileStorage(settings.storage_dir),
        Google.from_settings(settings),
        TokenBox.from_settings(settings),
        settings,
    )


def plain(value: str | None) -> str | None:
    """A header as plain text: control characters removed, at most 300 characters, or None."""
    if not value:
        return None
    text = " ".join("".join(c if c.isprintable() else " " for c in value).split())
    return text[:HEADER_LIMIT] or None


def _headers(payload: dict[str, Any]) -> dict[str, str]:
    found: dict[str, str] = {}
    for header in payload.get("headers") or []:
        if isinstance(header, dict) and isinstance(header.get("name"), str):
            value = header.get("value")
            found.setdefault(header["name"].lower(), value if isinstance(value, str) else "")
    return found


def _parts(payload: dict[str, Any]) -> Iterator[dict[str, Any]]:
    """The PDF candidates: parts with a file name and a PDF type or a `.pdf` name."""
    stack = [payload]
    while stack:
        part = stack.pop(0)
        children = part.get("parts")
        if isinstance(children, list):
            stack.extend(child for child in children if isinstance(child, dict))
        name = part.get("filename")
        if not isinstance(name, str) or not name:
            continue
        if part.get("mimeType") == "application/pdf" or name.lower().endswith(".pdf"):
            yield part


def _gone(error: GoogleError) -> bool:
    """Gmail no longer has this message or attachment: about it alone, not the account."""
    return type(error) is GoogleError and error.status == 404


def _content(google: Google, access: str, message_id: str, body: dict[str, Any]) -> bytes | None:
    attachment_id = body.get("attachmentId")
    if isinstance(attachment_id, str) and attachment_id:
        try:
            return google.attachment(access, message_id, attachment_id)
        except UnreadableAttachment:
            return None  # skipped, like a part that is not a PDF
        except GoogleError as error:
            if _gone(error):
                return None
            raise
    data = body.get("data")
    if isinstance(data, str):
        try:
            return decode_gmail_data(data)
        except ValueError:
            return None
    return None


def _received(internal_date: object) -> datetime | None:
    try:
        return datetime.fromtimestamp(int(str(internal_date)) / 1000, UTC)
    except (TypeError, ValueError, OverflowError):
        return None
