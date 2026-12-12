"""The model's plain-text answer becomes the stored JSON in our code."""

import pytest

from app.modules.invoices.answer import UnusableAnswer, parse_answer

T = "\t"


def answer(*lines: str) -> str:
    return "\n".join(lines)


def test_any_columns_the_invoice_prints_are_kept_in_order() -> None:
    result = parse_answer(
        answer(
            "FIELDS",
            f"total{T}Total (INR){T}₹ 66,128.00{T}100{T}",
            "COLUMNS",
            f"sr_no{T}#",
            f"description{T}Description",
            f"hsn_sac{T}HSN/SAC",
            f"discount{T}Disc.",
            f"amount{T}Amount (₹)",
            "LINES",
            f"1{T}A4 paper\\nReam of 500{T}4802{T}5%{T}12,129.60",
            f"2{T}Labels{T}4821{T}{T}12,095.00",
        )
    ).model_dump()

    assert [c["label"] for c in result["line_item_columns"]] == [
        "#",
        "Description",
        "HSN/SAC",
        "Disc.",
        "Amount (₹)",
    ]
    assert result["line_items"] == [
        {
            "sr_no": "1",
            "description": "A4 paper\nReam of 500",
            "hsn_sac": "4802",
            "discount": "5%",
            "amount": "12,129.60",
        },
        # An empty cell is left out, not invented.
        {"sr_no": "2", "description": "Labels", "hsn_sac": "4821", "amount": "12,095.00"},
    ]
    assert result["fields"] == [
        {
            "key": "total",
            "label": "Total (INR)",
            "value": "₹ 66,128.00",
            "confidence": 100,
            "reason": "",
        }
    ]


def test_missing_labels_repeated_keys_and_empty_values() -> None:
    result = parse_answer(
        answer(
            "```",
            "FIELDS:",
            f"gstin{T}{T}27AAKFK4821M1Z3{T}95",
            f"gstin{T}GSTIN{T}27AACCS9135Q1ZK{T}60{T}Faint print.",
            f"notes{T}Notes{T}{T}100{T}",
            f"odd{T}Odd{T}x{T}250{T}",
            f"seller_name{T}Kaveri Print LLP{T}Kaveri Print LLP{T}100{T}",
            "```",
        )
    )

    assert [(f.key, f.label, f.confidence) for f in result.fields] == [
        ("gstin", "Gstin", 95),
        ("gstin_2", "GSTIN", 60),
        ("odd", "Odd", 100),
        ("seller_name", "Seller name", 100),
    ]
    assert result.line_items == [] and result.line_item_columns == []


def test_trailing_empty_cells_are_ignored() -> None:
    result = parse_answer(answer("COLUMNS", f"item{T}Item", "LINES", f"Paper{T}{T}"))
    assert result.line_items == [{"item": "Paper"}]


@pytest.mark.parametrize(
    "text",
    [
        "",
        "Here is the invoice data.",
        answer("Sure!", "FIELDS", f"total{T}Total{T}10{T}99{T}"),
        answer("FIELDS", f"total{T}Total{T}10{T}high{T}"),
        answer("FIELDS", f"{T}Total{T}10{T}99{T}"),
        answer("COLUMNS", f"{T}Item"),
        answer("COLUMNS", f"item{T}Item", "LINES", f"Paper{T}extra"),
    ],
)
def test_an_answer_out_of_format_is_unusable(text: str) -> None:
    with pytest.raises(UnusableAnswer):
        parse_answer(text)
