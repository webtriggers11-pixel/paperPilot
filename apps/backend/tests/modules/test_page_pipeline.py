"""Upload to result with each value's page (FEAT-010 AC1-AC3, AC20, AC21; ADR-0026).

A real database and files, recorded jobs, `FakeGemini`, and a `FakeOcr` that writes the text
layer OCRmyPDF would add. Real OCR is tested in test_ocr.py.
"""

import json
from base64 import b64decode
from collections.abc import Callable
from io import BytesIO
from pathlib import Path
from uuid import UUID

import httpx2
import pytest
from celery import Celery
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr
from pypdf import PdfReader, PdfWriter
from sqlalchemy.orm import Session, sessionmaker

from app.core.queue import CHECK_INVOICE
from app.core.storage import FileStorage
from app.models import Invoice
from app.modules.invoices.extraction import GeminiExtractor
from app.modules.invoices.processing import Processor
from app.modules.invoices.stored import StoredResult, search_text
from app.worker import create_worker
from tests.conftest import REDIS, Account, MakeMember, settings, sign_in
from tests.modules.pdf_fixtures import PageSpec, Text, digital_pdf, scanned_pdf, text_layer_copy
from tests.modules.test_invoices import ANSWER, INVOICES, KEY, FakeGemini, Queue, get, uploaded

# What ANSWER in test_invoices reads: INV-1, and one line "Paper / A4, 75 GSM", 4802, 2, 10.00.
HEADER: PageSpec = [
    Text(0.1, 0.1, "Northwind Stationers"),
    Text(0.6, 0.1, "Invoice INV-1"),
]
LINES: PageSpec = [
    Text(0.1, 0.3, "Paper"),
    Text(0.1, 0.33, "A4, 75 GSM"),
    Text(0.4, 0.3, "4802"),
    Text(0.6, 0.3, "2"),
    Text(0.8, 0.3, "10.00"),
]


def joined(*parts: bytes) -> bytes:
    writer = PdfWriter()
    for part in parts:
        writer.append(PdfReader(BytesIO(part)))
    out = BytesIO()
    writer.write(out)
    return out.getvalue()


class FakeOcr:
    """Writes the given pages as a text layer copy, as OCRmyPDF would, or fails."""

    def __init__(self) -> None:
        self.calls: list[list[int]] = []
        self.copy: list[PageSpec] | None = None  # None: OCR fails

    def make_text_copy(
        self, source: Path, target: Path, pages: list[int], *, invoice: object = "-"
    ) -> bool:
        assert source.is_file() and not target.exists()
        self.calls.append(pages)
        if self.copy is None:
            return False
        target.write_bytes(text_layer_copy(self.copy))
        return True


@pytest.fixture
def gemini() -> FakeGemini:
    return FakeGemini()


@pytest.fixture
def ocr() -> FakeOcr:
    return FakeOcr()


@pytest.fixture
def make_worker(
    db: Session, database_url: str, tmp_path: Path, gemini: FakeGemini
) -> Callable[[FakeOcr | None], Celery]:
    def make(ocr: FakeOcr | None) -> Celery:
        config = settings(database_url, REDIS, tmp_path).model_copy(
            update={"gemini_api_key": SecretStr(KEY)}
        )
        processor = Processor(
            sessionmaker(db.get_bind(), expire_on_commit=False),
            FileStorage(tmp_path),
            GeminiExtractor(config, httpx2.Client(transport=httpx2.MockTransport(gemini))),
            ocr,  # type: ignore[arg-type] - stands in for Ocr
        )
        return create_worker(config, processor)

    return make


@pytest.fixture
def queue(app: FastAPI, make_worker: Callable[[FakeOcr | None], Celery], ocr: FakeOcr) -> Queue:
    queue = Queue()
    queue.worker = make_worker(ocr)
    queue.worker.send_task = queue.send_task
    app.state.queue = queue
    return queue


@pytest.fixture
def member(client: TestClient, make_member: MakeMember) -> Account:
    member = make_member()
    sign_in(client, "client", member)
    return member


def read(client: TestClient, queue: Queue, content: bytes) -> dict:
    invoice = uploaded(client, content)
    queue.run_all()
    seen = get(client, invoice)
    assert seen["status"] == "done", seen["failure_reason"]
    return seen


def pages_of(side: dict) -> tuple[dict[str, int | None], list[int | None]]:
    return (
        {field["key"]: field["page"] for field in side["fields"]},
        [line["page"] for line in side["line_items"]],
    )


