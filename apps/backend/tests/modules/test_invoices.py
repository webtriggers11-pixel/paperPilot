"""Upload to result, with a real database. Only RabbitMQ and Google are replaced:
jobs are recorded and run in the test, and the real Gemini SDK talks to `FakeGemini`."""

import io
import json
import os
import stat
from base64 import b64decode
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

import httpx2
import pytest
from celery import Celery
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr
from pypdf import PdfWriter
from sqlalchemy import event, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session, sessionmaker

from app.core.queue import CHECK_INVOICE, EXTRACT_INVOICE, create_queue
from app.core.storage import FileStorage
from app.models import AuditEvent, Invoice, Prompt
from app.modules.invoices.extraction import GeminiExtractor
from app.modules.invoices.processing import Processor
from app.worker import MAX_RETRIES, create_worker
from tests.conftest import REDIS, Account, MakeMember, new_browser, settings, sign_in
from tests.modules.google_fake import make_mailbox

INVOICES = "/api/v1/client/invoices"
KEY = "test-gemini-key"
# What Gemini writes: plain text, tab-separated, codes for the usual names. Our code builds
# EXTRACTION from it.
ANSWER = "\n".join(
    [
        "FIELDS",
        "no\tINV-1",
        "note\t",
        "COLUMNS",
        "desc\thsn\tqty\tgst\tAmount (₹)",
        "LINES",
        "Paper\\nA4, 75 GSM\t4802\t2\t\t10.00",
    ]
)
EXTRACTION = {
    "fields": [
        {
            "key": "invoice_number",
            "label": "Invoice number",
            "value": "INV-1",
            "confidence": None,
            "check": False,
            "reason": "",
        }
    ],
    "line_item_columns": [
        {"key": "description", "label": "Description"},
        {"key": "hsn_code", "label": "HSN/SAC"},
        {"key": "quantity", "label": "Quantity"},
        {"key": "tax_rate", "label": "GST rate"},
        {"key": "amount", "label": "Amount (₹)"},
    ],
    "line_items": [
        {"description": "Paper\nA4, 75 GSM", "hsn_code": "4802", "quantity": "2", "amount": "10.00"}
    ],
}
# How the API answers EXTRACTION (ADR-0025): the AI's reading, and the reviewed copy nobody has
# reviewed yet. A blank PDF has no text, so no value is found on a page.
PREDICTION = {
    "fields": [{**field, "page": None} for field in EXTRACTION["fields"]],
    "line_item_columns": EXTRACTION["line_item_columns"],
    "line_items": [{"page": None, "values": line} for line in EXTRACTION["line_items"]],
}
UNREVIEWED = {"is_edited": False, "source": "ai"}
MODERATED = {
    "fields": [
        {**field, "box": None, "is_editable": True, **UNREVIEWED} for field in PREDICTION["fields"]
    ],
    "line_item_columns": [{**column, **UNREVIEWED} for column in PREDICTION["line_item_columns"]],
    "line_items": [{**line, **UNREVIEWED} for line in PREDICTION["line_items"]],
}
SIDES = (PREDICTION, MODERATED)


def sides(result: dict) -> tuple[dict, dict]:
    return result["prediction"], result["moderated"]


def pdf(pages: int = 1, password: str | None = None) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(200, 200)
    if password:
        writer.encrypt(password)
    content = BytesIO()
    writer.write(content)
    return content.getvalue()


class FakeGemini:
    """Answers with each given response in turn, repeating the last one."""

    def __init__(self) -> None:
        self.requests: list[httpx2.Request] = []
        self.answers: list[httpx2.Response | Exception] = [self.completed(ANSWER)]
        # Runs once, before the next answer is given: what happens while the AI service reads.
        self.meanwhile: Callable[[], None] | None = None

    @staticmethod
    def completed(value: object, status: str = "completed") -> httpx2.Response:
        text = value if isinstance(value, str) else json.dumps(value)
        output = {"type": "model_output", "content": [{"type": "text", "text": text}]}
        usage = {"total_input_tokens": 100, "total_output_tokens": 40, "total_thought_tokens": 2}
        return httpx2.Response(200, json={"status": status, "steps": [output], "usage": usage})

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        if self.meanwhile is not None:
            meanwhile, self.meanwhile = self.meanwhile, None
            meanwhile()
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer


class Queue:
    """Stands in for RabbitMQ: keeps the jobs until the test runs them."""

    def __init__(self) -> None:
        self.jobs: list[tuple[str, tuple]] = []
        self.dead = 0
        self.worker: Celery

    def send_task(self, name: str, args: tuple) -> None:
        json.dumps(args)  # RabbitMQ carries JSON
        self.jobs.append((name, args))

    def run(self, job: tuple[str, tuple]) -> None:
        name, args = job
        self.dead += self.worker.tasks[name].apply(args).state == "REJECTED"

    def run_all(self) -> None:
        while self.jobs:
            self.run(self.jobs.pop(0))


@pytest.fixture
def gemini() -> FakeGemini:
    return FakeGemini()


@pytest.fixture
def make_worker(
    db: Session, database_url: str, tmp_path: Path, gemini: FakeGemini
) -> Callable[[str | None], Celery]:
    def make(key: str | None, **changes: object) -> Celery:
        config = settings(database_url, REDIS, tmp_path).model_copy(
            update={"gemini_api_key": None if key is None else SecretStr(key), **changes}
        )
        processor = Processor(
            sessionmaker(db.get_bind(), expire_on_commit=False),
            FileStorage(tmp_path),
            GeminiExtractor(config, httpx2.Client(transport=httpx2.MockTransport(gemini))),
        )
        return create_worker(config, processor)

    return make


@pytest.fixture
def queue(app: FastAPI, make_worker: Callable[[str | None], Celery]) -> Queue:
    queue = Queue()
    queue.worker = make_worker(KEY)
    queue.worker.send_task = queue.send_task
    app.state.queue = queue
    return queue


@pytest.fixture
def member(client: TestClient, make_member: MakeMember) -> Account:
    member = make_member()
    sign_in(client, "client", member)
    return member


def upload(client: TestClient, content: bytes | None = None, name: str = "a.pdf"):
    return client.post(INVOICES, files={"file": (name, content or pdf(), "application/pdf")})


def uploaded(client: TestClient, content: bytes | None = None) -> dict:
    response = upload(client, content)
    assert response.status_code == 202, response.text
    return response.json()


def get(client: TestClient, invoice: dict) -> dict:
    return client.get(f"{INVOICES}/{invoice['id']}").json()


