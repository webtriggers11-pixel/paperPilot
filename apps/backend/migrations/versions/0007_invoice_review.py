"""invoice review: the edit history, "done means read", and results in the third shape

The conversion below is a frozen copy of `read_stored` for the old shapes (ADR-0016, ADR-0025).
It imports no application code, so later changes to the models cannot change what this
migration does. A test checks that both give the same result.
"""

import json
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.engine import Connection

revision = "0007"
down_revision = "0006"

BATCH = 500
DOUBTFUL_BELOW = 70
OLD_COLUMNS = {
    "description": "Description",
    "quantity": "Quantity",
    "unit_price": "Unit price",
    "amount": "Amount",
}

OLD_ROWS = sa.text(
    """
    SELECT id, result, file_name, file_size, page_count, mailbox_id, created_at, finished_at,
           model, prompt_id
      FROM invoices
     WHERE status = 'done' AND result -> 'prediction' IS NULL AND id > :last
     ORDER BY id
     LIMIT :batch
    """
)
NEW_ROWS = sa.text(
    """
    SELECT id, result
      FROM invoices
     WHERE status = 'done' AND result -> 'prediction' IS NOT NULL AND id > :last
     ORDER BY id
     LIMIT :batch
    """
)
SAVE = sa.text("UPDATE invoices SET result = CAST(:result AS jsonb) WHERE id = :id")


def _label(key: str) -> str:
    return OLD_COLUMNS.get(key, key.replace("_", " ").capitalize())


def _old_order(key: str) -> int:
    return list(OLD_COLUMNS).index(key) if key in OLD_COLUMNS else len(OLD_COLUMNS)


def _when(moment: Any) -> str | None:
    return None if moment is None else moment.isoformat()


def convert(old: dict[str, Any], row: Any) -> dict[str, Any]:
    """An old result as the third shape: both sides are the old result, with no pages."""
    fields = []
    for item in old.get("fields", []):
        confidence = item.get("confidence")
        check = item.get("check", confidence is not None and confidence < DOUBTFUL_BELOW)
        fields.append(
            {
                "key": item["key"],
                "label": item["label"],
                "value": item.get("value"),
                "page": None,
                "confidence": confidence,
                "check": check,
                "reason": item.get("reason", ""),
            }
        )
    lines = old.get("line_items", [])
    if "line_item_columns" in old:
        columns = [{"key": c["key"], "label": c["label"]} for c in old["line_item_columns"]]
    else:
        seen = dict.fromkeys(key for line in lines for key in line)
        columns = [{"key": k, "label": _label(k)} for k in sorted(seen, key=_old_order)]
    prediction = {
        "fields": fields,
        "line_item_columns": columns,
        "line_items": [{"page": None, "values": dict(line)} for line in lines],
    }
    reviewed = {"is_edited": False, "source": "ai"}
    moderated = {
        "fields": [
            {**item, "box": None, "is_editable": True, **reviewed} for item in prediction["fields"]
        ],
        "line_item_columns": [{**c, **reviewed} for c in columns],
        "line_items": [{**line, **reviewed} for line in prediction["line_items"]],
    }
    metadata = {
        "file_name": row.file_name,
        "file_size": row.file_size,
        "page_count": row.page_count,
        "source": "email" if row.mailbox_id else "upload",
        "uploaded_at": _when(row.created_at),
        "extracted_at": _when(row.finished_at),
        "model": row.model,
        "prompt_id": None if row.prompt_id is None else str(row.prompt_id),
        "edited_by": None,
        "edited_by_name": None,
        "edited_at": None,
    }
    return {"version": 1, "metadata": metadata, "prediction": prediction, "moderated": moderated}


def back(result: dict[str, Any]) -> dict[str, Any]:
    """The reviewed copy in the old shape, without what was removed and the third shape's keys."""
    moderated = result["moderated"]
    fields = [
        {k: item[k] for k in ("key", "label", "value", "confidence", "check", "reason")}
        for item in moderated["fields"]
        if not item.get("removed")
    ]
    columns = [c for c in moderated["line_item_columns"] if not c.get("removed")]
    keys = [c["key"] for c in columns]
    return {
        "fields": fields,
        "line_item_columns": [{"key": c["key"], "label": c["label"]} for c in columns],
        "line_items": [
            {k: v for k, v in line["values"].items() if k in keys}
            for line in moderated["line_items"]
            if not line.get("removed")
        ],
    }


def _each_batch(connection: Connection, query: sa.TextClause, change: Any) -> int:
    last, changed = "00000000-0000-0000-0000-000000000000", 0
    while rows := connection.execute(query, {"last": last, "batch": BATCH}).all():
        for row in rows:
            connection.execute(SAVE, {"id": row.id, "result": json.dumps(change(row))})
        last, changed = rows[-1].id, changed + len(rows)
    return changed


def convert_rows(connection: Connection) -> int:
    """Rewrites every done invoice still in an old shape, in batches. A second run finds none."""
    return _each_batch(connection, OLD_ROWS, lambda row: convert(row.result, row))


def convert_rows_back(connection: Connection) -> int:
    return _each_batch(connection, NEW_ROWS, lambda row: back(row.result))


def upgrade() -> None:
    op.create_table(
        "invoice_edits",
        sa.Column("invoice_id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("actor_kind", sa.String(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("path", sa.String(), nullable=False),
        sa.Column(
            "before", postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=True
        ),
        sa.Column(
            "after", postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=True
        ),
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "actor_kind IN ('user', 'admin')", name=op.f("ck_invoice_edits_actor_kind")
        ),
        sa.ForeignKeyConstraint(
            ["invoice_id"], ["invoices.id"], name=op.f("fk_invoice_edits_invoice_id")
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_invoice_edits_organization_id"),
        ),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], name=op.f("fk_invoice_edits_actor_id")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_invoice_edits")),
    )
    op.create_index("ix_invoice_edits_invoice_id_id", "invoice_edits", ["invoice_id", "id"])
    # A Read again keeps the result it replaces until it finishes, or after it fails.
    op.drop_constraint(op.f("ck_invoices_done_has_result"), "invoices", type_="check")
    op.create_check_constraint(
        op.f("ck_invoices_done_has_result"), "invoices", "status <> 'done' OR result IS NOT NULL"
    )
    convert_rows(op.get_bind())


def downgrade() -> None:
    # Only an emergency rollback: the edits and their history are lost (Q9).
    op.execute("UPDATE invoices SET result = NULL WHERE status <> 'done'")
    convert_rows_back(op.get_bind())
    op.drop_constraint(op.f("ck_invoices_done_has_result"), "invoices", type_="check")
    op.create_check_constraint(
        op.f("ck_invoices_done_has_result"), "invoices", "(status = 'done') = (result IS NOT NULL)"
    )
    op.drop_index("ix_invoice_edits_invoice_id_id", table_name="invoice_edits")
    op.drop_table("invoice_edits")
