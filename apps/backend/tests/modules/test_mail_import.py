"""Gmail import (AC5, AC8-AC12): a real database and files, the fake Google, recorded jobs."""

import json
import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID

import httpx2
import pytest
from kombu.exceptions import OperationalError as QueueError
from pydantic import SecretStr
from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.core.queue import CHECK_INVOICE, CHECK_MAILBOX
from app.core.storage import FileStorage
from app.mail_scheduler import run_once
from app.models import AuditEvent, Invoice, Mailbox, Organization, SeenMessage
from app.modules.invoices.extraction import GeminiExtractor
from app.modules.invoices.intake import MAX_FILE_SIZE, QUEUE_FAILED
from app.modules.invoices.processing import Processor
from app.modules.invoices.stored import read_stored
from app.modules.mailboxes import gmail
from app.modules.mailboxes.importer import (
    DAILY_LIMIT,
    NOT_ACTIVE,
    UNAVAILABLE,
    UNEXPECTED,
    Importer,
    plain,
    refused,
)
from app.modules.mailboxes.models import RECONNECT
from app.modules.mailboxes.secrets import TokenBox, key_version
from app.worker import MAIL_SOFT_TIME_LIMIT, create_worker
from tests.conftest import REDIS, Account, MakeMember, settings
from tests.modules.google_fake import (
    KEY,
    PDF,
    PREVIOUS_KEY,
    SENTINEL,
    FakeAttachment,
    FakeGoogle,
    mail_settings,
    make_google,
    make_mailbox,
)
from tests.modules.test_invoices import SIDES, FakeGemini, Queue, pdf

BOX = "invoices@gmail.com"
INTERVAL = timedelta(seconds=120)


class Sent:
    """Stands in for RabbitMQ: records each job."""

    def __init__(self, fail: bool = False) -> None:
        self.jobs: list[tuple[str, tuple]] = []
        self.fail = fail

    def send_task(self, name: str, args: tuple) -> None:
        json.dumps(args)  # RabbitMQ carries JSON
        if self.fail:
            raise QueueError("fake broker down")
        self.jobs.append((name, args))


class Clock:
    def __init__(self) -> None:
        self.now = datetime.now(UTC)

    def __call__(self) -> datetime:
        return self.now


def unique_pdf(number: int) -> bytes:
    return PDF + f"%{number}\n".encode()


@pytest.fixture
def fake() -> FakeGoogle:
    fake = FakeGoogle(BOX)
    # Mail arrives from two days ago on, inside every connector's window.
    fake._clock = datetime.now(UTC) - timedelta(days=2)
    return fake


@pytest.fixture
def config(database_url: str, tmp_path: Path) -> Settings:
    return mail_settings(settings(database_url, REDIS, tmp_path))


@pytest.fixture
def sessions(db: Session) -> sessionmaker[Session]:
    return sessionmaker(db.get_bind(), expire_on_commit=False)


type MakeImporter = Callable[..., Importer]


@pytest.fixture
def make_importer(
    sessions: sessionmaker[Session], tmp_path: Path, fake: FakeGoogle, config: Settings
) -> MakeImporter:
    def make(
        *,
        box: TokenBox | None = None,
        storage: FileStorage | None = None,
        clock: Callable[[], datetime] | None = None,
        **changes: Any,
    ) -> Importer:
        return Importer(
            sessions,
            storage or FileStorage(tmp_path),
            make_google(fake),
            box or TokenBox(KEY),
            config.model_copy(update=changes),
            **({"clock": clock} if clock else {}),
        )

    return make


@pytest.fixture
def importer(make_importer: MakeImporter) -> Importer:
    return make_importer()


@pytest.fixture
def member(make_member: MakeMember) -> Account:
    return make_member()


@pytest.fixture
def mailbox(db: Session, member: Account, admin: Account, fake: FakeGoogle) -> Mailbox:
    return make_mailbox(db, member.organization_id, admin.user_id, google=fake, email=BOX)


def fresh(db: Session, mailbox: Mailbox) -> Mailbox:
    db.expire_all()
    return db.get(Mailbox, mailbox.id)


def invoices(db: Session) -> list[Invoice]:
    db.expire_all()
    return list(db.scalars(select(Invoice).order_by(Invoice.id)))


def seen(db: Session, mailbox: Mailbox) -> list[str]:
    return list(
        db.scalars(
            select(SeenMessage.gmail_message_id)
            .where(SeenMessage.mailbox_id == mailbox.id)
            .order_by(SeenMessage.gmail_message_id)
        )
    )