def test_required_fields_are_always_in_the_result(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini, db: Session
) -> None:
    db.add(
        Prompt(
            organization_id=member.organization_id,
            version=2,
            body="Read the invoice.",
            header_fields=[
                {"key": "supplier_gstin", "label": "Supplier GSTIN"},
                {"key": "invoice_number", "label": "Invoice no."},
                {"key": "vendor_code", "label": "Vendor code"},
            ],
            line_fields=[
                {"key": "quantity", "label": "Qty"},
                {"key": "discount", "label": "Discount"},
                {"key": "pack_size", "label": "Pack size"},
            ],
            created_by=member.user_id,
        )
    )
    db.commit()

    invoice = uploaded(client)
    queue.run_all()
    result = get(client, invoice)["result"]["prediction"]

    # Not printed: null. Printed: the value, under the organization's label. Then the rest.
    assert [(f["key"], f["label"], f["value"]) for f in result["fields"]] == [
        ("supplier_gstin", "Supplier GSTIN", None),
        ("invoice_number", "Invoice no.", "INV-1"),
        ("vendor_code", "Vendor code", None),
    ]
    assert result["fields"][0]["confidence"] is None
    assert [(c["key"], c["label"]) for c in result["line_item_columns"]] == [
        ("description", "Description"),
        ("hsn_code", "HSN/SAC"),
        ("quantity", "Qty"),
        ("tax_rate", "GST rate"),
        ("amount", "Amount (₹)"),
        ("discount", "Discount"),
        ("pack_size", "Pack size"),
    ]
    assert [line["values"] for line in result["line_items"]] == [
        {**EXTRACTION["line_items"][0], "discount": None, "pack_size": None}
    ]

    # The model learns the names no code stands for, so it can use them, but writes nothing
    # for the missing ones. A key with a code (supplier_gstin is sg) needs no words.
    text = json.loads(gemini.requests[0].content)["input"][0]["content"][1]["text"]
    assert text.startswith("Read the invoice.")
    assert "vendor_code (Vendor code)" in text and "pack_size (Pack size)" in text
    assert "supplier_gstin" not in text and "discount" not in text


def test_an_invoice_from_upload_to_result(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini, db: Session
) -> None:
    db.add(
        Prompt(
            organization_id=member.organization_id,
            version=2,
            body="Only the number.",
            created_by=member.user_id,
        )
    )
    db.commit()

    invoice = uploaded(client, content := pdf(pages=3))
    assert (invoice["status"], invoice["can_retry"], invoice["result"]) == ("queued", False, None)
    assert [name for name, _ in queue.jobs] == [CHECK_INVOICE]

    queue.run(queue.jobs.pop())
    checked = get(client, invoice)
    assert (checked["status"], checked["page_count"]) == ("checking", 3)
    assert [name for name, _ in queue.jobs] == [EXTRACT_INVOICE]

    queue.run_all()
    done = get(client, invoice)
    assert (done["status"], sides(done["result"])) == ("done", SIDES)
    assert (done["prompt_version"], done["model"]) == (2, "gemini-4-hydrogen")
    times = [done[f] for f in ("created_at", "checking_at", "extracting_at", "finished_at")]
    assert times == sorted(times)

    [request] = gemini.requests
    body = json.loads(request.content)
    assert body["store"] is False
    document, prompt = body["input"][0]["content"]
    assert prompt["text"] == "Only the number."

    assert b64decode(document["data"]) == content
    row = db.get(Invoice, UUID(invoice["id"]))
    assert (row.input_tokens, row.output_tokens) == (100, 42)


def test_only_small_pdfs_are_accepted(client: TestClient, member: Account, queue: Queue) -> None:
    too_large = upload(client, b"%PDF-1.7" + b"x" * 10 * 1024 * 1024)
    image = upload(client, b"\x89PNG not a pdf")
    nothing = client.post(INVOICES)

    assert [r.status_code for r in (too_large, image, nothing)] == [413, 415, 422]
    assert client.get(INVOICES).json()["total"] == 0 and queue.jobs == []


def test_the_uploaded_name_is_only_shown(
    client: TestClient, member: Account, queue: Queue, tmp_path: Path
) -> None:
    invoice = upload(client, name="../../etc/passwd.pdf").json()

    assert invoice["file_name"] == "passwd.pdf"
    assert [f.name for f in tmp_path.iterdir()] == [f"{invoice['id']}.pdf"]


@pytest.mark.parametrize(
    ("content", "reason"),
    [
        (b"%PDF-1.7 but then nonsense", "damaged"),
        (pdf(password="secret"), "password"),
        (pdf(pages=31), "31 pages"),
    ],
)
def test_unusable_pdfs_fail_with_a_reason(
    client: TestClient,
    member: Account,
    queue: Queue,
    gemini: FakeGemini,
    content: bytes,
    reason: str,
) -> None:
    invoice = uploaded(client, content)
    queue.run_all()

    failed = get(client, invoice)
    assert failed["status"] == "failed" and reason in failed["failure_reason"]
    assert failed["can_retry"] is True
    assert gemini.requests == [] and queue.dead == 0


@pytest.mark.parametrize(
    "answer",
    [
        httpx2.Response(429, json={"error": {"message": "slow down"}}),
        httpx2.Response(503, json={"error": {"message": "overloaded"}}),
        httpx2.ReadTimeout("too slow"),
        FakeGemini.completed("not in the format"),
        FakeGemini.completed("FIELDS\ntotal\tTotal\t10.00\thigh\t"),
    ],
)
def test_temporary_failures_are_retried(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini, answer: object
) -> None:
    gemini.answers = [answer, answer, FakeGemini.completed(ANSWER)]

    invoice = uploaded(client)
    queue.run_all()

    assert get(client, invoice)["status"] == "done"
    assert len(gemini.requests) == 3 and queue.dead == 0


def test_after_the_last_retry_the_job_goes_to_the_dead_letter_queue(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini
) -> None:
    gemini.answers = [httpx2.Response(503, json={"error": {"message": "overloaded"}})]

    invoice = uploaded(client)
    queue.run_all()

    failed = get(client, invoice)
    assert (failed["status"], failed["failure_reason"]) == ("failed", "The AI service is busy.")
    assert len(gemini.requests) == 1 + MAX_RETRIES and queue.dead == 1


