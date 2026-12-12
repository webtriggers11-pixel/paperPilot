"""`apply_edit` without a database: every op, the AC6 rules, the AC8 limits (FEAT-010, ADR-0025)."""

from copy import deepcopy
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from app.modules.invoices.editing import (
    MAX_COLUMNS,
    MAX_FIELDS,
    MAX_LINES,
    Actor,
    Change,
    EditRejected,
    ResultEdit,
    apply_edit,
    history_rows,
)
from app.modules.invoices.result import Extraction
from app.modules.invoices.stored import Located, fresh_result, metadata_for

EDITOR = Actor("user", UUID("01a26b1d-0000-7000-8000-0000000000aa"), "Alex Example")
BOX = {"x": 0.5, "y": 0.1, "w": 0.2, "h": 0.05}


def _read(key: str, label: str, value: str | None, reason: str = "") -> dict[str, Any]:
    return {
        "key": key,
        "label": label,
        "value": value,
        "confidence": None,
        "check": bool(reason),
        "reason": reason,
    }


EXTRACTION = {
    "fields": [
        _read("invoice_number", "Invoice number", "4471"),
        _read("grand_total", "Total", "1,234.00", "Faint."),
        _read("po_number", "PO number", None),
    ],
    "line_item_columns": [
        {"key": "description", "label": "Description"},
        {"key": "amount", "label": "Amount"},
    ],
    "line_items": [
        {"description": "Steel bolts", "amount": "1,000.00"},
        {"description": "Washers", "amount": "234.00"},
    ],
}


@dataclass
class Row:
    """The invoice facts `apply_edit` reads and writes."""

    file_name: str = "acme-4471.pdf"
    file_size: int = 184233
    page_count: int | None = 3
    created_at: datetime = datetime(2026, 12, 1, 9, 30, tzinfo=UTC)
    finished_at: datetime | None = datetime(2026, 12, 1, 9, 31, tzinfo=UTC)
    model: str | None = "gemini-4-hydrogen"
    prompt_id: UUID | None = None
    mailbox_id: UUID | None = None
    result: dict[str, Any] | None = None
    search_text: str = ""
    id: UUID = field(default_factory=uuid4)

    @property
    def source(self) -> Literal["upload", "email"]:
        return "email" if self.mailbox_id else "upload"


def invoice() -> Row:
    row = Row()
    located = Located(fields={"invoice_number": 1, "grand_total": 2}, lines=[1, 2])
    row.result = fresh_result(Extraction.model_validate(EXTRACTION), located, metadata_for(row))
    return row


def ops(*items: dict[str, Any]) -> list[Any]:
    return ResultEdit.model_validate({"version": 1, "ops": list(items)}).ops


def edit(row: Row, *items: dict[str, Any]) -> list[Change]:
    return apply_edit(row, ops(*items), EDITOR)


def moderated(row: Row) -> dict[str, Any]:
    assert row.result is not None
    return row.result["moderated"]


def fields(row: Row) -> dict[str, dict[str, Any]]:
    return {item["key"]: item for item in moderated(row)["fields"]}


# Each op --------------------------------------------------------------------------------


def test_set_field_changes_the_value_page_and_box() -> None:
    row = invoice()
    changes = edit(
        row, {"op": "set_field", "key": "invoice_number", "value": "4471-A", "page": 2, "box": BOX}
    )

    item = fields(row)["invoice_number"]
    assert (item["value"], item["page"], item["box"]) == ("4471-A", 2, BOX)
    assert item["is_edited"] is True
    assert changes == [
        Change("fields.invoice_number.value", "4471", "4471-A"),
        Change("fields.invoice_number.page", 1, 2),
        Change("fields.invoice_number.box", None, BOX),
    ]


def test_set_field_without_page_or_box_leaves_them_and_null_clears_them() -> None:
    row = invoice()
    edit(row, {"op": "set_field", "key": "invoice_number", "value": "1", "box": BOX})
    edit(row, {"op": "set_field", "key": "invoice_number", "value": "2"})
    assert (fields(row)["invoice_number"]["page"], fields(row)["invoice_number"]["box"]) == (1, BOX)

    edit(row, {"op": "set_field", "key": "invoice_number", "value": "3", "page": None, "box": None})
    assert (fields(row)["invoice_number"]["page"], fields(row)["invoice_number"]["box"]) == (
        None,
        None,
    )