def audit(db: Session, action: str) -> list[AuditEvent]:
    return list(db.scalars(select(AuditEvent).where(AuditEvent.action == action)))


def files(tmp_path: Path) -> list[str]:
    return sorted(path.name for path in tmp_path.iterdir() if path.suffix in (".pdf", ".part"))


def test_a_pdf_goes_from_gmail_through_the_upload_path_to_a_result(
    db: Session,
    sessions: sessionmaker[Session],
    tmp_path: Path,
    config: Settings,
    importer: Importer,
    mailbox: Mailbox,
    admin: Account,
    fake: FakeGoogle,
) -> None:
    content = pdf(pages=2)
    fake.add_message(
        BOX,
        FakeAttachment("../../etc/In\x07voice 7.pdf", content),
        sender="Kaveri Paper <billing@kaveri.test>",
        subject="Invoice\r\n 7\tfor <b>November</b>",
    )
    gemini = FakeGemini()
    reading = config.model_copy(update={"gemini_api_key": SecretStr("test-gemini-key")})
    processor = Processor(
        sessions,
        FileStorage(tmp_path),
        GeminiExtractor(reading, httpx2.Client(transport=httpx2.MockTransport(gemini))),
    )
    queue = Queue()
    queue.worker = create_worker(config, processor, importer)
    queue.worker.send_task = queue.send_task

    assert queue.worker.tasks[CHECK_MAILBOX].soft_time_limit == MAIL_SOFT_TIME_LIMIT
    queue.worker.tasks[CHECK_MAILBOX].apply((str(mailbox.id), "request-1"))
    assert [name for name, _ in queue.jobs] == [CHECK_INVOICE]
    queue.run_all()

    [invoice] = invoices(db)
    assert (invoice.status, invoice.page_count) == ("done", 2)
    # Read as the third shape, whichever shape the worker stored (ADR-0025).
    result = read_stored(invoice.result, invoice)
    assert (result.model_dump(mode="json")["prediction"], result.moderated.model_dump()) == SIDES
    assert (result.metadata.source, result.metadata.page_count) == ("email", 2)
    assert invoice.file_name == "Invoice 7.pdf"
    assert (invoice.mailbox_id, invoice.uploaded_by) == (mailbox.id, admin.user_id)
    assert invoice.source == "email"
    assert invoice.email_sender == "Kaveri Paper <billing@kaveri.test>"
    assert invoice.email_subject == "Invoice 7 for <b>November</b>"
    assert FileStorage(tmp_path).path(invoice.id).read_bytes() == content

    row = fresh(db, mailbox)
    assert (row.imported_count, row.skipped_count, row.failed_checks) == (1, 0, 0)
    assert row.last_imported_at and row.last_checked_at
    assert (row.checking_until, row.last_error) == (None, None)
    [checked] = audit(db, "mailbox.checked")
    assert checked.details == {"mailbox_id": str(mailbox.id), "imported": 1, "skipped": 0}
    assert (checked.actor_id, checked.target_id) == (None, mailbox.id)