@pytest.mark.parametrize(
    ("answer", "reason"),
    [
        (
            httpx2.Response(400, json={"error": {"details": [{"reason": "API_KEY_INVALID"}]}}),
            "AI extraction is not set up correctly.",
        ),
        (httpx2.Response(400, json={"error": {}}), "The AI service could not use this PDF."),
        (FakeGemini.completed("{", status="incomplete"), "too much content"),
        (FakeGemini.completed("", status="failed"), "could not process"),
        (FakeGemini.completed("FIELDS\nCOLUMNS\nLINES\n"), "No invoice data"),
    ],
)
def test_refusals_fail_at_once(
    client: TestClient,
    member: Account,
    queue: Queue,
    gemini: FakeGemini,
    answer: httpx2.Response,
    reason: str,
) -> None:
    gemini.answers = [answer]

    invoice = uploaded(client)
    queue.run_all()

    failed = get(client, invoice)
    assert failed["status"] == "failed" and reason in failed["failure_reason"]
    assert failed["result"] is None
    assert len(gemini.requests) == 1


@pytest.mark.parametrize("key", [None, ""])
def test_without_a_key_nothing_is_invented(
    client: TestClient,
    member: Account,
    queue: Queue,
    make_worker: Callable[[str | None], Celery],
    key: str | None,
) -> None:
    worker = make_worker(key)
    worker.send_task = queue.send_task
    queue.worker = worker

    invoice = uploaded(client)
    queue.run_all()

    failed = get(client, invoice)
    assert failed["failure_reason"] == "AI extraction is not configured."
    assert failed["result"] is None


def test_an_unexpected_error_fails_the_invoice_and_keeps_the_job(
    client: TestClient, member: Account, queue: Queue, tmp_path: Path
) -> None:
    invoice = uploaded(client)
    (tmp_path / f"{invoice['id']}.pdf").unlink()
    queue.run_all()

    assert get(client, invoice)["failure_reason"].startswith("Something went wrong")
    assert queue.dead == 1
    assert client.get(f"{INVOICES}/{invoice['id']}/file").status_code == 404


def test_a_repeated_job_never_changes_a_finished_invoice(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini
) -> None:
    invoice = uploaded(client)
    check = queue.jobs.pop()
    queue.run(check)
    extraction = queue.jobs.pop()
    queue.run(extraction)
    done = get(client, invoice)

    for job in (check, extraction):
        queue.run(job)

    assert get(client, invoice) == done
    assert len(gemini.requests) == 1 and queue.jobs == []


def test_a_job_interrupted_by_a_crash_is_finished_when_it_returns(
    client: TestClient, member: Account, queue: Queue, db: Session
) -> None:
    for status in ("checking", "extracting"):
        invoice = uploaded(client)
        check = queue.jobs.pop()
        job = check
        if status == "extracting":
            queue.run(check)
            job = queue.jobs.pop()
        db.execute(update(Invoice).where(Invoice.id == UUID(invoice["id"])).values(status=status))
        db.commit()

        queue.run(job)
        queue.run_all()

        assert get(client, invoice)["status"] == "done"


def test_retry_runs_again_and_ignores_the_old_job(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini
) -> None:
    gemini.answers = [httpx2.Response(400, json={"error": {}}), FakeGemini.completed(ANSWER)]
    invoice = uploaded(client)
    old = queue.jobs[0]
    queue.run_all()

    retried = client.post(f"{INVOICES}/{invoice['id']}/retry")
    assert retried.status_code == 202
    assert (retried.json()["status"], retried.json()["failure_reason"]) == ("queued", None)

    queue.run(old)
    assert get(client, invoice)["status"] == "queued"
    queue.run_all()
    assert get(client, invoice)["status"] == "done"
    assert client.post(f"{INVOICES}/{invoice['id']}/retry").status_code == 409


def test_a_lost_invoice_can_be_retried(
    client: TestClient, member: Account, queue: Queue, db: Session
) -> None:
    invoice = uploaded(client)
    retry = f"{INVOICES}/{invoice['id']}/retry"
    assert client.post(retry).status_code == 409

    def age(**values: object) -> None:
        db.execute(update(Invoice).values(**values))
        db.commit()

    long_ago = datetime.now(UTC) - timedelta(hours=1)
    age(queued_at=long_ago)
    assert client.post(retry).status_code == 202
    age(status="extracting", extracting_at=datetime.now(UTC))
    assert client.post(retry).status_code == 409
    age(extracting_at=long_ago)
    assert client.post(retry).status_code == 202


def test_when_rabbitmq_is_down_the_invoice_is_kept_and_can_be_retried(
    client: TestClient, member: Account
) -> None:
    """Without the `queue` fixture: the real client meets a port nobody listens on."""
    assert upload(client).status_code == 503

    [invoice] = client.get(INVOICES).json()["items"]
    assert invoice["status"] == "failed"
    assert get(client, invoice)["can_retry"] is True


def test_other_organizations_see_nothing(
    client: TestClient, member: Account, queue: Queue, make_member: MakeMember
) -> None:
    invoice = uploaded(client)
    stranger = new_browser(client)
    sign_in(stranger, "client", make_member())
    colleague = new_browser(client)
    sign_in(colleague, "client", make_member(member.organization_id))
    url = f"{INVOICES}/{invoice['id']}"

    assert stranger.get(INVOICES).json() == {
        "items": [],
        "next": None,
        "total": 0,
        "total_is_limited": False,
    }
    assert stranger.get("/api/v1/client/summary").json()["total"] == 0
    hidden = [stranger.get(url), stranger.get(f"{url}/file"), stranger.post(f"{url}/retry")]
    assert [r.status_code for r in hidden] == [404, 404, 404]
    assert colleague.get(url).status_code == 200


def test_no_client_endpoint_is_open_to_visitors_or_admins(
    client: TestClient, admin: Account
) -> None:
    def statuses() -> set[int]:
        url = f"{INVOICES}/{uuid4()}"
        calls = [client.get(u) for u in (INVOICES, url, f"{url}/file", "/api/v1/client/summary")]
        return {r.status_code for r in [*calls, client.post(f"{url}/retry"), upload(client)]}

    assert statuses() == {401}
    sign_in(client, "admin", admin)
    assert statuses() == {401}


def test_an_admin_can_open_any_invoice_and_its_pdf(
    client: TestClient, member: Account, admin: Account, queue: Queue, db: Session
) -> None:
    content = pdf()
    invoice = uploaded(client, content)
    queue.run_all()
    admin_url = f"/api/v1/admin/invoices/{invoice['id']}"

    # A client cannot use the admin's door, not even for its own invoice.
    assert {client.get(u).status_code for u in (admin_url, f"{admin_url}/file")} == {401}

    sign_in(client, "admin", admin)
    seen = client.get(admin_url).json()
    assert (seen["status"], sides(seen["result"])) == ("done", SIDES)
    assert seen["organization"]["id"] == str(member.organization_id)
    assert seen["uploaded_by"] and (seen["input_tokens"], seen["output_tokens"]) == (100, 42)
    assert client.get(f"{admin_url}/file").content == content

    unknown = f"/api/v1/admin/invoices/{uuid4()}"
    assert {client.get(u).status_code for u in (unknown, f"{unknown}/file")} == {404}


