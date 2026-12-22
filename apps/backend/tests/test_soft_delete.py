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

# The third (ADR-0024, approved with FEAT-005): the backup scripts remove old backups, and a run
# removes its own unfinished folder and those of killed runs (ADR-0029). Never a record or an
# uploaded file.
BACKUP = APP.parents[1] / "backup"
REMOVES = re.compile(r"\b(rm|rmdir|unlink|shred|truncate)\b|-delete\b")
BACKUP_REMOVALS = {
    "backup.sh": ["trap 'rm -rf \"$tmp\"' EXIT"],
    "premigrate.sh": ["trap 'rm -rf \"$tmp\"' EXIT"],
    "lib.sh": [
        # What a killed run left (ADR-0029, agreed by the human).
        'if rm -rf "${BACKUPS:?}/${dir##*/}" 2>/dev/null; then',
        'rm -rf "${BACKUPS:?}/${1:?}" && log "pruned name=$1"',
    ],
}


def test_backup_scripts_remove_only_old_backups() -> None:
    found: dict[str, list[str]] = {}
    for path in sorted(BACKUP.glob("*.sh")):
        for line in path.read_text().splitlines():
            code = line.split("#")[0] if line.lstrip().startswith("#") else line
            if REMOVES.search(code):
                found.setdefault(path.name, []).append(line.strip())
    assert found == BACKUP_REMOVALS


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
