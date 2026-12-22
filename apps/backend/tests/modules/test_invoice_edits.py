"""Editing a result, its history and Read again, through the API with a real database
(FEAT-010 AC5-AC11, AC20; ADR-0025)."""

import json
import logging
import threading
import time
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.queue import CHECK_INVOICE
from app.models import AuditEvent, Invoice, InvoiceEdit
from app.modules.invoices.result import Extraction
from app.modules.invoices.stored import Located, fresh_result, metadata_for, search_text
from tests.conftest import Account, MakeMember, new_browser, sign_in

CLIENT = "/api/v1/client/invoices"
ADMIN = "/api/v1/admin/invoices"
# What the AI read. The values are unusual words, so a test can tell whether they leak.
EXTRACTION = {
    "fields": [
        {
            "key": "invoice_number",
            "label": "Invoice number",
            "value": "QUOKKA-4471",
            "confidence": None,
            "check": False,
            "reason": "",
        },
        {
            "key": "grand_total",
            "label": "Total",
            "value": "1,234.00",
            "confidence": None,
            "check": True,
            "reason": "Faint.",
        },
    ],
    "line_item_columns": [
        {"key": "description", "label": "Description"},
        {"key": "amount", "label": "Amount"},
    ],
    "line_items": [{"description": "Steel bolts", "amount": "1,234.00"}],
}


class Queue:
    """Stands in for RabbitMQ: records the jobs sent."""

    def __init__(self) -> None:
        self.jobs: list[tuple[str, tuple]] = []

    def send_task(self, name: str, args: tuple) -> None:
        self.jobs.append((name, args))


@pytest.fixture
def queue(app: FastAPI) -> Queue:
    app.state.queue = queue = Queue()
    return queue


@pytest.fixture
def member(client: TestClient, make_member: MakeMember) -> Account:
    member = make_member()
    sign_in(client, "client", member)
    return member


def make_invoice(db: Session, owner: Account, *, status: str = "done") -> UUID:
    """An invoice read before this test, straight into the database."""
    assert owner.organization_id is not None
    invoice = Invoice(
        organization_id=owner.organization_id,
        uploaded_by=owner.user_id,
        file_name="acme-4471.pdf",
        search_text="acme-4471.pdf",
        file_size=1000,
        page_count=2,
    )
    db.add(invoice)
    db.flush()
    if status == "done":
        invoice.finished_at = datetime.now(UTC)
        located = Located(fields={"invoice_number": 1}, lines=[2])
        result = fresh_result(Extraction.model_validate(EXTRACTION), located, metadata_for(invoice))
        invoice.result = result
        invoice.search_text = search_text(invoice.file_name, result)
    invoice.status = status
    if status == "failed":
        invoice.failure_reason = "Reading failed."
    db.commit()
    return invoice.id


@pytest.fixture
def invoice(db: Session, member: Account) -> UUID:
    return make_invoice(db, member)


def patch(client: TestClient, invoice_id: UUID, *ops: dict[str, Any], version: int = 1, **kw: Any):
    return client.patch(
        f"{CLIENT}/{invoice_id}/result", json={"version": version, "ops": list(ops)}, **kw
    )


def set_number(value: str) -> dict[str, Any]:
    return {"op": "set_field", "key": "invoice_number", "value": value}


def stored(db: Session, invoice_id: UUID) -> Invoice:
    db.expire_all()
    found = db.get(Invoice, invoice_id)
    assert found is not None
    return found


def history(db: Session, invoice_id: UUID) -> list[InvoiceEdit]:
    db.expire_all()
    query = select(InvoiceEdit).where(InvoiceEdit.invoice_id == invoice_id)
    return list(db.scalars(query.order_by(InvoiceEdit.id)))


# AC5, AC6 ------------------------------------------------------------------------------


def test_the_ops_are_applied_in_order_and_the_new_result_is_returned(
    client: TestClient, invoice: UUID, db: Session
) -> None:
    before = client.get(f"{CLIENT}/{invoice}").json()["result"]
    response = patch(
        client,
        invoice,
        set_number("QUOKKA-4471-A"),
        {"op": "add_column", "key": "hsn_code", "label": "HSN", "after": "description"},
        {"op": "set_cell", "row": 0, "column": "hsn_code", "value": "7318"},
    )

    assert response.status_code == 200, response.text
    result = response.json()
    assert result == client.get(f"{CLIENT}/{invoice}").json()["result"]
    assert result["version"] == 2
    assert result["prediction"] == before["prediction"]
    assert result["moderated"]["fields"][0]["value"] == "QUOKKA-4471-A"
    assert result["moderated"]["line_items"][0]["values"]["hsn_code"] == "7318"
    assert result["metadata"]["edited_by"]["kind"] == "user"
    assert result["metadata"]["edited_by_name"] == "Alex Example"


