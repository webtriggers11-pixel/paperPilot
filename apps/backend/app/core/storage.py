import os
from pathlib import Path
from typing import BinaryIO
from uuid import UUID


class FileStorage:
    """Uploaded PDFs, named by invoice ID and never by the uploaded name (ADR-0009)."""

    def __init__(self, root: Path) -> None:
        self._root = root

    def path(self, invoice_id: UUID) -> Path:
        return self._root / f"{invoice_id}.pdf"

    def text_copy_path(self, invoice_id: UUID) -> Path:
        """The copy of a PDF with scanned pages, given a text layer by OCR (ADR-0026)."""
        return self._root / f"{invoice_id}.ocr.pdf"

    def save(self, invoice_id: UUID, source: BinaryIO) -> None:
        self._write(self.path(invoice_id), source)

    def save_text_copy(self, invoice_id: UUID, path: Path) -> None:
        """Keeps the OCR'd copy made at `path`; the upload is never overwritten (ADR-0019)."""
        with path.open("rb") as source:
            self._write(self.text_copy_path(invoice_id), source)

    def _write(self, target: Path, source: BinaryIO) -> None:
        unfinished = target.with_suffix(".part")
        with unfinished.open("wb") as file:
            while block := source.read(1024 * 1024):
                file.write(block)
            # The database is about to promise that this file exists.
            file.flush()
            os.fsync(file.fileno())
        unfinished.replace(target)
        # The new name lives in the folder: without this a power cut can lose it (BUG-009).
        folder = os.open(self._root, os.O_RDONLY)
        try:
            os.fsync(folder)
        finally:
            os.close(folder)

    def delete(self, invoice_id: UUID) -> None:
        """Removes a file no invoice points to, finished or not."""
        target = self.path(invoice_id)
        target.unlink(missing_ok=True)
        target.with_suffix(".part").unlink(missing_ok=True)