@pytest.mark.parametrize(
    "answer",
    [
        FakeGemini.completed("FIELDS\nCOLUMNS\nLINES\n"),
        FakeGemini.completed("FIELDS\n", status="incomplete"),
    ],
)
def test_a_read_that_finds_nothing_still_keeps_what_it_spent(
    client: TestClient,
    member: Account,
    admin: Account,
    queue: Queue,
    gemini: FakeGemini,
    answer: httpx2.Response,
) -> None:
    gemini.answers = [answer]
    invoice = uploaded(client)
    queue.run_all()

    sign_in(client, "admin", admin)
    seen = client.get(f"/api/v1/admin/invoices/{invoice['id']}").json()
    assert seen["status"] == "failed"
    assert seen["model"] and (seen["input_tokens"], seen["output_tokens"]) == (100, 42)


def test_the_answer_is_plain_text_and_old_results_still_open(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini, db: Session
) -> None:
    invoice = uploaded(client)
    queue.run_all()
    assert sides(get(client, invoice)["result"]) == SIDES

    body = json.loads(gemini.requests[0].content)
    assert "response_format" not in body  # no JSON from the model: it costs output tokens
    assert body["generation_config"] == {"thinking_level": "low"}
    assert "COLUMNS" in body["system_instruction"]

    # Saved before the columns became open: four fixed columns, null when not printed.
    old = {"description": "Paper", "quantity": "2", "unit_price": None, "amount": "10.00"}
    db.execute(
        update(Invoice)
        .where(Invoice.id == UUID(invoice["id"]))
        .values(result={"fields": [], "line_items": [old]})
    )
    db.commit()
    seen = get(client, invoice)
    result = seen["result"]["moderated"]
    assert [line["values"] for line in result["line_items"]] == [old]
    assert [c["label"] for c in result["line_item_columns"]] == [
        "Description",
        "Quantity",
        "Unit price",
        "Amount",
    ]

    # An old shape is answered in the current one (AC12): the AI's reading and the reviewed
    # copy are both the old result, with no pages, and the metadata comes from the row.
    two_fields = {
        "fields": [
            {"key": "invoice_number", "label": "Invoice no.", "value": "7", "confidence": 41},
            {"key": "supplier_name", "label": "Supplier", "value": "Kaveri", "confidence": 98},
        ],
        "line_items": [old],
    }
    for field in two_fields["fields"]:
        field["reason"] = ""
    db.execute(update(Invoice).where(Invoice.id == UUID(invoice["id"])).values(result=two_fields))
    db.commit()
    seen = get(client, invoice)
    result = seen["result"]
    prediction, moderated = sides(result)
    assert [(f["value"], f["page"], f["check"]) for f in prediction["fields"]] == [
        ("7", None, True),  # a confidence below 70 is a doubt
        ("Kaveri", None, False),
    ]
    assert [line["page"] for line in prediction["line_items"]] == [None]
    assert moderated["fields"] == [
        {**f, "box": None, "is_editable": True, **UNREVIEWED} for f in prediction["fields"]
    ]
    assert moderated["line_items"] == [{**line, **UNREVIEWED} for line in prediction["line_items"]]
    assert result["version"] == 1
    assert result["metadata"] == {
        "file_name": "a.pdf",
        "file_size": seen["file_size"],
        "page_count": 1,
        "source": "upload",
        "uploaded_at": seen["created_at"],
        "extracted_at": seen["finished_at"],
        "model": seen["model"],
        "prompt_id": result["metadata"]["prompt_id"],
        "edited_by": None,
        "edited_by_name": None,
        "edited_at": None,
    }
    row = db.get(Invoice, UUID(invoice["id"]))
    assert result["metadata"]["prompt_id"] == str(row.prompt_id)


def test_the_pdf_can_be_downloaded(client: TestClient, member: Account, queue: Queue) -> None:
    content = pdf()
    invoice = upload(client, content, "Rechnung März.pdf").json()

    response = client.get(f"{INVOICES}/{invoice['id']}/file")

    assert response.content == content
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"].startswith("inline")


def test_the_copy_with_a_text_layer_is_shown_when_there_is_one(
    client: TestClient, member: Account, admin: Account, queue: Queue, tmp_path: Path
) -> None:
    content = pdf()
    invoice = uploaded(client, content)
    storage = FileStorage(tmp_path)
    made = tmp_path / "made-by-ocr.pdf"
    made.write_bytes(copy := pdf(pages=2))
    storage.save_text_copy(UUID(invoice["id"]), made)

    # The OCR'd copy sits beside the upload, which is never overwritten (ADR-0019, ADR-0026).
    assert storage.text_copy_path(UUID(invoice["id"])).name == f"{invoice['id']}.ocr.pdf"
    assert storage.path(UUID(invoice["id"])).read_bytes() == content
    assert not list(tmp_path.glob("*.part"))
    assert client.get(f"{INVOICES}/{invoice['id']}/file").content == copy
    sign_in(boss := new_browser(client), "admin", admin)
    assert boss.get(f"/api/v1/admin/invoices/{invoice['id']}/file").content == copy


def test_a_client_sees_what_the_reads_cost_so_far(
    client: TestClient, member: Account, queue: Queue
) -> None:
    invoice = uploaded(client)
    assert invoice["cost_usd"] is None
    queue.run_all()

    # Shown before a Read again (FEAT-010 plan, note 10).
    seen = get(client, invoice)
    assert seen["cost_usd"] == pytest.approx((100 * 1.50 + 42 * 7.50) / 1_000_000)


