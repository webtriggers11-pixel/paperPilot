"""Background work: Celery on RabbitMQ (ADR-0008). The API sends jobs, app/worker.py runs them."""

from celery import Celery, bootsteps
from kombu import Exchange, Queue

from app.core.config import Settings

INTAKE = "invoice.intake"
EXTRACTION = "invoice.extraction"
DEAD = "invoice.dead"
# Gmail connector checks (ADR-0021), sent by app/mail_scheduler.py.
MAIL_CHECK = "mail.check"

CHECK_INVOICE = "invoices.check"
EXTRACT_INVOICE = "invoices.extract"
CHECK_MAILBOX = "mailboxes.check"

# Delayed retries on quorum queues need a topic exchange.
_exchange = Exchange("invoice", type="topic")


def _work_queue(name: str) -> Queue:
    return Queue(
        name,
        _exchange,
        routing_key=name,
        queue_arguments={
            "x-queue-type": "quorum",
            "x-dead-letter-exchange": "",
            "x-dead-letter-routing-key": DEAD,
            # A job that keeps killing its worker is set aside instead of looping.
            "x-delivery-limit": 5,
        },
    )


class _DeclareDeadQueue(bootsteps.StartStopStep):
    """RabbitMQ drops dead letters when their queue does not exist, so workers create it."""

    requires = ("celery.worker.consumer.connection:Connection",)

    def start(self, consumer) -> None:
        with consumer.app.connection_for_write() as connection:
            Queue(DEAD, queue_arguments={"x-queue-type": "quorum"})(
                connection.default_channel
            ).declare()


def create_queue(settings: Settings) -> Celery:
    queue = Celery(
        "paperpilot",
        broker=settings.rabbitmq_url.get_secret_value(),
        set_as_current=False,
    )
    queue.conf.update(
        task_queues=[_work_queue(INTAKE), _work_queue(EXTRACTION), _work_queue(MAIL_CHECK)],
        task_default_queue=INTAKE,
        task_routes={
            CHECK_INVOICE: {"queue": INTAKE},
            EXTRACT_INVOICE: {"queue": EXTRACTION},
            CHECK_MAILBOX: {"queue": MAIL_CHECK},
        },
        task_serializer="json",
        accept_content=["json"],
        # Results are in PostgreSQL.
        task_ignore_result=True,
        # A job leaves the queue only when it is finished, so a crash returns it.
        task_acks_late=True,
        task_reject_on_worker_lost=True,
        worker_prefetch_multiplier=1,
        # Raises inside the job, which then counts as a temporary failure. A read may make two
        # calls of up to 120 s each (ADR-0020), then save.
        task_soft_time_limit=300,
        task_time_limit=330,
        # Not acknowledged when it fails outside our handling or is killed at the hard limit: a
        # killed job runs again, up to the delivery limit, then is dead-lettered (ADR-0023).
        task_acks_on_failure_or_timeout=False,
        broker_transport_options={"confirm_publish": True},
        broker_connection_timeout=3,
        broker_connection_retry_on_startup=True,
        task_publish_retry_policy={"max_retries": 2, "interval_start": 0, "interval_step": 0.3},
        # Remote control needs temporary queues, which RabbitMQ 4 refuses.
        worker_enable_remote_control=False,
        worker_hijack_root_logger=False,
    )
    queue.steps["consumer"].add(_DeclareDeadQueue)
    return queue
