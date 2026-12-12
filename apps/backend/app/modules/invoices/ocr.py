"""A copy of a scanned PDF with an invisible text layer, made by OCRmyPDF and Tesseract (ADR-0026).

Runs in the intake worker only, never in `async def`: OCR takes seconds a page. A failure is
logged and skipped, never retried: the invoice is still read, and those values get no page.

`python -m app.modules.invoices.ocr IN OUT PAGES` makes a copy by hand, e.g. in the `ocr` image:
PAGES is a comma-separated list of 1-based page numbers.
"""

import logging
import os
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

logger = logging.getLogger(__name__)

COMMAND = "ocrmypdf"


class Ocr:
    def __init__(self, languages: str = "eng", timeout: float = 240) -> None:
        self._languages = languages
        self._timeout = timeout

    def make_text_copy(
        self, source: Path, target: Path, pages: list[int], *, invoice: object = "-"
    ) -> bool:
        """Writes `source` with a text layer on `pages` to `target`. False when it could not.

        Pages that already have text are left as they are (`--skip-text`). `invoice` names the
        invoice in the log; nothing from the file is ever logged.
        """
        command = [
            COMMAND,
            "--skip-text",
            "--deskew",
            "--rotate-pages",
            "--pages",
            ",".join(str(page) for page in pages),
            "-l",
            self._languages,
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
        started = time.monotonic()
        # Its own temporary files go here, so even a killed run leaves nothing behind.
        with tempfile.TemporaryDirectory(prefix="ocr-") as scratch:
            try:
                code = _run(command, {**os.environ, "TMPDIR": scratch}, self._timeout)
            except (OSError, subprocess.TimeoutExpired) as error:
                logger.warning("ocr failed, invoice=%s: %s", invoice, type(error).__name__)
                return False
        if code != 0 or not target.is_file() or target.stat().st_size == 0:
            # OCRmyPDF's exit codes say why (e.g. 2 bad input, 8 encrypted, 9 signed).
            logger.warning("ocr failed, invoice=%s: exit %s", invoice, code)
            return False
        logger.info(
            "ocr invoice=%s pages=%s seconds=%.1f", invoice, len(pages), time.monotonic() - started
        )
        return True


def _run(command: list[str], environment: dict[str, str], timeout: float) -> int:
    """The exit code. Output is dropped: it can quote the document's words.

    It runs in its own process group, so a timeout, or the task's own time limit raised in the
    middle of the wait, stops Tesseract as well as OCRmyPDF.
    """
    process = subprocess.Popen(  # noqa: S603 - a fixed command; the paths are our own
        command,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        env=environment,
        start_new_session=True,
    )
    try:
        return process.wait(timeout=timeout)
    finally:
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    source, target, pages = sys.argv[1:]
    made = Ocr().make_text_copy(Path(source), Path(target), [int(p) for p in pages.split(",")])
    sys.exit(0 if made else 1)