def test_a_bad_op_leaves_nothing_changed(client: TestClient, invoice: UUID, db: Session) -> None:
    before = client.get(f"{CLIENT}/{invoice}").json()["result"]
    response = patch(
        client,
        invoice,
        set_number("changed"),
        {"op": "remove_field", "key": "grand_total"},
        {"op": "remove_row", "row": 7},
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "Change 3 cannot be applied: the row does not exist."
    assert client.get(f"{CLIENT}/{invoice}").json()["result"] == before
    assert history(db, invoice) == []


# AC7 -----------------------------------------------------------------------------------


def test_a_stale_version_is_refused_without_change(
    client: TestClient, invoice: UUID, db: Session
) -> None:
    assert patch(client, invoice, set_number("first")).status_code == 200
    response = patch(client, invoice, set_number("second"), version=1)

    assert response.status_code == 409
    assert response.json()["detail"] == "Changed by someone else. The latest version is shown."
    result = client.get(f"{CLIENT}/{invoice}").json()["result"]
    assert (result["version"], result["moderated"]["fields"][0]["value"]) == (2, "first")
    assert len(history(db, invoice)) == 1


def test_two_edits_sent_at_one_version_give_one_success_and_one_conflict(
    client: TestClient, invoice: UUID, db: Session
) -> None:
    # Hold the row, so both requests are waiting for it before either reads the version.
    db.execute(select(Invoice).where(Invoice.id == invoice).with_for_update())
    statuses: list[int] = []

    def send(value: str) -> None:
        statuses.append(patch(client, invoice, set_number(value)).status_code)

    threads = [threading.Thread(target=send, args=(v,)) for v in ("left", "right")]
    for thread in threads:
        thread.start()
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    deadline = time.monotonic() + 10
    try:
        while True:
            # Inside a transaction pg_stat_activity is read once and kept: clear that copy.
            db.execute(text("SELECT pg_stat_clear_snapshot()"))
            if db.scalar(waiting) >= 2:
                break
            assert time.monotonic() < deadline, "the requests never waited for the lock"
            time.sleep(0.02)
    finally:
        db.commit()
        for thread in threads:
            thread.join(10)

    assert sorted(statuses) == [200, 409]
    found = stored(db, invoice)
    assert found.result is not None
    assert found.result["version"] == 2
    assert len(history(db, invoice)) == 1


# AC8 -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "op",
    [
        {"op": "set_field", "key": "wombat_secret", "value": "x"},
        {"op": "set_field", "key": "Wombat Secret", "value": "x"},
        {"op": "set_field", "key": "invoice_number", "value": "WOMBAT" * 400},
        {
            "op": "add_field",
            "key": "grand_total",
            "label": "WOMBAT",
            "value": "WOMBAT",
            "page": 1,
            "box": None,
        },
        {
            "op": "add_field",
            "key": "x",
            "label": "WOMBAT" * 20,
            "value": None,
            "page": 1,
            "box": None,
        },
        {"op": "add_row", "after": None, "values": {"wombat_secret": "WOMBAT"}},
        {"op": "add_row", "after": None, "values": {"Wombat Secret": "WOMBAT"}},
        {"op": "set_field", "key": "invoice_number", "value": "WOMBAT", "page": 3},
        {"op": "wombat_secret"},
    ],
)
def test_rejected_input_is_never_returned_or_logged(
    client: TestClient,
    invoice: UUID,
    db: Session,
    op: dict[str, Any],
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.DEBUG):
        response = patch(client, invoice, op)

    assert response.status_code == 422
    assert response.headers["content-type"] == "application/problem+json"
    assert "wombat" not in response.text.lower()
    assert "wombat" not in caplog.text.lower()
    assert history(db, invoice) == []


def test_more_than_fifty_ops_are_refused(client: TestClient, invoice: UUID) -> None:
    assert patch(client, invoice, *[set_number("x")] * 51).status_code == 422


# AC9 -----------------------------------------------------------------------------------


