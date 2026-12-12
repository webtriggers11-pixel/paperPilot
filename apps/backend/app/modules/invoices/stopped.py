"""Jobs RabbitMQ gave up on: their invoices are failed with a reason (BUG-008, ADR-0023).

A job lands in `invoice.dead` when it kept killing its worker, kept hitting the hard time limit
(RabbitMQ's delivery limit), failed outside our own handling, or was given up by the worker,
which then failed the invoice itself. The scheduler drains the queue every run: an invoice still
waiting for exactly that step and attempt is failed, so the client can try again. Anything else
(already failed, retried since, a mail check, an unreadable message) is only taken off the queue.
"""

from collections.abc import Callable, Iterable, Iterator
from typing import Any, Protocol
from uuid import UUID, uuid4

from celery import Celery
from kombu import Queue
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.queue import CHECK_INVOICE, DEAD, EXTRACT_INVOICE
from app.modules.audit import log
from app.modules.invoices.models import STOPPED, Invoice

# At most this many per run; the rest wait for the next run.
BATCH = 200


class DeadLetter(Protocol):
    @property
    def task(self) -> str | None: ...

    @property
    def args(self) -> Any: ...

    def ack(self) -> None: ...


type DeadLetters = Callable[[], Iterable[DeadLetter]]


def fail_dead_letters(sessions: sessionmaker[Session], letters: Iterable[DeadLetter]) -> int:
    """Fails the invoices of dead-lettered jobs. Returns how many. A letter is taken off the
    queue only once it is handled; on an error the rest stay for the next run."""
    failed = 0
    request_id = uuid4().hex
    for letter in letters:
        job = _invoice_job(letter)
        if job is not None:
            with sessions.begin() as db:
                failed += _fail(db, request_id, *job)
        letter.ack()
    return failed


def _invoice_job(letter: DeadLetter) -> tuple[UUID, int] | None:
    if letter.task not in (CHECK_INVOICE, EXTRACT_INVOICE):
        return None
    try:
        invoice_id, attempt, _ = letter.args
        return UUID(invoice_id), int(attempt)
    except (TypeError, ValueError):
        return None


def _fail(db: Session, request_id: str, invoice_id: UUID, attempt: int) -> int:
    invoice = db.scalar(
        select(Invoice)
        .where(
            Invoice.id == invoice_id,
            Invoice.attempt == attempt,
            Invoice.status.in_(("queued", "checking", "extracting")),
        )
        .with_for_update()
    )
    if invoice is None:
        return 0
    invoice.fail(STOPPED)
    log.record(
        db,
        request_id,
        "invoice.failed",
        actor_id=None,
        organization_id=invoice.organization_id,
        target_id=invoice.id,
        reason=STOPPED,
    )
    return 1


class _Letter:
    def __init__(self, message: Any) -> None:
        self._message = message
        self.task: str | None = (message.headers or {}).get("task")
        try:
            # Celery's message body: [args, kwargs, options].
            self.args = message.decode()[0]
        except Exception:
            self.args = None

    def ack(self) -> None:
        self._message.ack()


def read_dead_letters(queue: Celery) -> Iterator[DeadLetter]:
    """Up to BATCH messages from `invoice.dead`, each acknowledged only by its handler."""
    with queue.connection_for_read() as connection:
        dead = Queue(DEAD, queue_arguments={"x-queue-type": "quorum"})(connection.default_channel)
        dead.declare()
        for _ in range(BATCH):
            message = dead.get(no_ack=False)
            if message is None:
                return
            yield _Letter(message)
