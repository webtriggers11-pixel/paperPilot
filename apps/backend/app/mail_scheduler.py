"""Sends the Gmail connector checks: `python -m app.mail_scheduler` (AC9, ADR-0021).

Each run first drains the dead-letter queue, failing the invoices of jobs RabbitMQ gave up on
(BUG-008, ADR-0023).

Every PAPERPILOT_MAILBOX_CHECK_SECONDS it moves the due active connectors of active organizations
forward and sends one `mailboxes.check` job each to the `mail.check` queue. Any number of copies
may run: the rows are claimed with SKIP LOCKED, and the check's own lease stops overlaps. A
database or RabbitMQ outage is logged and the loop carries on; connectors whose job was not sent
are due again at their next time.
"""

import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from kombu.exceptions import OperationalError as QueueError
from sqlalchemy import create_engine, select, update
from sqlalchemy.orm import Session, sessionmaker

import app.models  # noqa: F401 - foreign keys need every table
from app.core.config import Settings
from app.core.queue import CHECK_MAILBOX, create_queue
from app.modules.invoices.intake import TaskSender
from app.modules.invoices.stopped import DeadLetters, fail_dead_letters, read_dead_letters
from app.modules.mailboxes.models import ACTIVE, Mailbox
from app.modules.organizations.models import Organization

logger = logging.getLogger(__name__)

# A check moves its next time to its own start plus the interval, a moment after this run:
# without the slack it would only be found due one run later.
DUE_SLACK = timedelta(seconds=10)


def run_once(
    sessions: sessionmaker[Session],
    queue: TaskSender,
    settings: Settings,
    now: datetime | None = None,
    dead_letters: DeadLetters | None = None,
) -> list[UUID]:
    """Drains the dead-letter queue, claims the due connectors, then sends their checks.

    Returns the IDs of the connectors whose checks were sent.
    """
    now = now or datetime.now(UTC)
    if dead_letters is not None:
        try:
            if failed := fail_dead_letters(sessions, dead_letters()):
                logger.warning("failed %s invoices whose jobs were dead-lettered", failed)
        except Exception as error:
            # The type only, as below; the letters stay queued and the connectors are checked.
            logger.warning("dead-letter drain failed: %s", type(error).__name__)
    due = (
        select(Mailbox.id)
        .join(Organization, Organization.id == Mailbox.organization_id)
        .where(
            Organization.status == "active",
            Mailbox.status == ACTIVE,
            Mailbox.next_check_at <= now + DUE_SLACK,
            Mailbox.checking_until.is_(None) | (Mailbox.checking_until < now),
        )
        .with_for_update(of=Mailbox, skip_locked=True)
    )
    with sessions.begin() as db:
        claimed = list(
            db.scalars(
                update(Mailbox)
                .where(Mailbox.id.in_(due.scalar_subquery()))
                .values(next_check_at=now + timedelta(seconds=settings.mailbox_check_seconds))
                .returning(Mailbox.id)
                .execution_options(synchronize_session=False)
            )
        )
    request_id = uuid4().hex
    sent: list[UUID] = []
    for mailbox_id in claimed:
        try:
            queue.send_task(CHECK_MAILBOX, (str(mailbox_id), request_id))
        except QueueError as error:
            # The rest would wait for the same timeout; all are due again at their next time.
            logger.error(
                "could not send %s checks: %s", len(claimed) - len(sent), type(error).__name__
            )
            break
        sent.append(mailbox_id)
    if claimed:
        logger.info("sent %s mailbox checks request_id=%s", len(sent), request_id)
    return sent


def run(
    sessions: sessionmaker[Session],
    queue: TaskSender,
    settings: Settings,
    sleep: Callable[[float], None] = time.sleep,
    runs: int | None = None,
    dead_letters: DeadLetters | None = None,
) -> None:
    """The loop. `runs` limits it for tests; the service runs until it is stopped."""
    done = 0
    while runs is None or done < runs:
        try:
            run_once(sessions, queue, settings, dead_letters=dead_letters)
        except Exception as error:
            # The type only: a database error's text can hold its connection details.
            logger.warning("mail scheduler run failed: %s", type(error).__name__)
        done += 1
        sleep(settings.mailbox_check_seconds)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    settings = Settings()
    engine = create_engine(settings.database_url.get_secret_value(), pool_pre_ping=True)
    logger.info("mail scheduler started, every %s s", settings.mailbox_check_seconds)
    queue = create_queue(settings)
    run(
        sessionmaker(engine, expire_on_commit=False),
        queue,
        settings,
        dead_letters=lambda: read_dead_letters(queue),
    )
