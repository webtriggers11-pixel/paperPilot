"""The mail scheduler, the mail.check queue and the worker's mail task (AC9)."""

import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import create_engine, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.core.queue import CHECK_MAILBOX, MAIL_CHECK, create_queue
from app.core.storage import FileStorage
from app.mail_scheduler import run, run_once
from app.models import AuditEvent, Invoice, Mailbox, Organization
from app.modules.invoices.models import LOST_IN_WORK
from app.modules.mailboxes.importer import Importer
from app.worker import MAIL_SOFT_TIME_LIMIT, MAIL_TIME_LIMIT, create_processor, create_worker
from tests.conftest import REDIS, Account, MakeMember, settings
from tests.modules.google_fake import mail_settings, make_mailbox
from tests.modules.test_mail_import import Sent

INTERVAL = timedelta(seconds=120)


@pytest.fixture
def config(database_url: str, tmp_path: Path) -> Settings:
    return mail_settings(settings(database_url, REDIS, tmp_path))


@pytest.fixture
def sessions(db: Session) -> sessionmaker[Session]:
    return sessionmaker(db.get_bind(), expire_on_commit=False)


@pytest.fixture
def member(make_member: MakeMember) -> Account:
    return make_member()


def sent_ids(sent: Sent) -> set[UUID]:
    assert {name for name, _ in sent.jobs} <= {CHECK_MAILBOX}
    return {UUID(args[0]) for _, args in sent.jobs}


def test_only_due_active_connectors_of_active_organizations_are_sent(
    db: Session,
    sessions: sessionmaker[Session],
    config: Settings,
    member: Account,
    admin: Account,
    make_member: MakeMember,
) -> None:
    now = datetime.now(UTC)
    organization, by = member.organization_id, admin.user_id
    due = make_mailbox(db, organization, by)
    lease_expired = make_mailbox(db, organization, by, checking_until=now - timedelta(seconds=1))
    skipped = [
        make_mailbox(db, organization, by, status="paused"),
        make_mailbox(db, organization, by, status="needs_reconnect"),
        make_mailbox(db, organization, by, status="disconnected"),
        make_mailbox(db, organization, by, checking_until=now + timedelta(minutes=5)),
        make_mailbox(db, organization, by, next_check_at=now + timedelta(minutes=5)),
    ]
    suspended = make_member().organization_id
    of_suspended = make_mailbox(db, suspended, by)
    db.execute(update(Organization).where(Organization.id == suspended).values(status="suspended"))
    db.commit()

    sent = Sent()
    assert set(run_once(sessions, sent, config)) == {due.id, lease_expired.id}
    assert sent_ids(sent) == {due.id, lease_expired.id}
    request_ids = {args[1] for _, args in sent.jobs}
    assert len(request_ids) == 1

    db.expire_all()
    for mailbox in (due, lease_expired):
        assert db.get(Mailbox, mailbox.id).next_check_at - now >= INTERVAL - timedelta(seconds=1)
    assert db.get(Mailbox, skipped[-1].id).next_check_at < now + timedelta(minutes=6)

    # Not due again until the interval has passed.
    again = Sent()
    assert run_once(sessions, again, config) == []

    # Reactivated: its connector is checked again, from its seen messages.
    db.execute(update(Organization).where(Organization.id == suspended).values(status="active"))
    db.commit()
    assert run_once(sessions, again, config) == [of_suspended.id]


def test_a_check_that_starts_just_after_the_run_is_due_at_the_next_run(
    db: Session,
    sessions: sessionmaker[Session],
    config: Settings,
    member: Account,
    admin: Account,
) -> None:
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    start = datetime.now(UTC)
    assert run_once(sessions, Sent(), config, now=start) == [mailbox.id]
    # The check began two seconds later and set its next time from its own start.
    db.execute(
        update(Mailbox)
        .where(Mailbox.id == mailbox.id)
        .values(next_check_at=start + timedelta(seconds=2) + INTERVAL)
    )
    db.commit()
    assert run_once(sessions, Sent(), config, now=start + INTERVAL) == [mailbox.id]


def test_when_rabbitmq_is_down_nothing_is_lost_and_the_run_ends(
    db: Session,
    sessions: sessionmaker[Session],
    config: Settings,
    member: Account,
    admin: Account,
    caplog: pytest.LogCaptureFixture,
) -> None:
    for _ in range(2):
        make_mailbox(db, member.organization_id, admin.user_id)
    assert run_once(sessions, Sent(fail=True), config) == []
    assert "could not send 2 checks: OperationalError" in caplog.text
    # Due again at their next time.
    db.expire_all()
    later = datetime.now(UTC) + INTERVAL + timedelta(seconds=1)
    assert len(run_once(sessions, Sent(), config, now=later)) == 2


