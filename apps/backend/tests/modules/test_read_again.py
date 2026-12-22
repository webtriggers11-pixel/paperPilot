"""Read again from end to end: upload, read, edit, read again, with a real database and the
real worker. Only RabbitMQ and Google are replaced (FEAT-010 AC20, AC6; ADR-0025, ADR-0019)."""

from collections.abc import Callable
from pathlib import Path
from typing import Any
from uuid import UUID

import httpx2
import pytest
from celery import Celery
from fastapi import FastAPI
from fastapi.testclient import TestClient
from kombu.exceptions import OperationalError
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.storage import FileStorage
from app.models import AuditEvent, Invoice, InvoiceEdit
from app.modules.invoices.extraction import GeminiExtractor
from app.modules.invoices.processing import Processor
from app.worker import create_worker
from tests.conftest import REDIS, Account, MakeMember, settings, sign_in
from tests.modules.test_invoices import INVOICES, KEY, FakeGemini, Queue, get, uploaded

# The first read: a number, a date and one line.
FIRST = "\n".join(
    [
        "FIELDS",
        "no\tINV-1",
        "date\t2026-11-30",
        "COLUMNS",
        "desc\thsn\tAmount (₹)",
        "LINES",
        "Paper\t4802\t10.00",
    ]
)
# The second read says something else everywhere: another number, date and two other lines.
SECOND = "\n".join(
    [
        "FIELDS",
        "no\tINV-2",
        "date\t2026-12-01",
        "COLUMNS",
        "desc\thsn\tAmount (₹)",
        "LINES",
        "Ink\t3215\t5.00",
        "Pens\t9608\t6.00",
    ]
)
# What one answer of FakeGemini costs at the default model's prices (ADR-0019).
ONE_READ = (100 * 1.50 + 42 * 7.50) / 1_000_000


@pytest.fixture
def gemini() -> FakeGemini:
    gemini = FakeGemini()
    gemini.answers = [FakeGemini.completed(FIRST)]
    return gemini


@pytest.fixture
def make_worker(
    db: Session, database_url: str, tmp_path: Path, gemini: FakeGemini
) -> Callable[[], Celery]:
    def make() -> Celery:
        config = settings(database_url, REDIS, tmp_path).model_copy(
            update={"gemini_api_key": SecretStr(KEY)}
        )
        processor = Processor(
            sessionmaker(db.get_bind(), expire_on_commit=False),
            FileStorage(tmp_path),
            GeminiExtractor(config, httpx2.Client(transport=httpx2.MockTransport(gemini))),
        )
        return create_worker(config, processor)

    return make


@pytest.fixture
def queue(app: FastAPI, make_worker: Callable[[], Celery]) -> Queue:
    queue = Queue()
    queue.worker = make_worker()
    queue.worker.send_task = queue.send_task
    app.state.queue = queue
    return queue


@pytest.fixture
def member(client: TestClient, make_member: MakeMember) -> Account:
    member = make_member()
    sign_in(client, "client", member)
    return member


# The edits a reviewer makes before asking for a new read.
EDITS: list[dict[str, Any]] = [
    {"op": "set_field", "key": "invoice_number", "value": "EDITED-1"},
    {"op": "add_field", "key": "vendor_code", "label": "Vendor code", "value": "V-77",
     "page": None, "box": None},
    {"op": "add_column", "key": "batch", "label": "Batch", "after": "hsn_code"},
    {"op": "set_cell", "row": 0, "column": "batch", "value": "B7"},
    # A row of the reviewer's own, above the AI's row.
    {"op": "add_row", "after": None,
     "values": {"description": "Freight", "batch": "B9", "amount": "2.00"}},
]  # fmt: skip


def read_and_edit(client: TestClient, queue: Queue) -> dict:
    """An invoice read once and reviewed: its result after the edits."""
    invoice = uploaded(client)
    queue.run_all()
    assert get(client, invoice)["status"] == "done"
    response = client.patch(f"{INVOICES}/{invoice['id']}/result", json={"version": 1, "ops": EDITS})
    assert response.status_code == 200, response.text
    return {"id": invoice["id"], "result": response.json()}


def read_again(client: TestClient, invoice: dict) -> None:
    response = client.post(f"{INVOICES}/{invoice['id']}/read-again")
    assert response.status_code == 202, response.text


def fields(side: dict) -> dict[str, tuple[Any, ...]]:
    return {f["key"]: (f["value"], f["source"], f["is_edited"]) for f in side["fields"]}


def rows(side: dict) -> list[tuple[Any, ...]]:
    return [
        (line["values"].get("description"), line["values"].get("batch"), line["source"])
        for line in side["line_items"]
    ]


def check_merged(result: dict, before: dict) -> None:
    """The new read, with the reviewer's edits kept by key (Q4b, plan note 9)."""
    prediction, moderated = result["prediction"], result["moderated"]
    # The prediction is the new read, whatever was edited.
    assert {f["key"]: f["value"] for f in prediction["fields"]} == {
        "invoice_number": "INV-2",
        "invoice_date": "2026-12-01",
    }
    assert [line["values"]["description"] for line in prediction["line_items"]] == ["Ink", "Pens"]
    assert [c["key"] for c in prediction["line_item_columns"]] == [
        "description",
        "hsn_code",
        "amount",
    ]

    # The edited and added fields are the reviewer's; the unedited one is the new read's.
    seen = fields(moderated)
    assert seen["invoice_number"] == ("EDITED-1", "ai", True)
    assert seen["vendor_code"] == ("V-77", "user", True)
    assert seen["invoice_date"] == ("2026-12-01", "ai", False)
    # The user column stays after the column it followed.
    assert [c["key"] for c in moderated["line_item_columns"]] == [
        "description",
        "hsn_code",
        "batch",
        "amount",
    ]
    # AI rows are the new read's; the user column's value on the AI row is copied by the AI
    # row's position, never from the reviewer's own row; the reviewer's row comes after.
    assert rows(moderated) == [
        ("Ink", "B7", "ai"),
        ("Pens", None, "ai"),
        ("Freight", "B9", "user"),
    ]
    assert result["version"] > before["version"]
    assert result["version"] == before["version"] + 1
    # The last person to edit is still named.
    assert result["metadata"]["edited_by"] == before["metadata"]["edited_by"]