def test_a_text_pdf_gets_every_page_without_ocr(
    client: TestClient, member: Account, queue: Queue, ocr: FakeOcr, db: Session, tmp_path: Path
) -> None:
    seen = read(client, queue, digital_pdf([HEADER, LINES]))

    result = seen["result"]
    assert pages_of(result["prediction"]) == ({"invoice_number": 1}, [2])
    assert pages_of(result["moderated"]) == pages_of(result["prediction"])
    assert ocr.calls == []
    assert not FileStorage(tmp_path).text_copy_path(UUID(seen["id"])).exists()

    # AC1: the worker stores the third shape, and the search text is built from it.
    row = db.get(Invoice, UUID(seen["id"]))
    stored = StoredResult.model_validate(row.result)
    assert stored.version == 1
    assert stored.metadata.page_count == 2
    assert stored.metadata.extracted_at == row.finished_at
    assert stored.metadata.model == row.model == "gemini-4-hydrogen"
    assert stored.metadata.prompt_id == row.prompt_id
    # JSONB does not keep the order of a line's keys, so the lines may come back reordered.
    lines = row.search_text.split("\n")
    assert lines[0] == "a.pdf"
    assert sorted(lines) == sorted(search_text("a.pdf", row.result).split("\n"))
    assert {"INV-1", "Paper", "4802"} <= set(lines)


def test_scanned_pages_are_ocred_once_and_their_values_found(
    client: TestClient,
    member: Account,
    queue: Queue,
    ocr: FakeOcr,
    gemini: FakeGemini,
    tmp_path: Path,
) -> None:
    ocr.copy = [HEADER, LINES]
    original = joined(digital_pdf([HEADER]), scanned_pdf([LINES]))

    seen = read(client, queue, original)

    assert ocr.calls == [[2]]  # only the scanned page
    assert pages_of(seen["result"]["prediction"]) == ({"invoice_number": 1}, [2])
    # The copy is kept beside the upload, which stays as it was, and the viewer gets the copy.
    storage = FileStorage(tmp_path)
    assert storage.path(UUID(seen["id"])).read_bytes() == original
    copy = storage.text_copy_path(UUID(seen["id"])).read_bytes()
    assert client.get(f"{INVOICES}/{seen['id']}/file").content == copy
    # Gemini still reads the original (ADR-0020): OCR costs no tokens.
    [request] = gemini.requests
    document = json.loads(request.content)["input"][0]["content"][0]
    assert b64decode(document["data"]) == original


def test_when_ocr_fails_the_invoice_is_still_read_without_pages(
    client: TestClient, member: Account, queue: Queue, ocr: FakeOcr, tmp_path: Path
) -> None:
    seen = read(client, queue, scanned_pdf([HEADER, LINES]))

    assert ocr.calls == [[1, 2]]
    assert pages_of(seen["result"]["prediction"]) == ({"invoice_number": None}, [None])
    assert not FileStorage(tmp_path).text_copy_path(UUID(seen["id"])).exists()
    assert queue.jobs == [] and queue.dead == 0  # no retry


def test_a_retry_reuses_the_text_copy(
    client: TestClient, member: Account, queue: Queue, ocr: FakeOcr, gemini: FakeGemini
) -> None:
    ocr.copy = [HEADER, LINES]
    gemini.answers = [httpx2.Response(400, json={"error": {}}), FakeGemini.completed(ANSWER)]
    invoice = uploaded(client, scanned_pdf([HEADER, LINES]))
    queue.run_all()
    assert get(client, invoice)["status"] == "failed"

    assert client.post(f"{INVOICES}/{invoice['id']}/retry").status_code == 202
    queue.run_all()

    seen = get(client, invoice)
    assert seen["status"] == "done"
    assert ocr.calls == [[1, 2]]  # once, by the first try
    assert pages_of(seen["result"]["prediction"]) == ({"invoice_number": 1}, [2])


def test_a_read_again_keeps_the_edits_and_bumps_the_version(
    client: TestClient, member: Account, queue: Queue, db: Session
) -> None:
    seen = read(client, queue, digital_pdf([HEADER, LINES]))
    row = db.get(Invoice, UUID(seen["id"]))
    edited = json.loads(json.dumps(row.result))
    edited["moderated"]["fields"][0].update(value="INV-1/A", is_edited=True)
    edited["version"] = 4
    row.result = edited
    row.restart()  # what Read again does, before it sends the job (ADR-0025)
    db.commit()
    queue.send_task(CHECK_INVOICE, (seen["id"], row.attempt, "request-2"))
    queue.run_all()

    again = get(client, seen)
    result = again["result"]
    assert again["status"] == "done" and result["version"] == 5
    assert result["prediction"]["fields"][0]["value"] == "INV-1"
    assert result["moderated"]["fields"][0]["value"] == "INV-1/A"
    assert pages_of(result["prediction"]) == ({"invoice_number": 1}, [2])
    db.refresh(row)
    assert "INV-1/A" in row.search_text.split("\n")


def test_the_request_to_gemini_is_the_same_with_or_without_ocr(
    client: TestClient,
    member: Account,
    queue: Queue,
    ocr: FakeOcr,
    gemini: FakeGemini,
    make_worker: Callable[[FakeOcr | None], Celery],
) -> None:
    """AC3: finding pages adds nothing to what the model is sent, so no extra tokens."""
    ocr.copy = [HEADER, LINES]
    content = scanned_pdf([HEADER, LINES])
    read(client, queue, content)

    queue.worker = make_worker(None)  # as before FEAT-010: no OCR
    queue.worker.send_task = queue.send_task
    read(client, queue, content)

    with_ocr, without = gemini.requests
    assert with_ocr.content == without.content
    assert ocr.calls == [[1, 2]]