def test_add_field_adds_a_user_field() -> None:
    row = invoice()
    new = {"op": "add_field", "key": "vehicle_no", "label": "Vehicle", "value": "KA-01"}
    changes = edit(row, {**new, "page": 3, "box": BOX})

    added = fields(row)["vehicle_no"]
    assert added["source"] == "user"
    assert added["is_edited"] is True
    assert (added["label"], added["value"], added["page"], added["box"]) == (
        "Vehicle",
        "KA-01",
        3,
        BOX,
    )
    assert changes == [Change("fields.vehicle_no", None, added)]
    assert moderated(row)["fields"][-1]["key"] == "vehicle_no"


def test_remove_field_keeps_it_marked_and_add_field_restores_it() -> None:
    row = invoice()
    changes = edit(row, {"op": "remove_field", "key": "invoice_number"})
    assert changes == [Change("fields.invoice_number.removed", False, True)]
    item = fields(row)["invoice_number"]
    assert item["removed"] is True
    assert item["is_edited"] is True
    assert row.result is not None
    assert row.result["prediction"]["fields"][0]["key"] == "invoice_number"

    # A removed field can't be edited, but can be added back, in its own place.
    with pytest.raises(EditRejected):
        edit(row, {"op": "set_field", "key": "invoice_number", "value": "x"})
    edit(
        row,
        {
            "op": "add_field",
            "key": "invoice_number",
            "label": "Invoice number",
            "value": "4471",
            "page": 1,
            "box": None,
        },
    )
    item = fields(row)["invoice_number"]
    assert "removed" not in item
    assert item["source"] == "ai"
    assert item["is_edited"] is False
    assert moderated(row)["fields"][0]["key"] == "invoice_number"


def test_cells_rows_and_columns() -> None:
    row = invoice()
    changes = edit(
        row,
        {"op": "set_cell", "row": 1, "column": "amount", "value": "240.00"},
        {"op": "add_column", "key": "hsn_code", "label": "HSN", "after": "description"},
        {"op": "add_row", "after": None, "values": {"description": "Nuts", "hsn_code": "7318"}},
        {"op": "add_row", "after": 2, "values": {}},
        {"op": "remove_row", "row": 0},
        {"op": "remove_column", "key": "amount"},
    )

    side = moderated(row)
    assert [c["key"] for c in side["line_item_columns"]] == ["description", "hsn_code", "amount"]
    assert side["line_item_columns"][1] == {
        "key": "hsn_code",
        "label": "HSN",
        "is_edited": True,
        "source": "user",
    }
    assert side["line_item_columns"][2]["removed"] is True
    lines = side["line_items"]
    assert [line["values"].get("description") for line in lines] == [
        "Nuts",
        "Steel bolts",
        "Washers",
        None,
    ]
    assert lines[0]["removed"] is True
    assert lines[0]["source"] == "user"
    assert lines[2]["values"]["amount"] == "240.00"
    assert lines[2]["is_edited"] is True
    assert lines[1]["is_edited"] is False
    assert lines[3] == {"page": None, "values": {}, "is_edited": True, "source": "user"}
    assert changes == [
        Change("line_items.1.values.amount", "234.00", "240.00"),
        Change("line_item_columns.hsn_code", None, "HSN"),
        Change("line_items.0", None, {"description": "Nuts", "hsn_code": "7318"}),
        Change("line_items.3", None, {}),
        Change("line_items.0.removed", False, True),
        Change("line_item_columns.amount.removed", False, True),
    ]


def test_rename_says_whether_it_is_a_field_or_a_column() -> None:
    row = invoice()
    edit(row, {"op": "add_column", "key": "invoice_number", "label": "Inv", "after": None})
    changes = edit(
        row,
        {"op": "rename", "of": "field", "key": "invoice_number", "label": "Bill number"},
        {"op": "rename", "of": "column", "key": "invoice_number", "label": "Bill"},
    )
    assert fields(row)["invoice_number"]["label"] == "Bill number"
    assert fields(row)["invoice_number"]["is_edited"] is True
    assert moderated(row)["line_item_columns"][0]["label"] == "Bill"
    assert changes == [
        Change("fields.invoice_number.label", "Invoice number", "Bill number"),
        Change("line_item_columns.invoice_number.label", "Inv", "Bill"),
    ]
    with pytest.raises(EditRejected):
        edit(row, {"op": "rename", "of": "column", "key": "grand_total", "label": "x"})


# AC6 -----------------------------------------------------------------------------------