def test_who_may_edit(
    client: TestClient,
    invoice: UUID,
    member: Account,
    admin: Account,
    make_member: MakeMember,
    db: Session,
) -> None:
    visitor = new_browser(client)
    assert patch(visitor, invoice, set_number("x")).status_code == 401
    assert visitor.get(f"{CLIENT}/{invoice}/edits").status_code == 401
    assert visitor.post(f"{CLIENT}/{invoice}/read-again").status_code == 401
    assert visitor.patch(f"{ADMIN}/{invoice}/result", json={}).status_code == 401

    stranger = new_browser(client)
    sign_in(stranger, "client", make_member())
    assert patch(stranger, invoice, set_number("x")).status_code == 404
    assert stranger.get(f"{CLIENT}/{invoice}/edits").status_code == 404
    assert stranger.post(f"{CLIENT}/{invoice}/read-again").status_code == 404
    # A client session is no admin session.
    assert stranger.patch(f"{ADMIN}/{invoice}/result", json={}).status_code == 401

    other_site = {"headers": {"origin": "https://evil.example"}}
    assert patch(client, invoice, set_number("x"), **other_site).status_code == 403
    assert client.post(f"{CLIENT}/{invoice}/read-again", **other_site).status_code == 403

    colleague = new_browser(client)
    sign_in(colleague, "client", make_member(member.organization_id))
    assert patch(colleague, invoice, set_number("by a colleague")).status_code == 200

    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    response = boss.patch(
        f"{ADMIN}/{invoice}/result", json={"version": 2, "ops": [set_number("by support")]}
    )
    assert response.status_code == 200, response.text
    metadata = response.json()["metadata"]
    assert metadata["edited_by"] == {"kind": "admin", "id": str(admin.user_id)}
    assert metadata["edited_by_name"] == "Alex Example"
    assert [e.actor_kind for e in history(db, invoice)] == ["user", "admin"]


def test_an_invoice_without_a_result_cannot_be_edited(
    client: TestClient, member: Account, db: Session
) -> None:
    refusals = {
        "queued": "This invoice is being read again.",
        # Never read: nothing is being read again, there is just nothing to edit (BUG-013).
        "failed": "This invoice has no result to edit.",
    }
    for status, detail in refusals.items():
        invoice = make_invoice(db, member, status=status)
        response = patch(client, invoice, set_number("x"))
        assert response.status_code == 409
        assert response.json()["detail"] == detail
    assert patch(client, uuid4(), set_number("x")).status_code == 404


# AC10 ----------------------------------------------------------------------------------


def test_search_finds_the_new_and_the_old_value(client: TestClient, invoice: UUID) -> None:
    assert patch(client, invoice, set_number("PLATYPUS-9")).status_code == 200

    for words in ("PLATYPUS-9", "QUOKKA-4471"):
        found = client.get(CLIENT, params={"search": words}).json()["items"]
        assert [item["id"] for item in found] == [str(invoice)]


# AC11 ----------------------------------------------------------------------------------


def test_every_change_is_in_the_history_both_portals_read(
    client: TestClient, invoice: UUID, admin: Account, db: Session
) -> None:
    patch(client, invoice, set_number("A"), {"op": "remove_field", "key": "grand_total"})
    patch(client, invoice, set_number("B"), version=2)

    rows = history(db, invoice)
    assert [(r.version, r.path, r.before, r.after) for r in rows] == [
        (2, "fields.invoice_number.value", "QUOKKA-4471", "A"),
        (2, "fields.grand_total.removed", False, True),
        (3, "fields.invoice_number.value", "A", "B"),
    ]

    first = client.get(f"{CLIENT}/{invoice}/edits", params={"limit": 2}).json()
    assert first["total"] == 3
    assert [e["path"] for e in first["items"]] == [
        "fields.invoice_number.value",
        "fields.grand_total.removed",
    ]
    newest = first["items"][0]
    assert newest["version"] == 3
    assert (newest["before"], newest["after"]) == ("A", "B")
    assert newest["actor"]["kind"] == "user"
    assert newest["actor"]["name"] == "Alex Example"
    assert newest["at"]
    rest = client.get(f"{CLIENT}/{invoice}/edits", params={"before": first["next"]}).json()
    assert [e["version"] for e in rest["items"]] == [2]
    assert (rest["next"], rest["total"]) == (None, None)

    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    every = boss.get(f"{ADMIN}/{invoice}/edits").json()
    assert [e["id"] for e in every["items"]] == [str(r.id) for r in reversed(rows)]

    events = db.scalars(
        select(AuditEvent).where(AuditEvent.action == "invoice.edited").order_by(AuditEvent.id)
    ).all()
    assert [e.details for e in events] == [
        {"version": 2, "changes": 2},
        {"version": 3, "changes": 1},
    ]


# AC20 ----------------------------------------------------------------------------------


