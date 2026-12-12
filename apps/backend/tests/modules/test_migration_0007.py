"""Migration 0007 on a database holding every old result shape (FEAT-010 AC13, ADR-0025)."""

import importlib.util
import json
from collections.abc import Iterator
from types import ModuleType
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Invoice
from app.modules.invoices.result import Extraction
from app.modules.invoices.stored import StoredResult, read_stored
from tests.conftest import BACKEND, DATABASE
from tests.modules.test_stored import OLD_SHAPES

MIGRATION = BACKEND / "migrations" / "versions" / "0007_invoice_review.py"
MANY = 1203  # more than two batches of 500


def migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_0007", MIGRATION)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def at_0006(database_url: str) -> Iterator[tuple[Engine, Config]]:
    """A database of its own, migrated to 0006 only (`database_url` starts the server)."""
    name = f"test_{uuid4().hex}"
    server = create_engine(f"{DATABASE}/test", isolation_level="AUTOCOMMIT")
    with server.connect() as connection:
        connection.execute(text(f"CREATE DATABASE {name}"))
    config = Config(BACKEND / "alembic.ini")
    config.attributes["url"] = f"{DATABASE}/{name}"
    command.upgrade(config, "0006")
    engine = create_engine(f"{DATABASE}/{name}")
    yield engine, config
    engine.dispose()
    with server.connect() as connection:
        connection.execute(text(f"DROP DATABASE {name} WITH (FORCE)"))
    server.dispose()


INSERT = text(
    """
    INSERT INTO invoices (organization_id, uploaded_by, file_name, file_size, page_count, status,
                          failure_reason, result, model, prompt_id, finished_at)
    VALUES (:organization, :user, :file_name, 2048, :pages, :status, :reason,
            CAST(:result AS jsonb), 'gemini-4-hydrogen', :prompt,
            CASE WHEN :finished THEN now() END)
    RETURNING id
    """
)


def arrange(engine: Engine) -> dict[str, Any]:
    """One done invoice of each old shape, a failed one, a queued one and many done ones."""
    with engine.begin() as db:
        organization = db.scalar(
            text("INSERT INTO organizations (name, country) VALUES ('Acme', 'IN') RETURNING id")
        )
        user = db.scalar(
            text(
                "INSERT INTO users (organization_id, email, full_name, password_hash, role) "
                "VALUES (:o, 'a@example.com', 'Alex', 'x', 'member') RETURNING id"
            ),
            {"o": organization},
        )
        prompt = db.scalar(
            text(
                "INSERT INTO prompts (organization_id, version, body, created_by) "
                "VALUES (:o, 1, 'Read it.', :u) RETURNING id"
            ),
            {"o": organization, "u": user},
        )

        def add(status: str, result: dict[str, Any] | None, **row: Any) -> UUID:
            values = {
                "organization": organization,
                "user": user,
                "file_name": f"{status}.pdf",
                "pages": 2,
                "status": status,
                "finished": status in {"done", "failed"},
                "reason": None,
                "result": None if result is None else json.dumps(result),
                "prompt": prompt,
                **row,
            }
            return db.scalar(INSERT, values)

        shapes = {k: add("done", old, file_name=f"{k}.pdf") for k, old in OLD_SHAPES.items()}
        failed = add("failed", None, reason="The AI service could not process this invoice.")
        queued = add("queued", None, pages=None)
        for _ in range(MANY):
            add("done", OLD_SHAPES["v2"])
    return {"shapes": shapes, "failed": failed, "queued": queued}


def results(engine: Engine) -> dict[UUID, Any]:
    with engine.connect() as db:
        return dict(db.execute(text("SELECT id, result FROM invoices")).all())


def test_old_results_become_the_third_shape_once_and_go_back_on_downgrade(
    at_0006: tuple[Engine, Config],
) -> None:
    engine, config = at_0006
    made = arrange(engine)

    command.upgrade(config, "0007")

    # The conversion frozen in the migration reads each old shape as `read_stored` does.
    with Session(engine) as session:
        for shape, invoice_id in made["shapes"].items():
            invoice = session.get(Invoice, invoice_id)
            assert invoice is not None
            assert "prediction" in invoice.result, shape
            assert StoredResult.model_validate(invoice.result) == read_stored(
                OLD_SHAPES[shape], invoice
            ), shape
    upgraded = results(engine)
    assert upgraded[made["failed"]] is None and upgraded[made["queued"]] is None
    with engine.connect() as db:
        left = db.scalar(
            text(
                "SELECT count(*) FROM invoices "
                "WHERE status = 'done' AND result -> 'prediction' IS NULL"
            )
        )
        done = db.scalar(text("SELECT count(*) FROM invoices WHERE status = 'done'"))
    assert (left, done) == (0, len(OLD_SHAPES) + MANY)

    # A second run of the data step finds nothing to change.
    with engine.begin() as db:
        assert migration().convert_rows(db) == 0
    assert results(engine) == upgraded

    # Done means read; a Read again may keep a result on an unfinished invoice.
    with engine.begin() as db:
        db.execute(
            text("UPDATE invoices SET status = 'extracting' WHERE id = :id"),
            {"id": made["shapes"]["v2"]},
        )
    with pytest.raises(IntegrityError), engine.begin() as db:
        db.execute(
            text("UPDATE invoices SET result = NULL WHERE id = :id"),
            {"id": made["shapes"]["four columns"]},
        )

    # A person's edits and their history, which a downgrade loses (Q9).
    edited_id = made["shapes"]["confidence numbers"]
    edited = dict(upgraded[edited_id])
    edited["moderated"]["fields"][0]["removed"] = True
    edited["moderated"]["fields"][1]["value"] = "Kaveri Paper"
    edited["moderated"]["fields"][1]["is_edited"] = True
    with engine.begin() as db:
        db.execute(
            text("UPDATE invoices SET result = CAST(:r AS jsonb) WHERE id = :id"),
            {"r": json.dumps(edited), "id": edited_id},
        )
        db.execute(
            text(
                "INSERT INTO invoice_edits (invoice_id, organization_id, actor_kind, actor_id, "
                "version, path, before, after) "
                "SELECT id, organization_id, 'user', uploaded_by, 1, 'fields.supplier_name.value', "
                "'\"Kaveri\"', '\"Kaveri Paper\"' FROM invoices WHERE id = :id"
            ),
            {"id": edited_id},
        )

    command.downgrade(config, "0006")

    downgraded = results(engine)
    # The re-read in progress loses the result the old rule cannot hold.
    assert downgraded[made["shapes"]["v2"]] is None
    assert downgraded[made["shapes"]["four columns"]] == Extraction.model_validate(
        OLD_SHAPES["four columns"]
    ).model_dump(mode="json")
    assert downgraded[edited_id] == {
        "fields": [
            {
                "key": "supplier_name",
                "label": "Supplier",
                "value": "Kaveri Paper",
                "confidence": 98,
                "check": False,
                "reason": "",
            }
        ],
        "line_item_columns": [],
        "line_items": [],
    }
    assert "invoice_edits" not in inspect(engine).get_table_names()
    # The old rule is back: a result exactly when done.
    with pytest.raises(IntegrityError), engine.begin() as db:
        db.execute(
            text("UPDATE invoices SET status = 'queued' WHERE id = :id"),
            {"id": made["shapes"]["four columns"]},
        )
