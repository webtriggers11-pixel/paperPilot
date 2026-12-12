"""Invoices whose work stopped: their job was killed, dead-lettered by RabbitMQ or lost (BUG-008).

The scheduler runs this every few minutes. An invoice still checking or extracting long after
every try of its step would have ended is failed with a reason, so the client can try again.
A job that does come back later finds the invoice failed and does nothing (processing.py).
"""

from datetime import datetime
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.modules.audit import log
from app.modules.invoices.models import LOST_IN_WORK, STOPPED, Invoice

# At most this many per run; the rest are failed by the next runs.
BATCH = 200


def fail_stopped(sessions: sessionmaker[Session], now: datetime) -> int:
    """Fails the invoices whose work stopped. Returns how many."""
    last_step = func.coalesce(Invoice.extracting_at, Invoice.checking_at, Invoice.queued_at)
    request_id = uuid4().hex
    with sessions.begin() as db:
        stopped = db.scalars(
            select(Invoice)
            .where(Invoice.status.in_(("checking", "extracting")), last_step < now - LOST_IN_WORK)
            .order_by(last_step)
            .limit(BATCH)
            .with_for_update(skip_locked=True)
        ).all()
        for invoice in stopped:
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
    return len(stopped)