def test_read_again_keeps_the_result_and_records_the_old_reading(
    client: TestClient, invoice: UUID, member: Account, queue: Queue, db: Session
) -> None:
    patch(client, invoice, set_number("edited"))
    before = stored(db, invoice).result
    assert before is not None

    response = client.post(f"{CLIENT}/{invoice}/read-again")

    assert response.status_code == 202, response.text
    assert response.json()["status"] == "queued"
    assert response.json()["result"]["moderated"]["fields"][0]["value"] == "edited"
    found = stored(db, invoice)
    assert (found.status, found.attempt, found.result) == ("queued", 2, before)
    assert queue.jobs == [(CHECK_INVOICE, (str(invoice), 2, queue.jobs[0][1][2]))]
    last = history(db, invoice)[-1]
    assert (last.path, last.version, last.after) == ("prediction", 2, None)
    assert last.before == before["prediction"]
    event = db.scalars(select(AuditEvent).where(AuditEvent.action == "invoice.read_again")).one()
    assert (event.actor_id, event.target_id, event.details) == (member.user_id, invoice, {})

    # While it is read again, it can be neither edited nor read again.
    assert patch(client, invoice, set_number("x"), version=2).status_code == 409
    assert client.post(f"{CLIENT}/{invoice}/read-again").status_code == 409


def test_an_admin_can_read_again(
    client: TestClient, invoice: UUID, admin: Account, queue: Queue, db: Session
) -> None:
    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    response = boss.post(f"{ADMIN}/{invoice}/read-again")

    assert response.status_code == 202, response.text
    assert response.json()["organization"]["id"]
    assert history(db, invoice)[-1].actor_kind == "admin"
    assert len(queue.jobs) == 1


def test_only_a_done_invoice_is_read_again_and_retry_is_unchanged(
    client: TestClient, member: Account, queue: Queue, db: Session, invoice: UUID
) -> None:
    failed = make_invoice(db, member, status="failed")
    response = client.post(f"{CLIENT}/{failed}/read-again")
    assert response.status_code == 409
    assert response.json()["detail"] == "Only a finished invoice can be read again."
    assert client.post(f"{CLIENT}/{invoice}/retry").status_code == 409

    retried = client.post(f"{CLIENT}/{failed}/retry")
    assert retried.status_code == 202
    assert retried.json()["result"] is None
    assert history(db, failed) == []
    assert len(queue.jobs) == 1


# FEAT-011: made tables (AC6-AC8, AC11, AC12) -------------------------------------------


def make_table(key: str = "tax_summary", **changes: Any) -> dict[str, Any]:
    return {
        "op": "add_table",
        "key": key,
        "label": "Tax summary",
        "page": 2,
        "box": {"x": 0.1, "y": 0.4, "w": 0.8, "h": 0.2},
        "columns": [{"key": "hsn", "label": "HSN"}, {"key": "rate", "label": "Rate"}],
        "rows": [{"hsn": "NUMBAT-9965", "rate": "18%"}],
        **changes,
    }


def test_a_table_is_made_edited_found_and_kept_in_the_history(
    client: TestClient, invoice: UUID, db: Session
) -> None:
    made = patch(client, invoice, make_table())
    assert made.status_code == 200, made.text
    table = made.json()["moderated"]["tables"][0]
    assert (table["key"], table["page"], table["source"]) == ("tax_summary", 2, "user")
    assert table["rows"][0]["values"] == {"hsn": "NUMBAT-9965", "rate": "18%"}

    edited = patch(
        client,
        invoice,
        {"op": "set_cell", "table": "tax_summary", "row": 0, "column": "rate", "value": "5%"},
        {"op": "rename", "of": "table", "key": "tax_summary", "label": "GST"},
        version=2,
    )
    assert edited.status_code == 200, edited.text
    result = client.get(f"{CLIENT}/{invoice}").json()["result"]
    assert result == edited.json()
    table = result["moderated"]["tables"][0]
    assert (table["label"], table["is_edited"]) == ("GST", True)
    assert table["rows"][0]["values"]["rate"] == "5%"

    assert [(r.version, r.path, r.before) for r in history(db, invoice)] == [
        (2, "tables.tax_summary", None),
        (3, "tables.tax_summary.rows.0.values.rate", "18%"),
        (3, "tables.tax_summary.label", "Tax summary"),
    ]
    assert history(db, invoice)[0].after["rows"][0]["values"]["hsn"] == "NUMBAT-9965"

    found = client.get(CLIENT, params={"search": "NUMBAT-9965"}).json()["items"]
    assert [item["id"] for item in found] == [str(invoice)]
    assert patch(client, invoice, {"op": "remove_table", "key": "tax_summary"}, version=3)
    assert client.get(CLIENT, params={"search": "NUMBAT-9965"}).json()["items"] == []