def test_lists_and_summaries(
    client: TestClient, member: Account, admin: Account, queue: Queue, db: Session
) -> None:
    first, second = uploaded(client), uploaded(client, b"%PDF-broken")
    queue.run_all()
    waiting = uploaded(client)
    db.execute(
        update(Invoice)
        .where(Invoice.id == UUID(first["id"]))
        .values(finished_at=Invoice.queued_at + timedelta(seconds=12))
    )
    db.commit()

    def ids(page: dict) -> list[str]:
        return [item["id"] for item in page["items"]]

    assert ids(client.get(INVOICES).json()) == [waiting["id"], second["id"], first["id"]]
    failed = client.get(f"{INVOICES}?status=failed&limit=5").json()
    assert (ids(failed), failed["total"]) == ([second["id"]], 1)
    assert client.get(f"{INVOICES}?status=lost").status_code == 422
    counts = {"done": 1, "failed": 1, "in_progress": 1}
    summary = client.get("/api/v1/client/summary").json()
    days = summary.pop("days")
    assert summary == {"total": 3, **counts, "average_seconds": 12.0}
    assert len(days) == 14 and days == sorted(days, key=lambda day: day["date"])
    assert [(day["done"], day["failed"]) for day in days[-2:]] == [(0, 0), (1, 1)]

    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    assert boss.get("/api/v1/admin/summary").json() == {
        "days": days,
        "organizations": 1,
        "users": 1,
        "invoices": 3,
        **counts,
    }
    page = boss.get(
        f"/api/v1/admin/invoices?status=done&organization_id={member.organization_id}"
    ).json()
    assert ids(page) == [first["id"]] and page["items"][0]["output_tokens"] == 42
    assert "result" not in page["items"][0]
    assert boss.get(f"/api/v1/admin/invoices?organization_id={uuid4()}").json()["total"] == 0
    organizations = boss.get("/api/v1/admin/organizations").json()["items"]
    assert organizations[0]["invoice_count"] == 3


def test_daily_figures_are_by_upload_day_and_stop_after_two_weeks(
    client: TestClient, member: Account, queue: Queue, db: Session
) -> None:
    midnight = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    moments = [
        midnight - timedelta(days=13),
        midnight - timedelta(days=13, seconds=1),
        midnight - timedelta(seconds=1),
        midnight,
    ]
    for moment in moments:
        invoice = uploaded(client)
        queue.run_all()
        db.execute(
            update(Invoice).where(Invoice.id == UUID(invoice["id"])).values(created_at=moment)
        )
        db.commit()

    days = client.get("/api/v1/client/summary").json()["days"]

    assert [day["done"] for day in days] == [1, *[0] * 11, 1, 1]


def test_every_step_is_audited_without_contents(
    client: TestClient, member: Account, queue: Queue, gemini: FakeGemini, db: Session
) -> None:
    gemini.answers = [httpx2.Response(400, json={"error": {}}), FakeGemini.completed(ANSWER)]
    invoice = uploaded(client)
    queue.run_all()
    client.post(f"{INVOICES}/{invoice['id']}/retry", headers={"X-Request-ID": "retry-request"})
    queue.run_all()

    events = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.target_id == UUID(invoice["id"]))
        .order_by(AuditEvent.id)
    ).all()

    assert [(e.action, e.actor_id) for e in events] == [
        ("invoice.uploaded", member.user_id),
        ("invoice.failed", None),
        ("invoice.retried", member.user_id),
        ("invoice.done", None),
    ]
    assert events[3].request_id == events[2].request_id == "retry-request"
    assert "INV-1" not in str([e.details for e in events])


