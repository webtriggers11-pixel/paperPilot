"""The stored result's third shape and its readers (FEAT-010 AC1, AC2, AC12, AC20; ADR-0025)."""

from dataclasses import dataclass
from datetime import UTC, datetime
from io import BytesIO
from typing import Any, Literal
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError
from pypdf import PdfReader

from app.modules.invoices.result import Extraction
from app.modules.invoices.stored import (
    Box,
    Located,
    ModeratedColumn,
    ModeratedField,
    ModeratedLine,
    ModeratedTable,
    StoredResult,
    fresh_result,
    merge_reread,
    metadata_for,
    read_stored,
    search_text,
)
from tests.modules.pdf_fixtures import Text, digital_pdf, scanned_pdf, text_layer_copy

UPLOADED = datetime(2026, 12, 1, 9, 30, tzinfo=UTC)
READ = datetime(2026, 12, 1, 9, 31, tzinfo=UTC)
PROMPT = UUID("01a26b1d-0000-7000-8000-000000000001")


@dataclass
class Row:
    """The invoice facts the readers use, without a database."""

    file_name: str = "acme-4471.pdf"
    file_size: int = 184233
    page_count: int | None = 3
    created_at: datetime = UPLOADED
    finished_at: datetime | None = READ
    model: str | None = "gemini-4-hydrogen"
    prompt_id: UUID | None = PROMPT
    mailbox_id: UUID | None = None

    @property
    def source(self) -> Literal["upload", "email"]:
        return "email" if self.mailbox_id else "upload"


