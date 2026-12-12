"""ADR-0019: nothing is removed for good. A record is switched off or marked, never deleted."""

import re
from pathlib import Path

from fastapi import FastAPI
from fastapi.routing import APIRoute

APP = Path(__file__).resolve().parents[1] / "app"
# A session's or a query's delete, a DELETE statement, a TRUNCATE or a DROP outside migrations.
HARD = re.compile(r"\.delete\(|\bdelete\(\s*[A-Z]|\bDELETE\s+FROM\b|\bTRUNCATE\b", re.IGNORECASE)
# Sessions and sign-in counters live in Redis and expire; removing them deletes no record.
REDIS = re.compile(r"\bredis\.delete\(")
# The one file removal: an upload that failed before its invoice was saved leaves a file no record
# points to. Nothing anyone could see is lost.
UNSAVED_UPLOAD = {"core/storage.py", "modules/invoices/router.py"}
STORAGE = re.compile(r"def delete\(self, invoice_id|storage\.delete, invoice\.id")
# The second (ADR-0021, approved with FEAT-004): an imported message whose transaction failed
# leaves files no record points to. Only that removal of the importer's own saved files.
UNSAVED_IMPORT = {"modules/mailboxes/importer.py"}
IMPORT_STORAGE = re.compile(r"^self\._storage\.delete\(invoice_id\)$")


def test_no_endpoint_deletes(app: FastAPI) -> None:
    deleting = [
        route.path
        for route in app.routes
        if isinstance(route, APIRoute) and "DELETE" in route.methods
    ]
    assert deleting == []


def test_no_code_deletes_a_record() -> None:
    found = [
        f"{path.relative_to(APP)}:{number}: {line.strip()}"
        for path in APP.rglob("*.py")
        if "migrations" not in path.parts
        for number, line in enumerate(path.read_text().splitlines(), 1)
        if HARD.search(line)
        and not REDIS.search(line)
        and not (str(path.relative_to(APP)) in UNSAVED_UPLOAD and STORAGE.search(line))
        and not (
            str(path.relative_to(APP)) in UNSAVED_IMPORT and IMPORT_STORAGE.search(line.strip())
        )
    ]
    assert found == []