def test_lists_page_by_cursor_and_count_once(
    client: TestClient,
    member: Account,
    admin: Account,
    queue: Queue,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    made = [uploaded(client)["id"] for _ in range(5)][::-1]  # newest first

    first = client.get(f"{INVOICES}?limit=2").json()
    assert [i["id"] for i in first["items"]] == made[:2]
    assert (first["total"], first["total_is_limited"], first["next"]) == (5, False, made[1])

    # A new upload does not shift the pages already being read: the cursor is an id, not a count.
    uploaded(client)
    second = client.get(f"{INVOICES}?limit=2&before={first['next']}").json()
    assert [i["id"] for i in second["items"]] == made[2:4]
    assert second["total"] is None  # only the first page is counted
    last = client.get(f"{INVOICES}?limit=2&before={second['next']}").json()
    assert [i["id"] for i in last["items"]] == made[4:] and last["next"] is None

    # Past the limit, counting stops and says so.
    monkeypatch.setattr("app.core.http.COUNT_LIMIT", 3)
    capped = client.get(f"{INVOICES}?limit=2").json()
    assert (capped["total"], capped["total_is_limited"]) == (3, True)

    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    everything = boss.get(f"/api/v1/admin/invoices?limit=4&before={made[0]}").json()
    assert [i["id"] for i in everything["items"]] == made[1:5]
    events = boss.get("/api/v1/admin/audit-events?limit=2").json()
    older = boss.get(f"/api/v1/admin/audit-events?limit=2&before={events['next']}").json()
    assert {e["id"] for e in events["items"]}.isdisjoint(e["id"] for e in older["items"])
    assert older["items"][0]["id"] < events["items"][-1]["id"]


def test_invoices_are_found_by_name_by_what_they_say_and_by_upload_date(
    client: TestClient, member: Account, admin: Account, queue: Queue, db: Session
) -> None:
    def found(query: str, browser: TestClient = client, base: str = INVOICES) -> list[str]:
        response = browser.get(f"{base}?{query}")
        assert response.status_code == 200, response.text
        return [item["id"] for item in response.json()["items"]]

    response = upload(client, name="Kaveri march.pdf")
    kaveri = response.json()["id"]
    queue.run_all()  # read: INV-1, Paper, 4802...
    other = upload(client, name="other.pdf").json()["id"]

    assert found("search=kaveri") == [kaveri]
    assert found("search=inv-1") == [kaveri]  # a value read from the invoice
    assert found("search=4802 MARCH") == [kaveri]  # every word, anywhere, any case
    assert found("search=4802 other") == []
    assert found("search=%25") == []  # % and _ are plain characters
    assert found("search=") == [other, kaveri]
    assert client.get(f"{INVOICES}?search={'x' * 201}").status_code == 422

    db.execute(
        update(Invoice)
        .where(Invoice.id == UUID(kaveri))
        .values(created_at=datetime(2026, 3, 10, 9, tzinfo=UTC))
    )
    db.commit()
    assert found("uploaded_after=2026-03-10T00:00:00%2B05:30") == [other, kaveri]
    assert found("uploaded_before=2026-03-11T00:00:00Z") == [kaveri]
    assert found("uploaded_after=2026-03-11T00:00:00Z") == [other]
    # A date without a time zone is refused rather than guessed.
    assert client.get(f"{INVOICES}?uploaded_after=2026-03-10T00:00:00").status_code == 422

    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    assert found("search=inv-1", boss, "/api/v1/admin/invoices") == [kaveri]


def test_every_read_is_priced_and_the_usage_adds_up(
    client: TestClient,
    member: Account,
    admin: Account,
    queue: Queue,
    gemini: FakeGemini,
    make_member: MakeMember,
) -> None:
    # Each answer bills 100 input and 42 output tokens (40 + 2 thinking) at $1.50 / $7.50 per 1M.
    one_read = (100 * 1.50 + 42 * 7.50) / 1_000_000
    uploaded(client, pdf(pages=1))
    uploaded(client, pdf(pages=3))
    queue.run_all()
    gemini.answers = [FakeGemini.completed("FIELDS\nCOLUMNS\nLINES\n")]  # billed, but no data
    failed = uploaded(client)
    queue.run_all()
    other = new_browser(client)
    sign_in(other, "client", make_member())
    uploaded(other)  # never read: costs nothing

    assert client.get("/api/v1/admin/usage").status_code == 401
    boss = new_browser(client)
    sign_in(boss, "admin", admin)

    seen = boss.get(f"/api/v1/admin/invoices/{failed['id']}").json()
    assert seen["cost_usd"] == pytest.approx(one_read)
    assert (seen["price_input_per_million"], seen["price_output_per_million"]) == (1.5, 7.5)
    listed = boss.get("/api/v1/admin/invoices").json()["items"]
    assert [i["cost_usd"] for i in listed][1:] == [pytest.approx(one_read)] * 3
    assert listed[0]["cost_usd"] is None

    usage = boss.get("/api/v1/admin/usage?days=7").json()
    prices = usage["prices"]
    assert (prices["input_per_million"], prices["output_per_million"]) == (1.5, 7.5)
    assert prices["model"]
    totals = usage["totals"]
    assert (totals["reads"], totals["pages"], totals["input_tokens"], totals["output_tokens"]) == (
        3,
        5,
        300,
        126,
    )
    assert totals["cost_usd"] == pytest.approx(3 * one_read)
    assert totals["cost_per_read"] == pytest.approx(one_read)
    assert totals["cost_per_page"] == pytest.approx(3 * one_read / 5)
    assert (usage["failed_reads"], usage["failed_cost_usd"]) == (1, pytest.approx(one_read))
    (organization,) = usage["organizations"]
    assert organization["id"] == str(member.organization_id) and organization["reads"] == 3
    assert usage["other_organizations"] is None
    assert len(usage["days"]) == 7 and usage["days"][-1]["reads"] == 3
    assert boss.get("/api/v1/admin/usage?days=0").status_code == 422


def test_a_retry_keeps_what_the_earlier_read_cost(
    client: TestClient, member: Account, admin: Account, queue: Queue, gemini: FakeGemini
) -> None:
    # BUG-006: the first read is billed but finds nothing; the second reads the invoice.
    gemini.answers = [
        FakeGemini.completed("FIELDS\nCOLUMNS\nLINES\n"),
        FakeGemini.completed(ANSWER),
    ]
    invoice = uploaded(client)
    queue.run_all()
    assert client.post(f"{INVOICES}/{invoice['id']}/retry").status_code == 202
    queue.run_all()

    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    seen = boss.get(f"/api/v1/admin/invoices/{invoice['id']}").json()
    assert seen["status"] == "done"
    assert (seen["input_tokens"], seen["output_tokens"]) == (200, 84)
    assert seen["cost_usd"] == pytest.approx(2 * (100 * 1.50 + 42 * 7.50) / 1_000_000)
    assert boss.get("/api/v1/admin/usage").json()["totals"]["input_tokens"] == 200


FIRST = "gemini-3.1-flash-lite"
CHEAP = (100 * 0.25 + 42 * 1.50) / 1_000_000
CAREFUL = (100 * 1.50 + 42 * 7.50) / 1_000_000
DOUBTED = ANSWER.replace("no\tINV-1", "no\tINV-l\t? The last character is faint.")


@pytest.fixture
def two_models(queue: Queue, make_worker: Callable[..., Celery]) -> Queue:
    queue.worker = make_worker(KEY, gemini_first_model=FIRST)
    queue.worker.send_task = queue.send_task
    return queue


def read(client: TestClient, admin: Account, queue: Queue) -> dict:
    invoice = uploaded(client)
    queue.run_all()
    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    return boss.get(f"/api/v1/admin/invoices/{invoice['id']}").json()


def models(gemini: FakeGemini) -> list[str]:
    return [json.loads(request.content)["model"] for request in gemini.requests]


def test_a_reading_with_nothing_to_doubt_costs_one_cheap_read(
    client: TestClient, member: Account, admin: Account, two_models: Queue, gemini: FakeGemini
) -> None:
    seen = read(client, admin, two_models)
    assert (seen["status"], sides(seen["result"])) == ("done", SIDES)
    assert models(gemini) == [FIRST]
    body = json.loads(gemini.requests[0].content)
    assert body["generation_config"] == {"thinking_level": "minimal"}
    assert seen["model"] == FIRST and seen["cost_usd"] == pytest.approx(CHEAP)


@pytest.mark.parametrize(
    "first",
    [
        FakeGemini.completed(DOUBTED),  # the model doubts a value
        FakeGemini.completed("not in the format"),
        FakeGemini.completed("FIELDS\nCOLUMNS\nLINES\n"),  # nothing found
        FakeGemini.completed("FIELDS\n", status="incomplete"),
        # Our check: the GSTIN's last character is wrong.
        FakeGemini.completed(ANSWER.replace("note\t", "sg\t27AAPFU0939F1ZW")),
    ],
)
def test_a_doubtful_or_failed_reading_is_read_again_by_the_careful_model(
    client: TestClient,
    member: Account,
    admin: Account,
    two_models: Queue,
    gemini: FakeGemini,
    first: httpx2.Response,
) -> None:
    gemini.answers = [first, FakeGemini.completed(ANSWER)]
    seen = read(client, admin, two_models)
    assert (seen["status"], sides(seen["result"])) == ("done", SIDES)
    assert models(gemini) == [FIRST, "gemini-4-hydrogen"]
    # Both answers were billed, each at its model's prices.
    assert (seen["input_tokens"], seen["output_tokens"]) == (200, 84)
    assert seen["cost_usd"] == pytest.approx(CHEAP + CAREFUL)


def test_when_the_careful_model_fails_the_first_reading_is_kept_and_marked(
    client: TestClient, member: Account, admin: Account, two_models: Queue, gemini: FakeGemini
) -> None:
    gemini.answers = [FakeGemini.completed(DOUBTED), httpx2.Response(500, json={"error": {}})]
    seen = read(client, admin, two_models)
    assert seen["status"] == "done"
    [number] = seen["result"]["moderated"]["fields"]
    assert (number["value"], number["check"]) == ("INV-l", True)
    assert number["reason"] == "The last character is faint."
    assert seen["cost_usd"] == pytest.approx(CHEAP)


def test_when_both_models_find_nothing_both_reads_are_billed(
    client: TestClient, member: Account, admin: Account, two_models: Queue, gemini: FakeGemini
) -> None:
    gemini.answers = [FakeGemini.completed("FIELDS\nCOLUMNS\nLINES\n")]
    seen = read(client, admin, two_models)
    assert (seen["status"], seen["failure_reason"]) == (
        "failed",
        "No invoice data was found in this PDF.",
    )
    assert seen["cost_usd"] == pytest.approx(CHEAP + CAREFUL)


def test_uploads_and_imports_say_where_they_came_from(
    client: TestClient, member: Account, admin: Account, queue: Queue, db: Session
) -> None:
    upload_id = uploaded(client)["id"]
    assert member.organization_id
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    imported = Invoice(
        organization_id=member.organization_id,
        uploaded_by=admin.user_id,
        file_name="inv-7.pdf",
        search_text="inv-7.pdf",
        file_size=10,
        mailbox_id=mailbox.id,
        email_sender="Kaveri <billing@kaveri.test>",
        email_subject="<script>alert(1)</script>",
        content_sha256=bytes(32),
    )
    db.add(imported)
    db.commit()
    admin_browser = new_browser(client)
    sign_in(admin_browser, "admin", admin)

    def sources(browser: TestClient, url: str) -> dict[str, str]:
        return {item["id"]: item["source"] for item in browser.get(url).json()["items"]}

    expected = {upload_id: "upload", str(imported.id): "email"}
    assert sources(client, INVOICES) == expected
    assert sources(admin_browser, "/api/v1/admin/invoices") == expected
    for browser, url in ((client, INVOICES), (admin_browser, "/api/v1/admin/invoices")):
        mine = browser.get(f"{url}/{upload_id}").json()
        assert (mine["source"], mine["email_sender"], mine["email_subject"]) == (
            "upload",
            None,
            None,
        )
        theirs = browser.get(f"{url}/{imported.id}").json()
        assert (theirs["source"], theirs["email_sender"], theirs["email_subject"]) == (
            "email",
            "Kaveri <billing@kaveri.test>",
            "<script>alert(1)</script>",  # plain text; the portal shows it as text
        )
    # For an imported invoice, the admin who connected the mailbox.
    assert admin_browser.get(f"/api/v1/admin/invoices/{imported.id}").json()["uploaded_by"]


def admin_view(client: TestClient, admin: Account, invoice: dict) -> dict:
    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    return boss.get(f"/api/v1/admin/invoices/{invoice['id']}").json()


def test_unusable_answers_that_are_retried_are_still_billed(
    client: TestClient, member: Account, admin: Account, queue: Queue, gemini: FakeGemini
) -> None:
    # BUG-007: each unusable answer was billed by the AI service, then the retry forgot it.
    unusable = FakeGemini.completed("not in the format")
    gemini.answers = [unusable, unusable, FakeGemini.completed(ANSWER)]
    invoice = uploaded(client)
    queue.run_all()

    seen = admin_view(client, admin, invoice)
    assert seen["status"] == "done"
    assert (seen["input_tokens"], seen["output_tokens"]) == (300, 126)


def test_unusable_answers_until_the_dead_letter_queue_are_all_billed(
    client: TestClient, member: Account, admin: Account, queue: Queue, gemini: FakeGemini
) -> None:
    gemini.answers = [FakeGemini.completed("not in the format")]
    invoice = uploaded(client)
    queue.run_all()

    seen = admin_view(client, admin, invoice)
    assert seen["status"] == "failed" and queue.dead == 1
    tries = 1 + MAX_RETRIES
    assert (seen["input_tokens"], seen["output_tokens"]) == (100 * tries, 42 * tries)


def test_a_busy_careful_model_keeps_the_billed_first_read(
    client: TestClient, member: Account, admin: Account, two_models: Queue, gemini: FakeGemini
) -> None:
    # The first model's unusable answer was billed; the careful model was busy, so the job retries.
    gemini.answers = [
        FakeGemini.completed("not in the format"),
        httpx2.Response(503, json={"error": {}}),
        FakeGemini.completed(ANSWER),
    ]
    seen = read(client, admin, two_models)
    assert seen["status"] == "done"
    assert seen["cost_usd"] == pytest.approx(2 * CHEAP)


def test_a_duplicate_delivery_that_also_read_is_billed(
    client: TestClient, member: Account, admin: Account, queue: Queue, gemini: FakeGemini
) -> None:
    invoice = uploaded(client)
    queue.run(queue.jobs.pop(0))  # the check, which sends the extraction
    [extraction] = queue.jobs
    # RabbitMQ delivers the job again while the first delivery waits for its answer.
    gemini.meanwhile = lambda: queue.run(extraction)
    queue.run_all()

    seen = admin_view(client, admin, invoice)
    assert seen["status"] == "done"
    assert len(gemini.requests) == 2
    assert (seen["input_tokens"], seen["output_tokens"]) == (200, 84)


def test_a_killed_job_is_not_acknowledged_and_two_reads_fit_the_time_limit(
    database_url: str, tmp_path: Path
) -> None:
    # BUG-008: a job killed at the hard limit was acknowledged and vanished.
    conf = create_queue(settings(database_url, REDIS, tmp_path)).conf
    assert conf.task_acks_on_failure_or_timeout is False
    # The careful read may follow the first: two calls of up to 120 s each, then saving.
    assert conf.task_soft_time_limit >= 2 * 120 + 30
    assert conf.task_time_limit > conf.task_soft_time_limit


def test_a_malformed_job_goes_to_the_dead_letter_queue(queue: Queue) -> None:
    # BUG-008: it was acknowledged and dropped, seen only in the worker's log.
    queue.run((EXTRACT_INVOICE, ("not-an-id", 1, "r")))
    assert queue.dead == 1


def test_when_keeping_the_spend_fails_the_job_is_still_retried(
    client: TestClient,
    member: Account,
    queue: Queue,
    gemini: FakeGemini,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # BUG-007 review: an error while keeping the spend escaped the task, which was acknowledged.
    def broken(*_: object) -> None:
        raise OperationalError("UPDATE", {}, Exception("down"))

    monkeypatch.setattr(Processor, "keep", broken)
    gemini.answers = [FakeGemini.completed("not in the format"), FakeGemini.completed(ANSWER)]
    invoice = uploaded(client)
    queue.run_all()
    assert get(client, invoice)["status"] == "done"


def test_a_late_duplicate_keeps_the_model_of_the_saved_result(
    client: TestClient, member: Account, admin: Account, two_models: Queue, gemini: FakeGemini
) -> None:
    invoice = uploaded(client)
    two_models.run(two_models.jobs.pop(0))
    [extraction] = two_models.jobs
    gemini.meanwhile = lambda: two_models.run(extraction)
    # The duplicate reads first and is done with the cheap model; the first delivery doubted its
    # cheap answer and asked the careful model, too late.
    gemini.answers = [
        FakeGemini.completed(ANSWER),
        FakeGemini.completed(DOUBTED),
        FakeGemini.completed(ANSWER),
    ]
    two_models.run_all()

    seen = admin_view(client, admin, invoice)
    assert seen["status"] == "done" and seen["model"] == FIRST
    assert seen["cost_usd"] == pytest.approx(2 * CHEAP + CAREFUL)


def test_a_late_duplicate_that_fails_for_good_is_still_billed(
    client: TestClient, member: Account, admin: Account, queue: Queue, gemini: FakeGemini
) -> None:
    invoice = uploaded(client)
    queue.run(queue.jobs.pop(0))
    [extraction] = queue.jobs
    gemini.meanwhile = lambda: queue.run(extraction)
    nothing = FakeGemini.completed("FIELDS\nCOLUMNS\nLINES\n")
    gemini.answers = [FakeGemini.completed(ANSWER), nothing]
    queue.run_all()

    seen = admin_view(client, admin, invoice)
    assert seen["status"] == "done"
    assert (seen["input_tokens"], seen["output_tokens"]) == (200, 84)


def test_a_commit_that_fails_after_saving_keeps_the_file(
    client: TestClient,
    member: Account,
    db: Session,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # BUG-009: the connection drops after PostgreSQL saved the row; the file was deleted.
    committed = AsyncSession.commit

    async def commit_then_drop(self: AsyncSession) -> None:
        await committed(self)
        raise ConnectionResetError("connection lost")

    monkeypatch.setattr(AsyncSession, "commit", commit_then_drop)
    assert upload(client).status_code == 500
    monkeypatch.undo()

    [invoice] = db.scalars(select(Invoice).where(Invoice.organization_id == member.organization_id))
    assert (tmp_path / f"{invoice.id}.pdf").exists()


def test_storage_makes_the_rename_durable_and_deletes_unfinished_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    synced: list[bool] = []
    fsync = os.fsync
    monkeypatch.setattr(
        os, "fsync", lambda fd: (synced.append(stat.S_ISDIR(os.fstat(fd).st_mode)), fsync(fd))
    )
    storage = FileStorage(tmp_path)
    invoice_id = uuid4()
    storage.save(invoice_id, io.BytesIO(b"%PDF-"))
    assert synced == [False, True]  # the file, then the folder that names it

    (tmp_path / f"{invoice_id}.part").write_bytes(b"half")
    storage.delete(invoice_id)
    assert list(tmp_path.iterdir()) == []


def test_a_retry_that_fails_for_a_while_names_its_own_model(
    client: TestClient,
    member: Account,
    admin: Account,
    queue: Queue,
    gemini: FakeGemini,
    make_worker: Callable[..., Celery],
) -> None:
    # BUG-007 review: the read of a temporary failure is the newest, not a late one.
    gemini.answers = [FakeGemini.completed("FIELDS\nCOLUMNS\nLINES\n")]
    invoice = uploaded(client)
    queue.run_all()
    assert admin_view(client, admin, invoice)["model"] == "gemini-4-hydrogen"

    queue.worker = make_worker(KEY, gemini_first_model=FIRST)
    queue.worker.send_task = queue.send_task
    gemini.answers = [
        FakeGemini.completed("not in the format"),  # billed, by the cheap model
        httpx2.Response(503, json={"error": {}}),  # then busy until the dead-letter queue
    ]
    assert client.post(f"{INVOICES}/{invoice['id']}/retry").status_code == 202
    queue.run_all()

    seen = admin_view(client, admin, invoice)
    assert seen["status"] == "failed" and seen["model"] == FIRST


def test_an_upload_whose_commit_fails_leaves_no_file(
    client: TestClient,
    member: Account,
    db: Session,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # BUG-009 review: when nothing was saved, the file no row points to is removed.
    async def refused(self: AsyncSession) -> None:
        raise ConnectionResetError("connection lost")

    monkeypatch.setattr(AsyncSession, "commit", refused)
    assert upload(client).status_code == 500
    monkeypatch.undo()

    assert (
        db.scalars(select(Invoice).where(Invoice.organization_id == member.organization_id)).all()
        == []
    )
    assert list(tmp_path.glob("*.pdf")) == [] and list(tmp_path.glob("*.part")) == []


def test_a_late_duplicate_that_fails_for_a_while_keeps_the_saved_model(
    client: TestClient, member: Account, admin: Account, two_models: Queue, gemini: FakeGemini
) -> None:
    # BUG-007 review: the duplicate's temporary failure relabelled the saved result's model.
    invoice = uploaded(client)
    two_models.run(two_models.jobs.pop(0))
    [extraction] = two_models.jobs
    gemini.meanwhile = lambda: two_models.run(extraction)
    unusable = FakeGemini.completed("not in the format")
    # The duplicate reads first and is done with the cheap model; then both of the first
    # delivery's answers are unusable, a temporary failure.
    gemini.answers = [
        FakeGemini.completed(ANSWER),
        unusable,
        unusable,
        FakeGemini.completed(ANSWER),
    ]
    two_models.run_all()

    seen = admin_view(client, admin, invoice)
    assert seen["status"] == "done" and seen["model"] == FIRST
    assert seen["cost_usd"] == pytest.approx(2 * CHEAP + CAREFUL)


def test_lists_do_not_read_the_results(
    client: TestClient, member: Account, admin: Account, queue: Queue, app: FastAPI
) -> None:
    """BUG-014: a result can be hundreds of kB, and lists are asked for every 3 seconds."""
    uploaded(client)
    queue.run_all()
    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    statements: list[str] = []

    def note(_c: object, _cursor: object, statement: str, *_: object) -> None:
        statements.append(statement)

    engine = app.state.infrastructure.database.sync_engine
    event.listen(engine, "before_cursor_execute", note)
    try:
        assert client.get(f"{INVOICES}?search=paper").json()["total"] == 1
        assert boss.get("/api/v1/admin/invoices").json()["total"] == 1
    finally:
        event.remove(engine, "before_cursor_execute", note)
    selected = [s.split("FROM")[0] for s in statements if "FROM invoices" in s]
    assert any("invoices.file_name" in columns for columns in selected)
    for columns in selected:
        assert "invoices.result" not in columns
        assert "invoices.search_text" not in columns
