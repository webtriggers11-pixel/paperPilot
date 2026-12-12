"""The model's short plain-text answer becomes the stored JSON in our code, which also checks it."""

import re
from decimal import Decimal

import pytest

from app.modules.invoices.answer import COLUMN_CODES, FIELD_CODES, UnusableAnswer, parse_answer
from app.modules.invoices.checks import amount, gstin_is_valid, mark, problems
from app.modules.invoices.extraction import SYSTEM_INSTRUCTION
from app.modules.invoices.result import ExtractedField, Extraction

T = "\t"


def answer(*lines: str) -> str:
    return "\n".join(lines)


def test_codes_become_keys_and_labels_and_columns_keep_their_order() -> None:
    result = parse_answer(
        answer(
            "FIELDS",
            f"total{T}₹ 66,128.00",
            f"Total (INR){T}66,128",
            "COLUMNS",
            f"n{T}desc{T}HSN/SAC{T}disc{T}Amount (₹)",
            "LINES",
            f"1{T}A4 paper\\nReam of 500{T}4802{T}5%{T}12,129.60",
            f"2{T}Labels{T}4821{T}{T}12,095.00",
        )
    ).model_dump()

    assert [(f["key"], f["label"], f["value"]) for f in result["fields"]] == [
        ("grand_total", "Total", "₹ 66,128.00"),
        # Not a code: the printed label names it.
        ("total_inr", "Total (INR)", "66,128"),
    ]
    assert {(f["confidence"], f["check"], f["reason"]) for f in result["fields"]} == {
        (None, False, "")
    }
    assert [(c["key"], c["label"]) for c in result["line_item_columns"]] == [
        ("item_number", "#"),
        ("description", "Description"),
        ("hsn_sac", "HSN/SAC"),
        ("discount", "Discount"),
        ("amount", "Amount (₹)"),
    ]
    assert result["line_items"] == [
        {
            "item_number": "1",
            "description": "A4 paper\nReam of 500",
            "hsn_sac": "4802",
            "discount": "5%",
            "amount": "12,129.60",
        },
        # An empty cell is left out, not invented, and the later values keep their columns.
        {"item_number": "2", "description": "Labels", "hsn_sac": "4821", "amount": "12,095.00"},
    ]


def test_doubts_keys_asked_for_repeats_and_empty_values() -> None:
    result = parse_answer(
        answer(
            "```",
            "FIELDS:",
            f"sg{T}27AAKFK4821M1Z3{T}? Faint print.",
            f"sg{T}27AACCS9135Q1ZK{T}?",
            f"vendor_code{T}V-7",
            f"note{T}",
            f"ro{T}-0.40{T}40",
            f"cur{T}INR{T}95",
            "COLUMNS\tqty\tpack_size",
            "LINES\t2\t10",
            "```",
        )
    )

    assert [(f.key, f.label, f.check, f.reason) for f in result.fields] == [
        ("supplier_gstin", "Supplier GSTIN", True, "Faint print."),
        ("supplier_gstin_2", "Supplier GSTIN", True, "The value may be misread."),
        ("vendor_code", "Vendor code", False, ""),
        # An old-style confidence number: a doubt below 70.
        ("round_off", "Round off", True, ""),
        ("currency", "Currency", False, ""),
    ]
    # A row may start on its heading's line.
    assert result.line_items == [{"quantity": "2", "pack_size": "10"}]


def test_printed_values_without_a_code_are_kept_and_required_ones_are_always_there() -> None:
    # FEAT-010 AC4: two labels that are no code become fields under snake_case keys.
    result = parse_answer(
        answer(
            "FIELDS",
            f"no{T}INV-7",
            f"Vehicle Permit No.{T}MH-12-4471",
            f"Order Ref / Date{T}OR-9 / 01.12.2026",
            "COLUMNS",
            "desc",
            "LINES",
            "Paper",
        )
    ).with_required(
        [
            {"key": "invoice_number", "label": "Invoice no."},
            {"key": "supplier_gstin", "label": "Supplier GSTIN"},
        ],
        [],
    )

    assert [(f.key, f.label, f.value) for f in result.fields] == [
        ("invoice_number", "Invoice no.", "INV-7"),
        # Required but not printed: there, as null.
        ("supplier_gstin", "Supplier GSTIN", None),
        ("vehicle_permit_no", "Vehicle Permit No.", "MH-12-4471"),
        ("order_ref_date", "Order Ref / Date", "OR-9 / 01.12.2026"),
    ]