def extraction() -> Extraction:
    def read(key: str, label: str, value: str | None, reason: str = "") -> dict[str, Any]:
        return {
            "key": key,
            "label": label,
            "value": value,
            "confidence": None,
            "check": bool(reason),
            "reason": reason,
        }

    return Extraction.model_validate(
        {
            "fields": [
                read("invoice_number", "Invoice number", "4471"),
                read("grand_total", "Total", "1,234.00", "Faint."),
                read("po_number", "PO number", None),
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
    )


UNREVIEWED = {"is_edited": False, "source": "ai"}


def test_a_new_read_stores_the_prediction_and_an_unreviewed_copy_of_it() -> None:
    located = Located(fields={"invoice_number": 1, "grand_total": 2}, lines=[2, None])
    stored = fresh_result(extraction(), located, metadata_for(Row()))

    assert stored["version"] == 1
    assert stored["prediction"] == {
        "fields": [
            {
                "key": "invoice_number",
                "label": "Invoice number",
                "value": "4471",
                "page": 1,
                "confidence": None,
                "check": False,
                "reason": "",
            },
            {
                "key": "grand_total",
                "label": "Total",
                "value": "1,234.00",
                "page": 2,
                "confidence": None,
                "check": True,
                "reason": "Faint.",
            },
            {
                "key": "po_number",
                "label": "PO number",
                "value": None,
                "page": None,
                "confidence": None,
                "check": False,
                "reason": "",
            },
        ],
        "line_item_columns": [
            {"key": "description", "label": "Description"},
            {"key": "amount", "label": "Amount"},
        ],
        "line_items": [
            {"page": 2, "values": {"description": "Steel bolts", "amount": "1,000.00"}},
            {"page": None, "values": {"description": "Washers", "amount": "234.00"}},
        ],
    }
    # AC1: the reviewed copy is the prediction plus the defaults (with the plan's note-4 keys on
    # columns and rows); `removed` is left out until something is removed.
    prediction = stored["prediction"]
    assert stored["moderated"] == {
        "fields": [
            {**f, "box": None, "is_editable": True, **UNREVIEWED} for f in prediction["fields"]
        ],
        "line_item_columns": [{**c, **UNREVIEWED} for c in prediction["line_item_columns"]],
        "line_items": [{**line, **UNREVIEWED} for line in prediction["line_items"]],
    }


def test_without_located_pages_every_page_is_null() -> None:
    stored = fresh_result(extraction(), None, metadata_for(Row()))

    for side in ("prediction", "moderated"):
        assert {f["page"] for f in stored[side]["fields"]} == {None}
        assert {line["page"] for line in stored[side]["line_items"]} == {None}


def test_the_metadata_comes_from_the_row_and_the_page_count_never_from_the_model() -> None:
    mailbox = uuid4()
    stored = fresh_result(extraction(), None, metadata_for(Row(page_count=7, mailbox_id=mailbox)))

    # AC2. `uploaded_at` is the upload (`created_at`): `queued_at` moves on every retry.
    assert stored["metadata"] == {
        "file_name": "acme-4471.pdf",
        "file_size": 184233,
        "page_count": 7,
        "source": "email",
        "uploaded_at": "2026-12-01T09:30:00Z",
        "extracted_at": "2026-12-01T09:31:00Z",
        "model": "gemini-4-hydrogen",
        "prompt_id": str(PROMPT),
        "edited_by": None,
        "edited_by_name": None,
        "edited_at": None,
    }


OLD_SHAPES = {
    # ADR-0016 with open columns and `check` (v2).
    "v2": {
        "fields": [
            {
                "key": "invoice_number",
                "label": "Invoice number",
                "value": "4471",
                "confidence": None,
                "check": True,
                "reason": "Faint.",
            }
        ],
        "line_item_columns": [{"key": "description", "label": "Description"}],
        "line_items": [{"description": "Steel bolts"}],
    },
    # Before the columns were open: four fixed columns, in no stored order.
    "four columns": {
        "fields": [],
        "line_items": [
            {"amount": "10.00", "unit_price": None, "quantity": "2", "description": "Paper"}
        ],
    },
    # Before ADR-0020: a confidence number instead of `check`.
    "confidence numbers": {
        "fields": [
            {"key": "invoice_number", "label": "Invoice no.", "value": "7", "confidence": 41},
            {"key": "supplier_name", "label": "Supplier", "value": "Kaveri", "confidence": 98},
        ],
        "line_items": [],
    },
}
OLD_SHAPES["confidence numbers"]["fields"] = [
    {**f, "reason": ""} for f in OLD_SHAPES["confidence numbers"]["fields"]
]


@pytest.mark.parametrize("shape", OLD_SHAPES)
def test_an_old_shape_reads_as_both_sides_with_no_pages(shape: str) -> None:
    old = OLD_SHAPES[shape]
    result = read_stored(old, Row())
    stored = result.model_dump(mode="json")

    old_as_read = Extraction.model_validate(old)
    assert stored["prediction"] == {
        "fields": [{**f.model_dump(), "page": None} for f in old_as_read.fields],
        "line_item_columns": [c.model_dump() for c in old_as_read.line_item_columns],
        "line_items": [{"page": None, "values": line} for line in old_as_read.line_items],
    }
    assert stored == fresh_result(old_as_read, None, metadata_for(Row()))
    assert stored["version"] == 1
    assert stored["metadata"]["file_name"] == "acme-4471.pdf"


def test_old_columns_and_confidence_numbers_keep_their_meaning() -> None:
    four = read_stored(OLD_SHAPES["four columns"], Row())
    assert [c.label for c in four.moderated.line_item_columns] == [
        "Description",
        "Quantity",
        "Unit price",
        "Amount",
    ]
    numbers = read_stored(OLD_SHAPES["confidence numbers"], Row())
    assert [(f.confidence, f.check) for f in numbers.prediction.fields] == [(41, True), (98, False)]


def test_the_current_shape_is_read_as_it_is() -> None:
    stored = fresh_result(extraction(), Located(fields={"invoice_number": 2}), metadata_for(Row()))
    stored["version"] = 6

    assert read_stored(stored, Row(file_name="other.pdf")).model_dump(mode="json") == stored


def reviewed(stored: dict[str, Any]) -> StoredResult:
    """A result people have worked on: every kind of edit a Read again must know about."""
    result = StoredResult.model_validate(stored)
    fields = {f.key: f for f in result.moderated.fields}
    fields["invoice_number"].value = "4471-A"
    fields["invoice_number"].is_edited = True
    fields["po_number"].removed = fields["po_number"].is_edited = True
    result.moderated.fields.append(
        ModeratedField(key="vendor_code", label="Vendor code", value="V-9", source="user")
    )
    columns = result.moderated.line_item_columns
    columns.insert(1, columns[0].model_copy(update={"key": "note", "label": "Note"}))
    columns[1].source = "user"
    columns[1].is_edited = True
    rows = result.moderated.line_items
    rows[0].values["note"] = "urgent"
    rows[1].values["amount"] = "243.00"
    rows[1].is_edited = True
    rows.append(rows[0].model_copy(update={"values": {"description": "Freight"}, "source": "user"}))
    result.version = 4
    result.metadata.edited_by_name = "Alex Example"
    return result


def test_a_read_again_keeps_peoples_work_by_key_and_takes_the_rest_from_the_new_read() -> None:
    before = reviewed(fresh_result(extraction(), None, metadata_for(Row())))
    newer = Extraction.model_validate(
        {
            "fields": [
                {**f.model_dump(), "value": v}
                for f, v in zip(extraction().fields, ["4471", "1,243.00", "PO-1"], strict=True)
            ]
            + [
                {
                    "key": "due_date",
                    "label": "Due date",
                    "value": "31.12.2026",
                    "confidence": None,
                    "reason": "",
                }
            ],
            "line_item_columns": [c.model_dump() for c in extraction().line_item_columns],
            "line_items": [
                {"description": "Steel bolts M8", "amount": "1,000.00"},
                {"description": "Washers", "amount": "243.00"},
                {"description": "Nuts", "amount": "50.00"},
            ],
        }
    )
    fresh = fresh_result(newer, Located(lines=[1, 1, 2]), metadata_for(Row(finished_at=UPLOADED)))

    merged = StoredResult.model_validate(merge_reread(before, fresh))

    assert merged.prediction.model_dump() == fresh["prediction"]
    fields = {f.key: f for f in merged.moderated.fields}
    assert [f.key for f in merged.moderated.fields] == [
        "invoice_number",
        "grand_total",
        "po_number",
        "due_date",
        "vendor_code",
    ]
    assert (fields["invoice_number"].value, fields["invoice_number"].is_edited) == ("4471-A", True)
    assert fields["po_number"].removed and fields["po_number"].value is None
    assert (fields["vendor_code"].value, fields["vendor_code"].source) == ("V-9", "user")
    # Not touched by anyone: the new read's.
    assert (fields["grand_total"].value, fields["grand_total"].is_edited) == ("1,243.00", False)
    assert fields["due_date"].value == "31.12.2026"

    assert [c.key for c in merged.moderated.line_item_columns] == ["description", "note", "amount"]
    rows = merged.moderated.line_items
    # The new read's rows, then the row a person added. An AI row a person edited is replaced.
    assert [r.values.get("description") for r in rows] == [
        "Steel bolts M8",
        "Washers",
        "Nuts",
        "Freight",
    ]
    assert [r.source for r in rows] == ["ai", "ai", "ai", "user"]
    assert [r.page for r in rows] == [1, 1, 2, None]
    assert not rows[1].is_edited
    # The person's column keeps its values on the rows that still exist.
    assert [r.values.get("note") for r in rows] == ["urgent", None, None, None]

    assert merged.version == 5
    assert merged.metadata.edited_by_name == "Alex Example"
    assert merged.metadata.extracted_at == UPLOADED


def test_search_text_holds_the_ai_values_and_the_reviewed_values() -> None:
    result = reviewed(fresh_result(extraction(), None, metadata_for(Row())))
    result.moderated.fields[-1].removed = True  # vendor_code, added and then removed

    lines = search_text("acme-4471.pdf", result).split("\n")

    assert lines[0] == "acme-4471.pdf"
    # The AI's old value and the new one are both found (Q8); each value once.
    assert {"4471", "4471-A", "1,234.00", "Steel bolts", "urgent", "243.00"} <= set(lines)
    assert len(lines) == len(set(lines))
    assert "V-9" not in lines
    assert search_text("a.pdf", result.model_dump(mode="json")) == search_text("a.pdf", result)


# Made tables (FEAT-010 AC8, AC10, AC11; ADR-0027) --------------------------------------


def made_table(key: str, value: str, **changes: Any) -> ModeratedTable:
    """A table a person made: two columns, two rows, the second column named `rate`."""
    table = ModeratedTable(
        key=key,
        label=key.title(),
        page=1,
        box=Box(x=0.1, y=0.4, w=0.8, h=0.2),
        columns=[
            ModeratedColumn(key="hsn", label="HSN", source="user"),
            ModeratedColumn(key="rate", label="Rate", source="user"),
        ],
        rows=[
            ModeratedLine(
                page=1, values={"hsn": f"{value}-hsn", "rate": f"{value}-rate"}, source="user"
            ),
            ModeratedLine(page=1, values={"hsn": f"{value}-row2", "rate": None}, source="user"),
        ],
    )
    return table.model_copy(update=changes)


def test_a_result_stored_before_tables_reads_as_none_and_keeps_its_shape() -> None:
    stored = fresh_result(extraction(), None, metadata_for(Row()))
    assert "tables" not in stored["moderated"]

    result = read_stored(stored, Row())

    assert result.moderated.tables == []
    assert "tables" not in result.prediction.model_dump()
    # Nothing to rewrite: a result without tables is stored as it was.
    assert result.model_dump(mode="json") == stored


def test_a_made_table_is_stored_with_its_page_box_columns_and_rows() -> None:
    result = StoredResult.model_validate(fresh_result(extraction(), None, metadata_for(Row())))
    result.moderated.tables.append(made_table("tax_summary", "9965"))

    stored = result.model_dump(mode="json")

    assert stored["moderated"]["tables"] == [
        {
            "key": "tax_summary",
            "label": "Tax_Summary",
            "page": 1,
            "box": {"x": 0.1, "y": 0.4, "w": 0.8, "h": 0.2},
            "columns": [
                {"key": "hsn", "label": "HSN", "is_edited": False, "source": "user"},
                {"key": "rate", "label": "Rate", "is_edited": False, "source": "user"},
            ],
            "rows": [
                {
                    "page": 1,
                    "values": {"hsn": "9965-hsn", "rate": "9965-rate"},
                    "is_edited": False,
                    "source": "user",
                },
                {
                    "page": 1,
                    "values": {"hsn": "9965-row2", "rate": None},
                    "is_edited": False,
                    "source": "user",
                },
            ],
            "is_edited": False,
            "source": "user",
        }
    ]
    assert read_stored(stored, Row()).model_dump(mode="json") == stored
    removed = made_table("gone", "x", removed=True).model_dump(mode="json")
    assert removed["removed"] is True


def test_search_text_holds_the_values_of_live_tables_rows_and_columns() -> None:
    result = StoredResult.model_validate(fresh_result(extraction(), None, metadata_for(Row())))
    live = made_table("live", "kept")
    live.rows[1].removed = True
    live.columns[1].removed = True
    result.moderated.tables += [live, made_table("gone", "dropped", removed=True)]

    lines = set(search_text("acme-4471.pdf", result).split("\n"))

    assert "kept-hsn" in lines
    # A removed row, a removed column and a removed table are not found.
    assert {"kept-row2", "kept-rate"}.isdisjoint(lines)
    assert not any(line.startswith("dropped") for line in lines)
    assert search_text("a.pdf", result.model_dump(mode="json")) == search_text("a.pdf", result)


def test_a_read_again_keeps_every_made_table_removed_ones_included() -> None:
    before = reviewed(fresh_result(extraction(), None, metadata_for(Row())))
    edited = made_table("tax_summary", "9965", is_edited=True)
    edited.rows[0].values["rate"] = "18%"
    before.moderated.tables += [edited, made_table("gone", "x", removed=True, is_edited=True)]
    fresh = fresh_result(extraction(), None, metadata_for(Row()))

    merged = StoredResult.model_validate(merge_reread(before, fresh))

    assert merged.moderated.tables == before.moderated.tables
    assert merged.moderated.tables[1].removed
    assert merged.prediction.model_dump() == fresh["prediction"]


@pytest.mark.parametrize(
    "box",
    [
        {"x": -0.1, "y": 0, "w": 0.1, "h": 0.1},
        {"x": 0.95, "y": 0, "w": 0.1, "h": 0.1},
        {"x": 0, "y": 0.5, "w": 0.1, "h": 0.6},
        {"x": 0, "y": 0, "w": 0, "h": 0.1},
    ],
)
def test_a_box_must_lie_on_the_page(box: dict[str, float]) -> None:
    with pytest.raises(ValidationError):
        Box.model_validate(box)


def test_a_box_may_reach_the_edge_and_removed_is_shown_only_when_true() -> None:
    assert Box(x=0.1, y=0.9, w=0.9, h=0.1).w == 0.9
    field = ModeratedField(key="k", label="K", value=None)
    assert "removed" not in field.model_dump()
    assert ModeratedField(key="k", label="K", value=None, removed=True).model_dump()["removed"]


def test_the_pdf_fixtures_have_text_where_a_text_pdf_has_it() -> None:
    pages = [[(0.1, 0.1, "Invoice INV-0912"), Text(0.6, 0.5, "Total (1,234.00)", size=10)]]

    def texts(content: bytes) -> list[str]:
        return [page.extract_text() for page in PdfReader(BytesIO(content)).pages]

    assert texts(digital_pdf(pages)) == ["Invoice INV-0912\nTotal (1,234.00)"]
    assert texts(text_layer_copy(pages)) == texts(digital_pdf(pages))
    assert texts(scanned_pdf([*pages, [(0.2, 0.2, "Steel bolts")]])) == ["", ""]