def test_only_the_reviewed_copy_version_and_editor_change() -> None:
    row = invoice()
    assert row.result is not None
    before = deepcopy(row.result)
    edit(row, {"op": "set_field", "key": "invoice_number", "value": "9"})

    after = row.result
    assert after["prediction"] == before["prediction"]
    assert after["version"] == 2
    metadata = after["metadata"]
    assert metadata["edited_by"] == {"kind": "user", "id": str(EDITOR.id)}
    assert metadata["edited_by_name"] == "Alex Example"
    assert metadata["edited_at"] is not None
    unchanged = {k: v for k, v in metadata.items() if not k.startswith("edited")}
    assert unchanged == {k: v for k, v in before["metadata"].items() if not k.startswith("edited")}


def test_setting_the_ai_value_back_is_not_an_edit() -> None:
    row = invoice()
    edit(row, {"op": "set_field", "key": "invoice_number", "value": "4471-A"})
    assert fields(row)["invoice_number"]["is_edited"] is True
    edit(row, {"op": "set_field", "key": "invoice_number", "value": "  4471 "})
    assert fields(row)["invoice_number"]["is_edited"] is False


def test_an_edit_clears_the_doubt() -> None:
    row = invoice()
    assert fields(row)["grand_total"]["check"] is True
    edit(row, {"op": "set_field", "key": "grand_total", "value": "1,234.00"})
    item = fields(row)["grand_total"]
    assert (item["check"], item["reason"], item["is_edited"]) == (False, "", False)


def test_an_op_that_changes_nothing_still_counts() -> None:
    row = invoice()
    changes = edit(row, {"op": "set_field", "key": "invoice_number", "value": "4471"})
    assert changes == [Change("fields.invoice_number.value", "4471", "4471")]
    assert row.result is not None
    assert row.result["version"] == 2
    assert row.result["metadata"]["edited_by"] is not None


def test_search_text_holds_the_new_and_the_old_value() -> None:
    row = invoice()
    edit(row, {"op": "set_field", "key": "invoice_number", "value": "4471-A"})
    lines = row.search_text.split("\n")
    assert lines[0] == "acme-4471.pdf"
    assert {"4471", "4471-A"} <= set(lines)


def test_an_old_shape_result_is_edited_as_the_new_one() -> None:
    row = Row(result=deepcopy(EXTRACTION))
    edit(row, {"op": "set_field", "key": "po_number", "value": "PO-7"})
    assert row.result is not None
    assert row.result["version"] == 2
    assert row.result["prediction"]["fields"][2]["value"] is None
    assert fields(row)["po_number"]["value"] == "PO-7"


# AC8 and the planner's limits -----------------------------------------------------------


@pytest.mark.parametrize(
    "op",
    [
        {"op": "set_field", "key": "no_such_key", "value": "x"},
        {"op": "remove_field", "key": "no_such_key"},
        {"op": "rename", "of": "field", "key": "no_such_key", "label": "x"},
        {
            "op": "add_field",
            "key": "invoice_number",
            "label": "x",
            "value": None,
            "page": None,
            "box": None,
        },
        {"op": "set_field", "key": "invoice_number", "value": "x", "page": 4},
        {"op": "add_field", "key": "new_key", "label": "x", "value": None, "page": 9, "box": None},
        {"op": "set_cell", "row": 2, "column": "amount", "value": "x"},
        {"op": "set_cell", "row": 0, "column": "no_such_column", "value": "x"},
        {"op": "remove_row", "row": 5},
        {"op": "add_row", "after": 2, "values": {}},
        {"op": "add_row", "after": None, "values": {"no_such_column": "x"}},
        {"op": "add_row", "after": None, "values": {"amount": "x" * 2001}},
        {"op": "add_row", "after": None, "values": {"amount": 5}},
        {"op": "add_column", "key": "amount", "label": "x", "after": None},
        {"op": "add_column", "key": "new_col", "label": "x", "after": "no_such_column"},
        {"op": "remove_column", "key": "no_such_column"},
        {"op": "rename", "of": "column", "key": "no_such_column", "label": "x"},
    ],
)
def test_ops_that_do_not_fit_the_result_are_rejected_without_change(op: dict[str, Any]) -> None:
    row = invoice()
    before = deepcopy(row.result)
    # The bad op comes after a good one: nothing at all is applied.
    with pytest.raises(EditRejected) as rejected:
        edit(row, {"op": "set_field", "key": "invoice_number", "value": "ok"}, op)
    assert str(rejected.value).startswith("Change 2 cannot be applied: ")
    assert "no_such" not in str(rejected.value)
    assert row.result == before
    assert row.search_text == ""