def test_one_column_per_line_and_trailing_empty_cells_are_read() -> None:
    result = parse_answer(answer("COLUMNS", "desc", "qty", "LINES", f"Paper{T}{T}"))
    assert [c.key for c in result.line_item_columns] == ["description", "quantity"]
    assert result.line_items == [{"description": "Paper"}]


@pytest.mark.parametrize(
    "text",
    [
        "",
        "Here is the invoice data.",
        answer("Sure!", "FIELDS", f"total{T}10"),
        # The old five-cell format would put the label where the value goes.
        answer("FIELDS", f"total{T}Total{T}10{T}99{T}"),
        answer("FIELDS", f"{T}10"),
        answer("COLUMNS", f"desc{T}{T}qty"),
        answer("COLUMNS", "desc", "LINES", f"Paper{T}extra"),
    ],
)
def test_an_answer_out_of_format_is_unusable(text: str) -> None:
    with pytest.raises(UnusableAnswer):
        parse_answer(text)


def test_the_instruction_lists_every_code() -> None:
    listed = set(re.findall(r"\b([a-z]+) ", SYSTEM_INSTRUCTION))
    assert set(FIELD_CODES) <= listed and set(COLUMN_CODES) <= listed


@pytest.mark.parametrize(
    ("gstin", "valid"),
    [
        ("27AAPFU0939F1ZV", True),
        ("29AAGCB7383J1Z4", True),
        ("27AAPFU0939F1ZW", False),  # one character misread
        ("27AAPFU0939F1Z", False),
        ("27aapfu0939f1zv", False),
    ],
)
def test_gstin_check_character(gstin: str, valid: bool) -> None:
    assert gstin_is_valid(gstin) is valid


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("₹ 66,128.00", Decimal("66128.00")),
        ("\u20130.40", Decimal("-0.40")),
        ("1,23,456", Decimal(123456)),
        ("12% of 100", None),
        (None, None),
    ],
)
def test_amounts_are_read_from_printed_text(text: str | None, value: Decimal | None) -> None:
    assert amount(text) == value


def invoice(*fields: tuple[str, str], columns: list[str], lines: list[dict]) -> Extraction:
    return Extraction.model_validate(
        {
            "fields": [
                {"key": k, "label": k, "value": v, "confidence": None, "reason": ""}
                for k, v in fields
            ],
            "line_item_columns": [{"key": c, "label": c} for c in columns],
            "line_items": lines,
        }
    )


GOOD = invoice(
    ("supplier_gstin", "GSTIN 27AAPFU0939F1ZV"),
    ("taxable_value", "200.00"),
    ("cgst_amount", "9.00"),
    ("sgst_amount", "9.00"),
    ("round_off", "-0.40"),
    ("grand_total", "₹ 217.60"),
    columns=["description", "taxable_amount", "amount"],
    lines=[
        {"description": "A", "taxable_amount": "120.00", "amount": "141.60"},
        {"description": "B", "taxable_amount": "80.00", "amount": "94.40"},
    ],
)


def test_a_reading_that_adds_up_has_no_problems() -> None:
    assert problems(GOOD) == []


def test_misreads_are_found_and_shown_on_their_field() -> None:
    fields = [
        f.model_copy(update={"value": "27AAPFU0939F1ZW"}) if f.key == "supplier_gstin" else f
        for f in GOOD.fields
    ]
    fields = [
        f.model_copy(update={"value": "271.60"}) if f.key == "grand_total" else f for f in fields
    ]
    fields.append(
        ExtractedField(
            key="po_number", label="PO", value="P0-1", confidence=None, check=True, reason="O or 0?"
        )
    )
    # B's taxable value fell out, so its amount moved left: the lines no longer add up.
    lines = [GOOD.line_items[0], {"description": "B", "taxable_amount": "94.40"}]
    bad = GOOD.model_copy(update={"fields": fields, "line_items": lines})

    found = problems(bad)
    assert [p.key for p in found] == [
        "supplier_gstin",
        "grand_total",
        "line_items",
        "taxable_value",
        "po_number",
    ]
    shown = {f.key: (f.check, f.reason) for f in mark(bad, found).fields}
    assert shown["supplier_gstin"][0] and "check character" in shown["supplier_gstin"][1]
    assert shown["grand_total"] == (True, "The taxable value and taxes add up to 217.60.")
    assert shown["po_number"] == (True, "O or 0?")
    assert shown["cgst_amount"] == (False, "")
