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

    def delete(self, invoice_id: UUID) -> None:
        self.path(invoice_id).unlink(missing_ok=True)
