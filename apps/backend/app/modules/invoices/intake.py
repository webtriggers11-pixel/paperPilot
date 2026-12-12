"""How a PDF becomes an invoice, shared by the upload endpoint and the Gmail importer (AC10)."""

from typing import Protocol
from uuid import UUID

from app.core.queue import CHECK_INVOICE

MAX_FILE_SIZE = 10 * 1024 * 1024
# How much of the start of a file is_pdf looks at.
HEAD_SIZE = 1024
QUEUE_FAILED = "The invoice could not be queued. Please try again."


class TaskSender(Protocol):
    def send_task(self, name: str, args: tuple) -> object: ...


def is_pdf(head: bytes) -> bool:
    """The content decides, not the name or type the sender claims."""
    return b"%PDF-" in head[:HEAD_SIZE]


def clean_name(name: str | None, limit: int = 200) -> str:
    """Only for showing: files are stored under the invoice ID, so a name is never a path."""
    last_part = (name or "").replace("\\", "/").rsplit("/", 1)[-1]
    return "".join(c for c in last_part if c.isprintable()).strip()[:limit] or "invoice.pdf"


def send_check(queue: TaskSender, invoice_id: UUID, attempt: int, request_id: str) -> None:
    """Queues a saved, committed invoice for its first step. Blocking: Celery has no async client.

    Raises kombu's OperationalError when RabbitMQ cannot be reached. The caller then re-reads the
    invoice and, if it is still queued, fails it with QUEUE_FAILED.
    """
    queue.send_task(CHECK_INVOICE, (str(invoice_id), attempt, request_id))