def test_the_query_has_the_start_date_and_the_filter(
    db: Session, make_importer: MakeImporter, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    clock = Clock()
    db.execute(
        update(Mailbox)
        .where(Mailbox.id == mailbox.id)
        .values(since=clock.now - timedelta(days=3), filter="from:billing@kaveri.test")
    )
    db.commit()
    make_importer(clock=clock).check(mailbox.id, "r", Sent())
    since = int((clock.now - timedelta(days=3)).timestamp())
    assert fake.queries == [f"has:attachment filename:pdf after:{since} (from:billing@kaveri.test)"]

    # The start date even when it is further back than PAPERPILOT_MAILBOX_SINCE_DAYS (BUG-010:
    # mail missed while stopped is still imported), and no brackets without a filter.
    db.execute(update(Mailbox).where(Mailbox.id == mailbox.id).values(filter=None))
    db.commit()
    make_importer(clock=clock, mailbox_since_days=1).check(mailbox.id, "r", Sent())
    assert fake.queries[1] == f"has:attachment filename:pdf after:{since}"


def test_bad_oversized_and_duplicate_pdfs_are_skipped_counted_and_never_queued(
    db: Session,
    importer: Importer,
    mailbox: Mailbox,
    member: Account,
    admin: Account,
    make_member: MakeMember,
    fake: FakeGoogle,
) -> None:
    good, inline = unique_pdf(1), unique_pdf(2)
    fake.add_message(
        BOX,
        FakeAttachment("good.pdf", good),
        FakeAttachment("fake.pdf", b"<html>not a pdf</html>"),
        FakeAttachment("huge.pdf", PDF, size=MAX_FILE_SIZE + 1),
        FakeAttachment("photo.jpg", b"\xff\xd8", mime_type="image/jpeg"),
        FakeAttachment("INLINE.PDF", inline, mime_type="application/octet-stream", inline=True),
    )
    sent = Sent()
    checked = importer.check(mailbox.id, "r", sent)
    assert (checked.imported, checked.skipped) == (2, 2)
    # The oversized file is never downloaded, the photo is no candidate.
    assert fake.calls["attachment"] == 2
    assert sorted(i.file_name for i in invoices(db)) == ["INLINE.PDF", "good.pdf"]
    assert len(sent.jobs) == 2

    # The same bytes through a second connector of the organization: a duplicate.
    other = make_mailbox(db, member.organization_id, admin.user_id, google=fake)
    fake.add_message(other.email, FakeAttachment("again.pdf", good))
    checked = importer.check(other.id, "r", sent)
    assert (checked.imported, checked.skipped) == (0, 1)
    assert len(sent.jobs) == 2
    assert fresh(db, other).skipped_count == 1

    # Another organization imports its own copy.
    elsewhere = make_mailbox(db, make_member().organization_id, admin.user_id, google=fake)
    fake.add_message(elsewhere.email, FakeAttachment("theirs.pdf", good))
    assert importer.check(elsewhere.id, "r", sent).imported == 1
    assert len(invoices(db)) == 3


def test_a_message_without_a_pdf_is_seen_and_not_read_again(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    message = fake.add_message(BOX, FakeAttachment("photo.jpg", b"jpg", mime_type="image/jpeg"))
    assert importer.check(mailbox.id, "r", Sent()).imported == 0
    assert seen(db, mailbox) == [message.id]
    assert fake.calls["get"] == 1
    importer.check(mailbox.id, "r", Sent())
    assert fake.calls["get"] == 1
    assert audit(db, "mailbox.checked") == []


def test_repeating_a_check_imports_nothing_new(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    for number in range(2):
        fake.add_message(BOX, FakeAttachment(f"{number}.pdf", unique_pdf(number)))
    assert importer.check(mailbox.id, "r", Sent()).imported == 2
    again = importer.check(mailbox.id, "r", Sent())
    assert (again.imported, again.skipped) == (0, 0)
    assert len(invoices(db)) == 2
    assert fake.calls["get"] == 2
    assert len(audit(db, "mailbox.checked")) == 1


class Crash(Exception):
    pass


class CrashingStorage(FileStorage):
    """Saves the file, then fails before the transaction commits: a crash in between."""

    def save(self, invoice_id: UUID, source: Any) -> None:
        super().save(invoice_id, source)
        raise Crash


def test_a_crash_between_saving_and_commit_leaves_nothing_and_imports_once_later(
    db: Session,
    tmp_path: Path,
    make_importer: MakeImporter,
    importer: Importer,
    mailbox: Mailbox,
    fake: FakeGoogle,
) -> None:
    fake.add_message(BOX, FakeAttachment("a.pdf", unique_pdf(1)), FakeAttachment("b.pdf", PDF))
    with pytest.raises(Crash):
        make_importer(storage=CrashingStorage(tmp_path)).check(mailbox.id, "r", Sent())
    assert invoices(db) == []
    assert files(tmp_path) == []
    assert seen(db, mailbox) == []
    row = fresh(db, mailbox)
    assert (row.checking_until, row.failed_checks, row.last_error) == (None, 1, UNEXPECTED)

    assert importer.check(mailbox.id, "r", Sent()).imported == 2
    assert importer.check(mailbox.id, "r", Sent()).imported == 0
    saved = invoices(db)
    assert len(saved) == 2
    assert files(tmp_path) == sorted(f"{invoice.id}.pdf" for invoice in saved)


def test_two_checks_at_once_one_imports_and_one_skips(
    db: Session,
    importer: Importer,
    mailbox: Mailbox,
    fake: FakeGoogle,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake.add_message(BOX, FakeAttachment("a.pdf", PDF))
    during: list[object] = []
    listing = fake._on_list

    def list_while_another_check_starts(*args: Any) -> tuple[int, dict]:
        if not during:
            during.append("started")
            during.append(importer.check(mailbox.id, "second", Sent()))
        return listing(*args)

    monkeypatch.setattr(fake, "_on_list", list_while_another_check_starts)
    first = importer.check(mailbox.id, "first", Sent())
    assert during == ["started", None]
    assert first.imported == 1
    assert len(invoices(db)) == 1
    assert fake.calls["list"] == 1


def test_a_dead_checks_lease_expires_and_is_taken_over(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    fake.add_message(BOX, FakeAttachment("a.pdf", PDF))
    now = datetime.now(UTC)
    db.execute(
        update(Mailbox).where(Mailbox.id == mailbox.id).values(checking_until=now + timedelta(9))
    )
    db.commit()
    assert importer.check(mailbox.id, "r", Sent()) is None

    db.execute(
        update(Mailbox)
        .where(Mailbox.id == mailbox.id)
        .values(checking_until=now - timedelta(seconds=1))
    )
    db.commit()
    assert importer.check(mailbox.id, "r", Sent()).imported == 1
    assert fresh(db, mailbox).checking_until is None


def test_a_backlog_of_120_drains_in_three_checks_oldest_first_without_gaps(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    fake.page_size_cap = 40  # several pages per listing
    messages = [
        fake.add_message(BOX, FakeAttachment(f"{number:03}.pdf", unique_pdf(number)))
        for number in range(120)
    ]
    imported = [importer.check(mailbox.id, "r", Sent()).imported for _ in range(4)]
    assert imported == [50, 50, 20, 0]
    assert seen(db, mailbox) == sorted(message.id for message in messages)
    # Created in the order they arrived.
    assert [invoice.file_name for invoice in invoices(db)] == [f"{n:03}.pdf" for n in range(120)]


def test_after_the_first_check_the_oldest_50_are_seen(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    messages = [
        fake.add_message(BOX, FakeAttachment(f"{number}.pdf", unique_pdf(number)))
        for number in range(60)
    ]
    importer.check(mailbox.id, "r", Sent())
    assert seen(db, mailbox) == sorted(message.id for message in messages[:50])


@pytest.mark.parametrize("change", ["paused", "disconnected", "suspended"])
def test_pausing_disconnecting_or_suspending_mid_check_stops_new_invoices(
    change: str,
    db: Session,
    importer: Importer,
    mailbox: Mailbox,
    member: Account,
    fake: FakeGoogle,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for number in range(3):
        fake.add_message(BOX, FakeAttachment(f"{number}.pdf", unique_pdf(number)))
    getting = fake._on_get

    def get_and_change_on_the_second(*args: Any) -> tuple[int, dict]:
        if fake.calls["get"] == 2:
            if change == "suspended":
                db.execute(
                    update(Organization)
                    .where(Organization.id == member.organization_id)
                    .values(status="suspended")
                )
            else:
                values: dict[str, Any] = {"status": change}
                if change == "disconnected":
                    values |= {"token_ciphertext": None, "key_version": None}
                db.execute(update(Mailbox).where(Mailbox.id == mailbox.id).values(**values))
            db.commit()
        return getting(*args)

    monkeypatch.setattr(fake, "_on_get", get_and_change_on_the_second)
    checked = importer.check(mailbox.id, "r", Sent())
    assert (checked.imported, checked.stopped) == (1, NOT_ACTIVE)
    assert len(invoices(db)) == 1
    assert len(seen(db, mailbox)) == 1
    row = fresh(db, mailbox)
    assert (row.checking_until, row.last_error, row.failed_checks) == (None, None, 0)
    assert row.status == ("active" if change == "suspended" else change)


@pytest.mark.parametrize(("operation", "outcome"), [("refresh", "invalid_grant"), ("list", 401)])
def test_a_refused_sign_in_needs_reconnect_and_is_no_longer_scheduled(
    operation: str,
    outcome: int | str,
    db: Session,
    sessions: sessionmaker[Session],
    config: Settings,
    importer: Importer,
    mailbox: Mailbox,
    fake: FakeGoogle,
    caplog: pytest.LogCaptureFixture,
) -> None:
    fake.fail(operation, outcome)
    with caplog.at_level(logging.WARNING):
        checked = importer.check(mailbox.id, "r", Sent())
    assert checked.stopped == "needs_reconnect"
    row = fresh(db, mailbox)
    assert (row.status, row.last_error) == ("needs_reconnect", RECONNECT)
    assert (row.token_ciphertext, row.key_version, row.checking_until) == (None, None, None)
    [entry] = audit(db, "mailbox.needs_reconnect")
    assert (entry.target_id, entry.details) == (mailbox.id, {"mailbox_id": str(mailbox.id)})
    assert f"mailbox={mailbox.id} needs reconnect" in caplog.text

    db.execute(update(Mailbox).values(next_check_at=datetime.now(UTC) - timedelta(hours=1)))
    db.commit()
    sent = Sent()
    assert run_once(sessions, sent, config) == []
    assert importer.check(mailbox.id, "r", Sent()) is None


def test_temporary_errors_keep_the_connector_and_back_off_up_to_an_hour(
    db: Session, make_importer: MakeImporter, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    clock = Clock()
    importer = make_importer(clock=clock)
    fake.fail("list", 429, 503, "network", "rate_limit", 500, 502)
    fake.fail("refresh", 500)
    waits = []
    for _ in range(7):
        assert importer.check(mailbox.id, "r", Sent()).stopped == "failed"
        row = fresh(db, mailbox)
        assert (row.status, row.last_error) == ("active", UNAVAILABLE)
        waits.append((row.failed_checks, (row.next_check_at - clock.now).total_seconds()))
        clock.now += timedelta(minutes=5)
    assert waits == [(1, 240), (2, 480), (3, 960), (4, 1920), (5, 3600), (6, 3600), (7, 3600)]

    assert importer.check(mailbox.id, "r", Sent()).stopped is None
    row = fresh(db, mailbox)
    assert (row.failed_checks, row.last_error) == (0, None)
    assert row.next_check_at - clock.now == INTERVAL


# A message Gmail no longer has ("get" 404) is skipped instead: see the BUG-010 tests below.
@pytest.mark.parametrize(("operation", "status"), [("list", 404), ("get", 400), ("refresh", 400)])
def test_other_refusals_are_recorded_the_same_way(
    operation: str, status: int, db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    fake.add_message(BOX, FakeAttachment("a.pdf", PDF))
    fake.fail(operation, status)
    assert importer.check(mailbox.id, "r", Sent()).stopped == "failed"
    row = fresh(db, mailbox)
    assert (row.status, row.failed_checks) == ("active", 1)
    assert row.last_error == refused(status) == f"Gmail refused a request (HTTP {status})."
    assert invoices(db) == []


def test_the_daily_limit_stops_the_check_for_the_whole_organization(
    db: Session,
    make_importer: MakeImporter,
    mailbox: Mailbox,
    member: Account,
    admin: Account,
    fake: FakeGoogle,
) -> None:
    importer = make_importer(mailbox_daily_limit=2)
    messages = [fake.add_message(BOX, FakeAttachment(f"{n}.pdf", unique_pdf(n))) for n in range(3)]
    checked = importer.check(mailbox.id, "r", Sent())
    assert (checked.imported, checked.stopped) == (2, DAILY_LIMIT)
    row = fresh(db, mailbox)
    assert (row.last_error, row.failed_checks, row.checking_until) == (DAILY_LIMIT, 0, None)
    assert seen(db, mailbox) == sorted(m.id for m in messages[:2])

    other = make_mailbox(db, member.organization_id, admin.user_id, google=fake)
    fake.add_message(other.email, FakeAttachment("x.pdf", unique_pdf(9)))
    assert importer.check(other.id, "r", Sent()).imported == 0
    assert fresh(db, other).last_error == DAILY_LIMIT
    assert len(invoices(db)) == 2


def test_a_token_sealed_with_the_previous_key_is_sealed_again(
    db: Session,
    make_importer: MakeImporter,
    member: Account,
    admin: Account,
    fake: FakeGoogle,
) -> None:
    mailbox = make_mailbox(
        db, member.organization_id, admin.user_id, google=fake, box=TokenBox(PREVIOUS_KEY)
    )
    sealed = (mailbox.token_ciphertext, mailbox.key_version, mailbox.id)
    token, _ = TokenBox(PREVIOUS_KEY).open(*sealed)
    fake.add_message(mailbox.email, FakeAttachment("a.pdf", PDF))
    assert make_importer(box=TokenBox(KEY, PREVIOUS_KEY)).check(mailbox.id, "r", Sent()).imported

    row = fresh(db, mailbox)
    assert row.key_version == key_version(KEY)
    assert TokenBox(KEY).open(row.token_ciphertext, row.key_version, row.id) == (token, False)


def test_a_token_no_key_opens_needs_reconnect(
    db: Session,
    make_importer: MakeImporter,
    member: Account,
    admin: Account,
    fake: FakeGoogle,
) -> None:
    mailbox = make_mailbox(
        db, member.organization_id, admin.user_id, google=fake, box=TokenBox(PREVIOUS_KEY)
    )
    assert make_importer().check(mailbox.id, "r", Sent()).stopped == "needs_reconnect"
    row = fresh(db, mailbox)
    assert (row.status, row.last_error, row.token_ciphertext) == (
        "needs_reconnect",
        RECONNECT,
        None,
    )
    assert fake.calls["refresh"] == 0


def test_no_token_sender_subject_or_address_in_logs_or_activity(
    db: Session,
    importer: Importer,
    member: Account,
    admin: Account,
    fake: FakeGoogle,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    mailbox = make_mailbox(
        db, member.organization_id, admin.user_id, google=fake, email=BOX, refresh_token=SENTINEL
    )
    sender, subject = "Priya Secret <priya@secret.test>", "Salary slip 4711"
    fake.add_message(BOX, FakeAttachment("a.pdf", PDF), sender=sender, subject=subject)
    fake.add_message(BOX, FakeAttachment("b.pdf", b"nope"), sender=sender, subject=subject)
    assert importer.check(mailbox.id, "r", Sent()).imported == 1
    fake.add_message(BOX, FakeAttachment("c.pdf", unique_pdf(3)), sender=sender, subject=subject)
    fake.fail("get", 500)
    importer.check(mailbox.id, "r", Sent())
    fake.fail("refresh", "invalid_grant")
    importer.check(mailbox.id, "r", Sent())
    assert fresh(db, mailbox).status == "needs_reconnect"

    details = json.dumps([event.details for event in db.scalars(select(AuditEvent))])
    for secret in (SENTINEL, sender, "priya@secret.test", subject, BOX, "ya29."):
        assert secret not in caplog.text
        assert secret not in details
    assert f"mailbox={mailbox.id}" in caplog.text


def test_when_rabbitmq_is_down_the_imported_invoice_fails_and_can_be_retried(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    fake.add_message(BOX, FakeAttachment("a.pdf", PDF))
    assert importer.check(mailbox.id, "r", Sent(fail=True)).imported == 1
    [invoice] = invoices(db)
    assert (invoice.status, invoice.failure_reason) == ("failed", QUEUE_FAILED)
    assert invoice.can_retry
    assert audit(db, "invoice.failed")[0].target_id == invoice.id


def test_without_configuration_checks_are_skipped(
    db: Session,
    sessions: sessionmaker[Session],
    tmp_path: Path,
    config: Settings,
    mailbox: Mailbox,
    fake: FakeGoogle,
) -> None:
    importer = Importer(sessions, FileStorage(tmp_path), None, None, config)
    assert importer.check(mailbox.id, "r", Sent()) is None
    assert sum(fake.calls.values()) == 0
    assert fresh(db, mailbox).last_checked_at is None


def test_sender_and_subject_are_plain_text_of_at_most_300_characters() -> None:
    assert plain("A\x00b\r\n\tc  d") == "A b c d"
    assert plain("x" * 400) == "x" * 300
    assert plain(" \x07 ") is None
    assert plain(None) is None


def test_the_wait_stays_an_hour_after_any_number_of_failed_checks(
    db: Session, make_importer: MakeImporter, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    # 2**60 intervals do not fit in a timedelta: the doubling must stop well before.
    db.execute(update(Mailbox).where(Mailbox.id == mailbox.id).values(failed_checks=59))
    db.commit()
    clock = Clock()
    fake.fail("list", 503)
    assert make_importer(clock=clock).check(mailbox.id, "r", Sent()).stopped == "failed"
    row = fresh(db, mailbox)
    assert row.failed_checks == 60
    assert row.next_check_at - clock.now == timedelta(hours=1)
    assert row.checking_until is None


def test_mail_older_than_the_window_is_never_imported_even_if_gmail_lists_it(
    db: Session,
    importer: Importer,
    mailbox: Mailbox,
    fake: FakeGoogle,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    old = fake.add_message(
        BOX,
        FakeAttachment("old.pdf", unique_pdf(1)),
        received=datetime.now(UTC) - timedelta(days=90),
    )
    fake.add_message(BOX, FakeAttachment("new.pdf", unique_pdf(2)))
    listed = fake._on_list

    def ignoring_the_date(base: str, query: dict[str, str], body: dict, auth: str) -> tuple:
        # As if a filter had widened Gmail's search past the date limit.
        return listed(base, {**query, "q": "has:attachment"}, body, auth)

    monkeypatch.setattr(fake, "_on_list", ignoring_the_date)
    checked = importer.check(mailbox.id, "r", Sent())

    assert (checked.imported, checked.skipped) == (1, 1)
    assert [invoice.file_name for invoice in invoices(db)] == ["new.pdf"]
    assert old.id in seen(db, mailbox)  # never read again
    assert fake.calls["attachment"] == 1  # the old PDF was not downloaded


def test_one_message_gives_at_most_20_pdfs_and_parts_without_a_size_are_skipped(
    db: Session,
    importer: Importer,
    mailbox: Mailbox,
    fake: FakeGoogle,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake.add_message(BOX, *(FakeAttachment(f"{n}.pdf", unique_pdf(n)) for n in range(25)))
    unsized = fake.add_message(BOX, FakeAttachment("unsized.pdf", unique_pdf(99)))
    got = fake._on_get

    def without_sizes(base: str, query: dict, body: dict, auth: str) -> tuple:
        status, answer = got(base, query, body, auth)
        if base.endswith(unsized.id):
            for part in answer["payload"].get("parts", []):
                part["body"].pop("size", None)
        return status, answer

    monkeypatch.setattr(fake, "_on_get", without_sizes)
    checked = importer.check(mailbox.id, "r", Sent())

    assert (checked.imported, checked.skipped) == (20, 6)
    assert fake.calls["attachment"] == 20


def test_an_import_whose_commit_fails_after_saving_keeps_the_files(
    db: Session,
    tmp_path: Path,
    importer: Importer,
    mailbox: Mailbox,
    fake: FakeGoogle,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # BUG-009: the commit reached PostgreSQL, then the connection dropped; the files were deleted.
    fake.add_message(BOX, FakeAttachment("a.pdf", unique_pdf(1)))
    written = Importer._write
    closed = Session.close
    wrote = False

    def write(self: Importer, *args: Any) -> Any:
        nonlocal wrote
        wrote = True
        return written(self, *args)

    def close_then_drop(self: Session) -> None:
        # The session closes right after its commit: the error comes once the row is saved.
        nonlocal wrote
        closed(self)
        if wrote:
            wrote = False
            raise Crash

    monkeypatch.setattr(Importer, "_write", write)
    monkeypatch.setattr(Session, "close", close_then_drop)
    with pytest.raises(Crash):
        importer.check(mailbox.id, "r", Sent())
    monkeypatch.undo()

    [invoice] = invoices(db)
    assert files(tmp_path) == [f"{invoice.id}.pdf"]


def test_mail_missed_while_stopped_longer_than_the_window_is_still_imported(
    db: Session, make_importer: MakeImporter, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    # BUG-010: a connector stopped for longer than the window lost the mail it missed.
    now = datetime.now(UTC)
    db.execute(
        update(Mailbox).where(Mailbox.id == mailbox.id).values(since=now - timedelta(days=60))
    )
    db.commit()
    fake.add_message(
        BOX, FakeAttachment("missed.pdf", unique_pdf(1)), received=now - timedelta(days=45)
    )
    checked = make_importer(mailbox_since_days=30).check(mailbox.id, "r", Sent())
    assert (checked.imported, checked.skipped) == (1, 0)


# The text the connector shows, pinned here on purpose.
TOO_MANY = (
    "More emails match than one check can list, so the oldest may not be imported. "
    "Narrow the filter or choose a later start date."
)


def test_a_listing_cut_short_is_shown_on_the_connector(
    db: Session,
    importer: Importer,
    mailbox: Mailbox,
    fake: FakeGoogle,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # BUG-010: more matches than the listing reaches; the oldest were dropped silently.
    for number in range(3):
        fake.add_message(BOX, FakeAttachment(f"{number}.pdf", unique_pdf(number)))
    fake.page_size_cap = 1
    monkeypatch.setattr(gmail, "MAX_PAGES", 2)
    checked = importer.check(mailbox.id, "r", Sent())
    assert checked.imported == 2
    row = fresh(db, mailbox)
    assert (row.last_error, row.failed_checks) == (TOO_MANY, 0)


def test_a_message_gmail_refuses_is_skipped_and_newer_mail_still_imported(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    # BUG-010: one message Gmail keeps refusing stopped every check before the newer mail.
    gone = fake.add_message(BOX, FakeAttachment("gone.pdf", unique_pdf(1)))
    fake.add_message(BOX, FakeAttachment("new.pdf", unique_pdf(2)))
    fake.fail("get", 404)  # deleted since it was listed
    checked = importer.check(mailbox.id, "r", Sent())
    assert (checked.imported, checked.skipped) == (1, 1)
    assert [invoice.file_name for invoice in invoices(db)] == ["new.pdf"]
    assert gone.id in seen(db, mailbox)
    assert fresh(db, mailbox).failed_checks == 0


def test_a_quota_or_policy_refusal_on_a_message_fails_the_check_and_skips_nothing(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    # BUG-010 security review: a 403 for quota or policy is not about the message; skipping it
    # would mark good mail seen for ever.
    message = fake.add_message(BOX, FakeAttachment("a.pdf", unique_pdf(1)))
    fake.fail("get", 403)
    assert importer.check(mailbox.id, "r", Sent()).stopped == "failed"
    assert message.id not in seen(db, mailbox)
    assert fresh(db, mailbox).failed_checks == 1


def test_the_cutoff_slides_with_the_newest_mail_already_seen(
    db: Session, make_importer: MakeImporter, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    # BUG-010 review: without the window every check listed all mail since the start date.
    clock = Clock()
    db.execute(
        update(Mailbox).where(Mailbox.id == mailbox.id).values(since=clock.now - timedelta(days=60))
    )
    db.add(
        SeenMessage(
            mailbox_id=mailbox.id,
            gmail_message_id="old",
            received_at=clock.now - timedelta(days=10),
        )
    )
    db.commit()
    make_importer(clock=clock, mailbox_since_days=30).check(mailbox.id, "r", Sent())
    after = int((clock.now - timedelta(days=40)).timestamp())
    assert fake.queries == [f"has:attachment filename:pdf after:{after}"]


@pytest.mark.parametrize("outcome", [500, "rate_limit", "network"])
def test_a_message_google_cannot_give_now_stays_unseen(
    outcome: int | str, db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    message = fake.add_message(BOX, FakeAttachment("a.pdf", unique_pdf(1)))
    fake.fail("get", outcome)
    assert importer.check(mailbox.id, "r", Sent()).stopped == "failed"
    assert message.id not in seen(db, mailbox)
    assert fresh(db, mailbox).failed_checks == 1


def test_an_attachment_gmail_no_longer_has_skips_that_pdf_only(
    db: Session, importer: Importer, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    # BUG-010 review: one missing attachment threw away its message's other PDFs.
    fake.add_message(
        BOX, FakeAttachment("gone.pdf", unique_pdf(1)), FakeAttachment("kept.pdf", unique_pdf(2))
    )
    fake.fail("attachment", 404)
    checked = importer.check(mailbox.id, "r", Sent())
    assert (checked.imported, checked.skipped) == (1, 1)
    assert [invoice.file_name for invoice in invoices(db)] == ["kept.pdf"]


def test_a_seen_mail_dated_in_the_future_does_not_stall_the_connector(
    db: Session, make_importer: MakeImporter, mailbox: Mailbox, fake: FakeGoogle
) -> None:
    # BUG-010 review: a migrated message dated 2099 moved the cutoff past every new mail.
    clock = Clock()
    db.add(
        SeenMessage(
            mailbox_id=mailbox.id,
            gmail_message_id="from-the-future",
            received_at=clock.now + timedelta(days=3650),
        )
    )
    db.commit()
    make_importer(clock=clock, mailbox_since_days=30).check(mailbox.id, "r", Sent())
    since = fresh(db, mailbox).since
    after = max(since, clock.now - timedelta(days=30))
    assert fake.queries == [f"has:attachment filename:pdf after:{int(after.timestamp())}"]


@pytest.mark.parametrize("answer", [{}, {"data": ""}, {"data": "!!not base64!!"}])
def test_an_unreadable_attachment_skips_that_pdf_only(
    answer: dict,
    db: Session,
    importer: Importer,
    mailbox: Mailbox,
    fake: FakeGoogle,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # BUG-010 review: an attachment Gmail sends without usable data blocked every newer mail.
    message = fake.add_message(
        BOX, FakeAttachment("bad.pdf", unique_pdf(1)), FakeAttachment("good.pdf", unique_pdf(2))
    )
    answered = fake._on_attachment
    first = True

    def once_unreadable(*args: Any) -> tuple[int, dict]:
        nonlocal first
        if first:
            first = False
            return 200, answer
        return answered(*args)

    monkeypatch.setattr(fake, "_on_attachment", once_unreadable)
    checked = importer.check(mailbox.id, "r", Sent())
    assert (checked.imported, checked.skipped) == (1, 1)
    assert message.id in seen(db, mailbox)
    assert fresh(db, mailbox).failed_checks == 0