def test_the_loop_survives_a_database_outage(
    config: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    # Port 1 is never listened on.
    engine = create_engine("postgresql+psycopg://x:x@127.0.0.1:1/x")
    slept: list[float] = []
    with caplog.at_level(logging.WARNING):
        run(sessionmaker(engine), Sent(), config, sleep=slept.append, runs=2)
    engine.dispose()
    assert slept == [config.mailbox_check_seconds] * 2
    assert caplog.text.count("mail scheduler run failed: OperationalError") == 2
    assert "127.0.0.1" not in caplog.text


def test_checks_go_to_their_own_quorum_queue(config: Settings) -> None:
    queue = create_queue(config)
    assert queue.conf.task_routes[CHECK_MAILBOX] == {"queue": MAIL_CHECK}
    [mail] = [q for q in queue.conf.task_queues if q.name == MAIL_CHECK]
    assert mail.queue_arguments["x-queue-type"] == "quorum"
    assert mail.queue_arguments["x-dead-letter-routing-key"] == "invoice.dead"


def test_only_the_mail_worker_runs_checks_with_its_own_time_limits(
    config: Settings, sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    processor = create_processor(config)
    assert CHECK_MAILBOX not in create_worker(config, processor).tasks
    importer = Importer(sessions, FileStorage(tmp_path), None, None, config)
    task = create_worker(config, processor, importer).tasks[CHECK_MAILBOX]
    assert (task.soft_time_limit, task.time_limit) == (MAIL_SOFT_TIME_LIMIT, MAIL_TIME_LIMIT)
    assert task.max_retries == 0
    assert MAIL_TIME_LIMIT < 600  # inside the check's 10-minute lease


def test_a_failing_check_does_not_break_the_worker(
    config: Settings,
    sessions: sessionmaker[Session],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    class Broken(Importer):
        def check(self, *args: object) -> None:
            raise RuntimeError("SELECT ... secret values")

    worker = create_worker(
        config,
        create_processor(config),
        Broken(sessions, FileStorage(tmp_path), None, None, config),
    )
    mailbox_id = "0190c0de-0000-7000-8000-000000000001"
    result = worker.tasks[CHECK_MAILBOX].apply((mailbox_id, "r"))
    assert result.state == "SUCCESS"
    assert f"check failed, mailbox={mailbox_id}: RuntimeError" in caplog.text
    assert "secret values" not in caplog.text


def test_due_selection_uses_the_scheduler_interval(
    db: Session, sessions: sessionmaker[Session], config: Settings, member: Account, admin: Account
) -> None:
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    now = datetime.now(UTC)
    run_once(sessions, Sent(), config.model_copy(update={"mailbox_check_seconds": 600}), now=now)
    db.expire_all()
    next_check = db.scalar(select(Mailbox.next_check_at).where(Mailbox.id == mailbox.id))
    assert next_check == now + timedelta(seconds=600)


STOPPED = "Reading stopped before it finished. Try again."


def stalled_invoice(db: Session, member: Account, status: str, started: datetime) -> Invoice:
    invoice = Invoice(
        organization_id=member.organization_id,
        uploaded_by=member.user_id,
        file_name="stuck.pdf",
        search_text="stuck.pdf",
        file_size=10,
        status=status,
        queued_at=started,
        checking_at=started,
        extracting_at=started if status == "extracting" else None,
    )
    db.add(invoice)
    db.commit()
    return invoice


def test_invoices_whose_work_stopped_are_failed_with_a_reason(
    db: Session, sessions: sessionmaker[Session], config: Settings, member: Account
) -> None:
    # BUG-008: a killed or dead-lettered job left its invoice in progress for ever.
    now = datetime.now(UTC)
    long_ago = now - LOST_IN_WORK - timedelta(minutes=1)
    stopped = [
        stalled_invoice(db, member, "checking", long_ago),
        stalled_invoice(db, member, "extracting", long_ago),
    ]
    working = stalled_invoice(db, member, "extracting", now - timedelta(minutes=5))

    run_once(sessions, Sent(), config, now=now)

    db.expire_all()
    for invoice in stopped:
        failed = db.get(Invoice, invoice.id)
        assert (failed.status, failed.failure_reason) == ("failed", STOPPED)
        assert failed.can_retry
        [event] = db.scalars(select(AuditEvent).where(AuditEvent.target_id == invoice.id))
        assert (event.action, event.details) == ("invoice.failed", {"reason": STOPPED})
    assert db.get(Invoice, working.id).status == "extracting"