def test_read_again_merges_the_edits_into_the_new_read(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini, db: Session
) -> None:
    invoice = read_and_edit(client, queue)
    before = invoice["result"]
    assert before["version"] == 2
    gemini.answers = [FakeGemini.completed(SECOND)]

    # While the AI service reads again, the result cannot be edited.
    during: list[int] = []
    gemini.meanwhile = lambda: during.append(
        client.patch(
            f"{INVOICES}/{invoice['id']}/result",
            json={"version": 2, "ops": [EDITS[0]]},
        ).status_code
    )
    read_again(client, invoice)
    queued = client.patch(f"{INVOICES}/{invoice['id']}/result", json={"version": 2, "ops": EDITS})
    assert queued.status_code == 409
    queue.run_all()
    assert during == [409]

    seen = get(client, invoice)
    assert seen["status"] == "done"
    check_merged(seen["result"], before)

    # AC6: the AI's reading of the first read was never changed by the edits; it is in the
    # history row of the Read again, which keeps the version it replaced.
    last = db.scalars(
        select(InvoiceEdit)
        .where(InvoiceEdit.invoice_id == UUID(invoice["id"]))
        .order_by(InvoiceEdit.id.desc())
    ).first()
    assert last is not None
    assert (last.path, last.version, last.after) == ("prediction", 2, None)
    assert last.before == before["prediction"]
    assert [line["values"]["description"] for line in last.before["line_items"]] == ["Paper"]

    # Both reads were billed, and both are on the invoice (ADR-0019, BUG-006).
    assert seen["cost_usd"] == pytest.approx(2 * ONE_READ)
    row = db.get(Invoice, UUID(invoice["id"]))
    assert row is not None
    assert (row.input_tokens, row.output_tokens) == (200, 84)
    actions = db.scalars(
        select(AuditEvent.action).where(AuditEvent.target_id == UUID(invoice["id"]))
    ).all()
    assert "invoice.read_again" in actions

    # The merged result can be edited again, at its new version.
    again = client.patch(
        f"{INVOICES}/{invoice['id']}/result",
        json={"version": seen["result"]["version"], "ops": [EDITS[0]]},
    )
    assert again.status_code == 200, again.text


def test_a_failed_read_again_keeps_the_result_and_try_again_merges_the_edits(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini, db: Session
) -> None:
    invoice = read_and_edit(client, queue)
    before = invoice["result"]
    # Refused for good: the invoice fails at once.
    gemini.answers = [httpx2.Response(400, json={"error": {}}), FakeGemini.completed(SECOND)]

    read_again(client, invoice)
    queue.run_all()

    failed = get(client, invoice)
    assert failed["status"] == "failed"
    assert failed["can_retry"] is True
    assert failed["result"] == before
    stored = db.get(Invoice, UUID(invoice["id"]))
    assert stored is not None and stored.result == before
    # The earlier result can still be corrected (BUG-013); a new read is asked for by Try again.
    correction = {"op": "set_field", "key": "invoice_number", "value": "EDITED-1"}
    edit = client.patch(
        f"{INVOICES}/{invoice['id']}/result", json={"version": 2, "ops": [correction]}
    )
    assert edit.status_code == 200, edit.text
    before = edit.json()
    assert before["version"] == 3
    assert get(client, invoice)["status"] == "failed"
    assert client.post(f"{INVOICES}/{invoice['id']}/read-again").status_code == 409

    retried = client.post(f"{INVOICES}/{invoice['id']}/retry")
    assert retried.status_code == 202, retried.text
    queue.run_all()

    done = get(client, invoice)
    assert done["status"] == "done"
    check_merged(done["result"], before)
    history = db.scalars(
        select(InvoiceEdit.path).where(InvoiceEdit.invoice_id == UUID(invoice["id"]))
    ).all()
    assert history.count("prediction") == 1


def test_a_read_again_that_never_reached_the_queue_leaves_the_result_editable(
    client: TestClient, member: Account, queue: Queue
) -> None:
    """BUG-013: the page count stays too, or an edit naming a page would be refused."""
    invoice = read_and_edit(client, queue)

    def down(*_: object, **__: object) -> None:
        raise OperationalError("no broker")

    queue.send_task = down  # type: ignore[method-assign]
    assert client.post(f"{INVOICES}/{invoice['id']}/read-again").status_code == 503
    assert get(client, invoice)["status"] == "failed"
    on_page_1 = {"op": "set_field", "key": "invoice_number", "value": "EDITED-2", "page": 1}
    edit = client.patch(
        f"{INVOICES}/{invoice['id']}/result", json={"version": 2, "ops": [on_page_1]}
    )
    assert edit.status_code == 200, edit.text


def test_a_failed_invoice_without_a_result_cannot_be_edited(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini
) -> None:
    gemini.answers = [httpx2.Response(400, json={"error": {}})]
    invoice = uploaded(client)
    queue.run_all()
    assert get(client, invoice)["status"] == "failed"
    edit = client.patch(f"{INVOICES}/{invoice['id']}/result", json={"version": 1, "ops": EDITS})
    assert edit.status_code == 409
