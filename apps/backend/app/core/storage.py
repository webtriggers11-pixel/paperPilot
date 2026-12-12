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

    def save(self, invoice_id: UUID, source: BinaryIO) -> None:
        target = self.path(invoice_id)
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
