"""Background worker: `python -m app.worker invoice.intake --concurrency 2` (ADR-0008).

`python -m app.worker mail.check --concurrency 2` runs the Gmail connector checks (ADR-0021).
"""

import logging
import random
import sys
from collections.abc import Callable
from uuid import UUID

from celery import Celery, Task
from celery.exceptions import Reject, SoftTimeLimitExceeded
from kombu.exceptions import OperationalError as QueueError
from sqlalchemy import create_engine
from sqlalchemy.exc import OperationalError as DatabaseError
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401 - foreign keys need every table
from app.core.config import Settings
from app.core.queue import (
    CHECK_INVOICE,
    CHECK_MAILBOX,
    DEAD,
    EXTRACT_INVOICE,
    MAIL_CHECK,
    create_queue,
)
from app.core.storage import FileStorage
from app.modules.invoices.errors import PermanentError, TemporaryError
from app.modules.invoices.extraction import GeminiExtractor
from app.modules.invoices.ocr import Ocr
from app.modules.invoices.processing import Job, Processor
from app.modules.mailboxes.importer import Importer, create_importer

logger = logging.getLogger(__name__)

MAX_RETRIES = 4
UNEXPECTED = "Something went wrong on our side. Please try again."
# A check stops taking messages after 480 s; both limits stay under its 10-minute lease.
MAIL_SOFT_TIME_LIMIT = 540
MAIL_TIME_LIMIT = 570


def create_processor(settings: Settings) -> Processor:
    engine = create_engine(settings.database_url.get_secret_value(), pool_pre_ping=True)
    return Processor(
        sessionmaker(engine, expire_on_commit=False),
        FileStorage(settings.storage_dir),
        GeminiExtractor(settings),
        Ocr(settings.ocr_languages, settings.ocr_timeout_seconds),
    )


def create_worker(
    settings: Settings, processor: Processor, importer: Importer | None = None
) -> Celery:
    worker = create_queue(settings)

    def check(job: Job) -> None:
        if processor.check(job):
            worker.send_task(EXTRACT_INVOICE, (str(job.invoice_id), job.attempt, job.request_id))

    for name, step in ((CHECK_INVOICE, check), (EXTRACT_INVOICE, processor.extract)):
        worker.task(
            _task(step, processor), name=name, bind=True, shared=False, max_retries=MAX_RETRIES
        )
    if importer is not None:
        # No Celery retries: the next scheduled check is the retry.
        worker.task(
            _mail_task(importer, worker),
            name=CHECK_MAILBOX,
            bind=True,
            shared=False,
            max_retries=0,
            soft_time_limit=MAIL_SOFT_TIME_LIMIT,
            time_limit=MAIL_TIME_LIMIT,
        )
    return worker


def _mail_task(importer: Importer, worker: Celery) -> Callable[..., None]:
    def run(task: Task, mailbox_id: str, request_id: str) -> None:
        logger.info("%s mailbox=%s request_id=%s", task.name, mailbox_id, request_id)
        try:
            importer.check(UUID(mailbox_id), request_id, worker)
        except Exception as error:
            # The importer recorded the failure and released its lease. The type only: the text
            # of a database error can hold the values of its statement.
            logger.error("check failed, mailbox=%s: %s", mailbox_id, type(error).__name__)

    return run


def _task(step: Callable[[Job], None], processor: Processor) -> Callable[..., None]:
    def run(task: Task, invoice_id: str, attempt: int, request_id: str) -> None:
        try:
            job = Job(UUID(invoice_id), int(attempt), str(request_id))
        except (TypeError, ValueError) as error:
            logger.error("malformed %s job moved to %s", task.name, DEAD)
            raise Reject(type(error).__name__, requeue=False) from None
        logger.info(
            "%s invoice=%s try=%s request_id=%s",
            task.name,
            invoice_id,
            task.request.retries + 1,
            request_id,
        )
        try:
            step(job)
        except PermanentError as error:
            processor.fail(job, str(error), error.spent)
        except (TemporaryError, DatabaseError, QueueError, SoftTimeLimitExceeded) as error:
            logger.warning("temporary failure, invoice=%s: %s", invoice_id, type(error).__name__)
            if isinstance(error, TemporaryError):
                try:
                    processor.keep(job, error.spent, latest=True)  # billed, tried again
                except Exception as lost:
                    # The retry or the dead-letter queue below matters more than the spend.
                    logger.error(
                        "could not keep spend, invoice=%s: %s", invoice_id, type(lost).__name__
                    )
            if task.request.retries < MAX_RETRIES:
                raise task.retry(exc=error, countdown=_delay(task.request.retries)) from error
            reason = str(error) if isinstance(error, TemporaryError) else UNEXPECTED
            _give_up(processor, job, reason, error)
        except Exception as error:
            logger.exception("unexpected failure, invoice=%s request_id=%s", invoice_id, request_id)
            _give_up(processor, job, UNEXPECTED, error)

    return run


def _give_up(processor: Processor, job: Job, reason: str, error: Exception) -> None:
    """Fails the invoice and moves the message to the dead-letter queue."""
    logger.error("invoice=%s moved to %s", job.invoice_id, DEAD)
    try:
        processor.fail(job, reason)
    finally:
        raise Reject(type(error).__name__, requeue=False)


def _delay(retries: int) -> int:
    """About 10, 20, 40 and 80 seconds, spread out so that failed jobs do not return together."""
    longest = 10 * 2**retries
    return random.randint(longest // 2, longest)  # noqa: S311 - not used for security


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    queue, *options = sys.argv[1:]
    settings = Settings()
    importer = create_importer(settings) if queue == MAIL_CHECK else None
    create_worker(settings, create_processor(settings), importer).worker_main(
        [
            "worker",
            "--queues",
            queue,
            "--loglevel",
            "INFO",
            # These need temporary queues, which RabbitMQ 4 refuses.
            "--without-gossip",
            "--without-mingle",
            "--without-heartbeat",
            *options,
        ]
    )
