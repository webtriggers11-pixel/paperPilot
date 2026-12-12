"""OCR of scanned pages (FEAT-010 AC21, ADR-0026).

The runner is tested with a fake `ocrmypdf` on PATH. The real one runs inside the intake
worker's image (`compose.test.yaml`, profile `ocr`): Tesseract is not installed on the host.
"""

import logging
import os
import subprocess
import time
from io import BytesIO
from pathlib import Path

import pytest
from pypdf import PdfReader, PdfWriter

from app.modules.invoices.ocr import Ocr
from app.modules.invoices.pages import locate, page_texts, scanned
from app.modules.invoices.result import Extraction
from tests.modules.pdf_fixtures import Text, digital_pdf, scanned_pdf

COMPOSE_FILE = Path(__file__).parents[4] / "compose.test.yaml"
INVOICE = "0193b3c4-0000-7000-8000-000000000001"
# Printed by the fake: a value from the document must never reach the log.
WORDS = "Kaveri-Secret-Total-4471"


@pytest.fixture
def fake(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A folder on PATH for a fake `ocrmypdf`; `write_fake` puts one there."""
    folder = tmp_path / "bin"
    folder.mkdir()
    monkeypatch.setenv("PATH", f"{folder}{os.pathsep}{os.environ['PATH']}")
    return folder


def write_fake(folder: Path, body: str) -> None:
    script = folder / "ocrmypdf"
    script.write_text(f"#!/bin/sh\n{body}\n")
    script.chmod(0o755)


@pytest.fixture
def source(tmp_path: Path) -> Path:
    path = tmp_path / "in.pdf"
    path.write_bytes(scanned_pdf([[Text(0.1, 0.1, "Total")]]))
    return path


def test_only_the_scanned_pages_are_sent_with_the_agreed_options(
    fake: Path, source: Path, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    calls = tmp_path / "calls.txt"
    # Copies its input to its output (the last two arguments), as OCRmyPDF does with a text
    # layer added, and repeats words of the document as OCRmyPDF's messages can.
    write_fake(
        fake,
        f'printf "%s\\n" "$@" > {calls}\n'
        'eval "out=\\${$#}"; eval "in=\\${$(($#-1))}"\n'
        f'cp "$in" "$out"; echo {WORDS}; echo {WORDS} >&2',
    )
    target = tmp_path / "out.pdf"
    caplog.set_level(logging.INFO, "app.modules.invoices.ocr")

    made = Ocr("eng", 30).make_text_copy(source, target, [2, 3], invoice=INVOICE)

    assert made and target.read_bytes() == source.read_bytes()
    assert calls.read_text().splitlines() == [
        "--skip-text",
        "--deskew",
        "--rotate-pages",
        "--pages",
        "2,3",
        "-l",
        "eng",
        "--output-type",
        "pdf",
        "--optimize",
        "0",
        "--jobs",
        "1",
        "--quiet",
        str(source),
        str(target),
    ]
    [line] = caplog.messages
    assert line.startswith(f"ocr invoice={INVOICE} pages=2 seconds=")
    assert WORDS not in caplog.text


@pytest.mark.parametrize(
    ("body", "reason"),
    [
        (f"echo {WORDS} >&2; exit 2", "exit 2"),  # e.g. a damaged or signed PDF
        ("exit 0", "exit 0"),  # claims success but wrote nothing
    ],
)
def test_a_failed_run_gives_no_copy_and_a_log_line_without_values(
    fake: Path,
    source: Path,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
    capfd: pytest.CaptureFixture[str],
    body: str,
    reason: str,
) -> None:
    write_fake(fake, body)

    assert not Ocr().make_text_copy(source, tmp_path / "out.pdf", [1], invoice=INVOICE)

    assert caplog.messages == [f"ocr failed, invoice={INVOICE}: {reason}"]
    output = capfd.readouterr()
    assert WORDS not in caplog.text + output.out + output.err
    assert str(source) not in caplog.text


def test_a_run_past_the_timeout_is_stopped_with_its_children(
    fake: Path, source: Path, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    pid = tmp_path / "child.pid"
    # Stands in for OCRmyPDF waiting on Tesseract: a child process that runs on. The timeout
    # leaves time for a first start of a new script, which macOS checks.
    write_fake(fake, f"sleep 60 &\necho $! > {pid}\nwait")
    started = time.monotonic()

    assert not Ocr("eng", 3).make_text_copy(source, tmp_path / "out.pdf", [1], invoice=INVOICE)

    assert time.monotonic() - started < 10
    assert caplog.messages == [f"ocr failed, invoice={INVOICE}: TimeoutExpired"]
    child = int(pid.read_text())
    for _ in range(50):  # the kill is delivered, the reaping may lag
        if subprocess.run(["ps", "-p", str(child)], capture_output=True).returncode:  # noqa: S603, S607
            break
        time.sleep(0.1)
    else:
        pytest.fail("OCR's child process was left running")


def test_without_ocrmypdf_installed_there_is_no_copy(
    tmp_path: Path, source: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("PATH", str(tmp_path / "empty"))

    assert not Ocr().make_text_copy(source, tmp_path / "out.pdf", [1], invoice=INVOICE)

    assert caplog.messages == [f"ocr failed, invoice={INVOICE}: FileNotFoundError"]


# Real OCR, in the intake worker's image. The first run builds it (minutes, needs network).


def docker(*args: str, stdin: bytes | None = None, timeout: float = 120) -> bytes:
    done = subprocess.run(  # noqa: S603
        ["docker", "compose", "-f", str(COMPOSE_FILE), "--profile", "ocr", *args],  # noqa: S607
        input=stdin,
        capture_output=True,
        timeout=timeout,
    )
    assert done.returncode == 0, done.stderr.decode(errors="replace")[-2000:]
    return done.stdout


@pytest.fixture(scope="module")
def ocr_image() -> None:
    docker("build", "ocr", timeout=1200)


def test_the_image_has_tesseract_5(ocr_image: None) -> None:
    version = docker("run", "--rm", "-T", "ocr", "tesseract", "--version").decode()
    assert version.startswith("tesseract 5."), version.splitlines()[:1]


def test_a_scanned_page_gets_words_that_locate_finds(ocr_image: None, tmp_path: Path) -> None:
    printed = [Text(0.1, 0.1, "Northwind Stationers", 14), Text(0.1, 0.2, "Order 5530", 14)]
    pictured = [Text(0.1, 0.1, "Invoice KV-4471", 16), Text(0.1, 0.2, "Total 9,350.00", 16)]
    writer = PdfWriter()
    for content in (digital_pdf([printed]), scanned_pdf([pictured])):
        writer.append(PdfReader(BytesIO(content)))
    original = BytesIO()
    writer.write(original)
    (tmp_path / "in.pdf").write_bytes(original.getvalue())
    assert scanned(page_texts(tmp_path / "in.pdf")) == [2]

    started = time.monotonic()
    copy = docker(
        "run",
        "--rm",
        "-T",
        "ocr",
        "sh",
        "-c",
        "cat > /tmp/in.pdf"
        " && python -m app.modules.invoices.ocr /tmp/in.pdf /tmp/out.pdf 2 >&2"
        " && cat /tmp/out.pdf",
        stdin=original.getvalue(),
        timeout=300,
    )
    print(f"real OCR of one page, container included: {time.monotonic() - started:.1f} s")
    (tmp_path / "out.pdf").write_bytes(copy)

    texts = page_texts(tmp_path / "out.pdf")
    assert len(texts) == 2 and scanned(texts) == []
    assert "Northwind" in texts[0] and "KV-4471" in texts[1]
    found = locate(
        Extraction.model_validate(
            {
                "fields": [
                    {"key": k, "label": k, "value": v, "confidence": None, "reason": ""}
                    for k, v in [("invoice_number", "KV-4471"), ("total", "9350"), ("po", "5530")]
                ],
                "line_item_columns": [],
                "line_items": [],
            }
        ),
        texts,
    )
    assert found.fields == {"invoice_number": 2, "total": 2, "po": 1}