@pytest.mark.parametrize(
    ("op", "reason"),
    [
        (make_table(), "a table with this key exists"),
        (make_table("other", page=3), "the page is not in the PDF"),
        (
            make_table("other", rows=[{"hsn": "WOMBAT"}] * 501),
            "a table holds at most 500 rows",
        ),
        (
            {"op": "add_row", "table": "wombat", "after": None, "values": {}},
            "the table does not exist",
        ),
    ],
)
def test_a_table_op_that_does_not_fit_is_refused_with_fixed_text(
    client: TestClient, invoice: UUID, db: Session, op: dict[str, Any], reason: str
) -> None:
    assert patch(client, invoice, make_table()).status_code == 200
    response = patch(client, invoice, op, version=2)

    # 422, never 409: a conflict means someone else changed the invoice.
    assert response.status_code == 422
    assert response.json()["detail"] == f"Change 1 cannot be applied: {reason}."
    assert "wombat" not in response.text.lower()
    assert len(history(db, invoice)) == 1


def test_an_admin_can_make_and_edit_a_table(
    client: TestClient, invoice: UUID, admin: Account, db: Session
) -> None:
    boss = new_browser(client)
    sign_in(boss, "admin", admin)
    url = f"{ADMIN}/{invoice}/result"
    made = boss.patch(url, json={"version": 1, "ops": [make_table()]})
    assert made.status_code == 200, made.text
    add = {"op": "add_row", "table": "tax_summary", "after": 0, "values": {"hsn": "9971"}}
    edited = boss.patch(url, json={"version": 2, "ops": [add]})
    assert edited.status_code == 200, edited.text
    rows = edited.json()["moderated"]["tables"][0]["rows"]
    assert [r["values"].get("hsn") for r in rows] == ["NUMBAT-9965", "9971"]
    assert [(e.actor_kind, e.path) for e in history(db, invoice)] == [
        ("admin", "tables.tax_summary"),
        ("admin", "tables.tax_summary.rows.1"),
    ]


def test_tables_of_another_organization_are_out_of_reach(
    client: TestClient, invoice: UUID, make_member: MakeMember, db: Session
) -> None:
    stranger = new_browser(client)
    sign_in(stranger, "client", make_member())
    assert patch(stranger, invoice, make_table()).status_code == 404
    assert history(db, invoice) == []
    assert "tables" not in client.get(f"{CLIENT}/{invoice}").json()["result"]["moderated"]


TWO_MB = 2 * 1024 * 1024


def padded(size: int) -> bytes:
    """A valid edit body of exactly `size` bytes: one small op, then spaces."""
    body = json.dumps({"version": 1, "ops": [set_number("PADDED")]}).encode()
    return body + b" " * (size - len(body))


@pytest.mark.parametrize("portal", ["client", "admin"])
def test_an_edit_body_over_2_mb_is_refused(
    client: TestClient, invoice: UUID, admin: Account, db: Session, portal: str
) -> None:
    caller, base = client, CLIENT
    if portal == "admin":
        caller = new_browser(client)
        sign_in(caller, "admin", admin)
        base = ADMIN
    url = f"{base}/{invoice}/result"
    headers = {"content-type": "application/json"}

    # By its stated length.
    response = caller.patch(url, content=padded(TWO_MB + 1), headers=headers)
    assert response.status_code == 413
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json()["detail"] == "The change is larger than 2 MB."
    assert "PADDED" not in response.text

    # Without a length: counted while it is read.
    def chunks() -> Iterator[bytes]:
        body = padded(TWO_MB + 1)
        for start in range(0, len(body), 64 * 1024):
            yield body[start : start + 64 * 1024]

    response = caller.patch(url, content=chunks(), headers=headers)
    assert response.status_code == 413
    assert response.json()["detail"] == "The change is larger than 2 MB."
    assert history(db, invoice) == []

    # 2 MB itself is allowed.
    response = caller.patch(url, content=padded(TWO_MB), headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["moderated"]["fields"][0]["value"] == "PADDED"


def test_a_bad_edit_body_is_still_a_validation_problem(client: TestClient, invoice: UUID) -> None:
    url = f"{CLIENT}/{invoice}/result"
    headers = {"content-type": "application/json"}
    response = client.patch(url, content=b'{"version": 1, "ops": [', headers=headers)
    assert response.status_code == 422
    assert response.json()["detail"] == "The request is not valid."
