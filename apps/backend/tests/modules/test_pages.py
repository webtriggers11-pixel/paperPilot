"""Our code finds each value's page from the PDF's text (FEAT-010 AC3, AC21; ADR-0026)."""

from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from pypdf import PdfReader, PdfWriter

from app.modules.invoices.pages import (
    locate,
    normalise,
    normalise_value,
    page_texts,
    scanned,
    value_variants,
)
from app.modules.invoices.result import Extraction
from app.modules.invoices.stored import Located
from tests.modules.pdf_fixtures import Text, digital_pdf, scanned_pdf, text_layer_copy

# The same vectors as findValue.test.ts (FEAT-010 plan, "Shared normalisation vectors").
VALUES = [("₹ 1,234.00", "1234"), ("INV / 0912", "inv/0912"), ("Steel Bolts\nM8", "steelboltsm8")]
TEXTS = [("₹ 1,234.00", "1234.00"), ("INV / 0912", "inv/0912"), ("$ 99", "99")]

FIRST = [
    Text(0.1, 0.1, "Kaveri Traders"),
    Text(0.6, 0.1, "Invoice INV / 0912"),
    Text(0.1, 0.4, "Steel Bolts"),
    Text(0.1, 0.43, "M8"),
    Text(0.5, 0.4, "100"),
    Text(0.7, 0.4, "€ 1,234.00"),  # cp1252 has no ₹
    Text(0.1, 0.9, "Page 1 of 2"),
]
SECOND = [
    Text(0.1, 0.1, "Kaveri Traders"),
    Text(0.1, 0.4, "Hex Nuts M8"),
    Text(0.5, 0.4, "100"),
    Text(0.7, 0.4, "560.50"),
    Text(0.6, 0.8, "Total $ 1,794.50"),
]


def extraction(fields: dict[str, str | None], lines: list[dict[str, str | None]]) -> Extraction:
    def read(key: str, value: str | None) -> dict[str, Any]:
        return {"key": key, "label": key, "value": value, "confidence": None, "reason": ""}

    columns = dict.fromkeys(key for line in lines for key in line)
    return Extraction.model_validate(
        {
            "fields": [read(key, value) for key, value in fields.items()],
            "line_item_columns": [{"key": key, "label": key} for key in columns],
            "line_items": lines,
        }
    )


def saved(tmp_path: Path, content: bytes, name: str = "a.pdf") -> Path:
    path = tmp_path / name
    path.write_bytes(content)
    return path


@pytest.mark.parametrize(("value", "expected"), VALUES)
def test_a_value_is_compared_without_spaces_case_separators_currency_or_zero_paise(
    value: str, expected: str
) -> None:
    assert normalise_value(value) == expected


@pytest.mark.parametrize(("text", "expected"), TEXTS)
def test_page_text_keeps_its_decimals(text: str, expected: str) -> None:
    assert normalise(text) == expected


def test_pages_without_text_are_the_scanned_ones(tmp_path: Path) -> None:
    words = [Text(0.1, 0.1, "Kaveri Traders, Invoice INV-0912")]
    assert scanned(page_texts(saved(tmp_path, digital_pdf([words, words])))) == []
    assert scanned(page_texts(saved(tmp_path, scanned_pdf([words, words])))) == [1, 2]

    mixed = PdfWriter()
    for content in (digital_pdf([words]), scanned_pdf([words]), digital_pdf([words])):
        mixed.append(PdfReader(BytesIO(content)))
    out = BytesIO()
    mixed.write(out)
    assert scanned(page_texts(saved(tmp_path, out.getvalue()))) == [2]

    # Fewer than 20 characters that are not spaces: a page number or a stamp is not text.
    assert scanned(["Page 1 of 2", "x" * 19, " ".join("x" * 20)]) == [1, 2]


def test_a_text_layer_added_by_ocr_is_read_like_printed_text(tmp_path: Path) -> None:
    copy = page_texts(saved(tmp_path, text_layer_copy([FIRST, SECOND])))
    assert scanned(copy) == []
    assert normalise_value("INV / 0912") in normalise(copy[0])