def test_a_field_that_is_not_editable_is_rejected() -> None:
    row = invoice()
    assert row.result is not None
    row.result["moderated"]["fields"][0]["is_editable"] = False
    for op in (
        {"op": "set_field", "key": "invoice_number", "value": "x"},
        {"op": "remove_field", "key": "invoice_number"},
        {"op": "rename", "of": "field", "key": "invoice_number", "label": "x"},
    ):
        with pytest.raises(EditRejected, match="cannot be edited"):
            edit(row, op)


def test_a_page_needs_a_known_page_count() -> None:
    row = invoice()
    row.page_count = None
    with pytest.raises(EditRejected, match="page"):
        edit(row, {"op": "set_field", "key": "invoice_number", "value": "x", "page": 1})


def test_the_size_limits() -> None:
    row = invoice()
    assert row.result is not None
    side = row.result["moderated"]
    template = side["fields"][0]
    side["fields"] = [{**template, "key": f"k{i}"} for i in range(MAX_FIELDS)]
    with pytest.raises(EditRejected, match="200 fields"):
        edit(
            row,
            {
                "op": "add_field",
                "key": "one_more",
                "label": "x",
                "value": None,
                "page": None,
                "box": None,
            },
        )

    side["line_items"] = [deepcopy(side["line_items"][0]) for _ in range(MAX_LINES)]
    with pytest.raises(EditRejected, match="1000 rows"):
        edit(row, {"op": "add_row", "after": None, "values": {}})

    column = side["line_item_columns"][0]
    side["line_item_columns"] = [{**column, "key": f"c{i}"} for i in range(MAX_COLUMNS)]
    with pytest.raises(EditRejected, match="100 columns"):
        edit(row, {"op": "add_column", "key": "one_more", "label": "x", "after": None})


@pytest.mark.parametrize(
    "body",
    [
        {"version": 1, "ops": []},
        {"version": 1, "ops": [{"op": "remove_field", "key": "invoice_number"}] * 51},
        {"version": 1, "ops": [{"op": "drop_table"}]},
        {"version": 1, "ops": [{"op": "set_field", "key": "Invoice Number", "value": "x"}]},
        {"version": 1, "ops": [{"op": "set_field", "key": "k" * 65, "value": "x"}]},
        {"version": 1, "ops": [{"op": "set_field", "key": "9lives", "value": "x"}]},
        {"version": 1, "ops": [{"op": "set_field", "key": "k", "value": "x" * 2001}]},
        {"version": 1, "ops": [{"op": "set_field", "key": "k", "value": "x", "page": 0}]},
        {"version": 1, "ops": [{"op": "rename", "of": "field", "key": "k", "label": "x" * 101}]},
        {"version": 1, "ops": [{"op": "rename", "of": "row", "key": "k", "label": "x"}]},
        {
            "version": 1,
            "ops": [
                {
                    "op": "set_field",
                    "key": "k",
                    "value": "x",
                    "box": {"x": 0.9, "y": 0, "w": 0.2, "h": 0.1},
                }
            ],
        },
        {
            "version": 1,
            "ops": [
                {
                    "op": "set_field",
                    "key": "k",
                    "value": "x",
                    "box": {"x": -0.1, "y": 0, "w": 0.2, "h": 0.1},
                }
            ],
        },
        {
            "version": 1,
            "ops": [
                {
                    "op": "set_field",
                    "key": "k",
                    "value": "x",
                    "box": {"x": 0, "y": 0, "w": 0, "h": 0.1},
                }
            ],
        },
    ],
)
def test_the_request_shape_is_checked(body: dict[str, Any]) -> None:
    with pytest.raises(ValidationError) as invalid:
        ResultEdit.model_validate(body)
    # No message repeats what was sent.
    for error in invalid.value.errors():
        assert "drop_table" not in error["msg"]
        assert "Invoice Number" not in error["msg"]


def test_fifty_ops_are_allowed() -> None:
    row = invoice()
    many = [{"op": "set_field", "key": "invoice_number", "value": str(i)} for i in range(50)]
    assert len(edit(row, *many)) == 50


def test_history_rows_hold_each_change() -> None:
    changes = [Change("fields.a.value", "1", "2"), Change("line_items.0", None, {"a": "x"})]
    invoice_id, organization_id = uuid4(), uuid4()
    rows = history_rows(invoice_id, organization_id, 7, changes, EDITOR)
    assert [(r.path, r.before, r.after, r.version) for r in rows] == [
        ("fields.a.value", "1", "2", 7),
        ("line_items.0", None, {"a": "x"}, 7),
    ]
    assert {(r.invoice_id, r.organization_id, r.actor_kind, r.actor_id) for r in rows} == {
        (invoice_id, organization_id, "user", EDITOR.id)
    }