def test_each_value_gets_the_one_page_it_is_printed_on(tmp_path: Path) -> None:
    texts = page_texts(saved(tmp_path, digital_pdf([FIRST, SECOND])))
    found = locate(
        extraction(
            {
                "invoice_number": "INV/0912",  # spaced differently on the page
                "total": "$1794.50",
                "subtotal": "1234",  # printed as € 1,234.00
                "supplier": "Kaveri Traders",  # in both headers: which one is unknown
                "po_number": "PO-77",  # not printed
                "note": None,
                "blank": " ",
            },
            [],
        ),
        texts,
    )
    assert found == Located(
        fields={
            "invoice_number": 1,
            "total": 2,
            "subtotal": 1,
            "supplier": None,
            "po_number": None,
            "note": None,
            "blank": None,
        },
        lines=[],
    )


def test_a_row_is_on_the_page_holding_most_of_its_values(tmp_path: Path) -> None:
    texts = page_texts(saved(tmp_path, digital_pdf([FIRST, SECOND])))
    found = locate(
        extraction(
            {},
            [
                # A value printed on two lines; 100 is on both pages, the rest on page 1 only.
                {"description": "Steel Bolts\nM8", "quantity": "100", "amount": "1,234.00"},
                {"description": "Hex Nuts M8", "quantity": "100", "amount": "560.50"},
                # One value on each page: a tie.
                {"description": "Steel Bolts M8", "amount": "560.50"},
                # Nothing found, or nothing to look for.
                {"description": "Washers", "amount": None},
                {},
            ],
        ),
        texts,
    )
    assert found.lines == [1, 2, None, None, None]


def test_a_pdf_without_any_text_finds_no_page(tmp_path: Path) -> None:
    texts = page_texts(saved(tmp_path, scanned_pdf([FIRST])))
    found = locate(extraction({"invoice_number": "INV / 0912"}, [{"amount": "100"}]), texts)
    assert found == Located(fields={"invoice_number": None}, lines=[None])


# AC22 vectors, the same in findValue.test.ts: a value, and forms it must also match.
DATE_VECTORS = [
    (
        "2026-11-28",
        [
            "28november2026",
            "28nov2026",
            "28/11/2026",
            "28-nov-2026",
            "28thnovember2026",
            "november282026",
            "28/11/26",
            "2026-11-28",
        ],
    ),
    ("1/2/2026", ["1/2/2026", "01/02/2026", "1february2026", "2026-02-01"]),
    ("2026-09-03", ["3sept2026", "3rdseptember2026", "03.09.2026"]),
]
CURRENCY_VECTORS = [
    ("GBP 19,350.00", "19350"),
    ("Rs. 19,350", "19350"),
    ("19,350.00 INR", "19350"),
    ("₹ 1,25,000", "125000"),
]


@pytest.mark.parametrize(("value", "forms"), DATE_VECTORS)
def test_a_date_also_matches_its_usual_printed_forms(value: str, forms: list[str]) -> None:
    variants = value_variants(value)
    assert variants[0] == normalise_value(value)  # the exact value is tried first
    for form in forms:
        assert form in variants


@pytest.mark.parametrize(("value", "bare"), CURRENCY_VECTORS)
def test_an_amount_also_matches_without_its_currency(value: str, bare: str) -> None:
    assert bare in value_variants(value)


@pytest.mark.parametrize("value", ["INV-10482", "2026-13-45", "12345", "Kaveri Traders"])
def test_a_value_that_is_no_date_or_priced_amount_matches_only_itself(value: str) -> None:
    assert value_variants(value) == [normalise_value(value)]


def test_dates_and_priced_amounts_are_found_on_their_page(tmp_path: Path) -> None:
    pages = [
        [Text(0.1, 0.1, "Invoice date 28 November 2026"), Text(0.1, 0.2, "Due 28/12/2026")],
        [Text(0.6, 0.8, "Total due (GBP) 19,350.00")],
    ]
    texts = page_texts(saved(tmp_path, digital_pdf(pages)))
    found = locate(
        extraction(
            {"invoice_date": "2026-11-28", "due_date": "2026-12-28", "total": "GBP 19,350.00"},
            [],
        ),
        texts,
    )
    assert found.fields == {"invoice_date": 1, "due_date": 1, "total": 2}
