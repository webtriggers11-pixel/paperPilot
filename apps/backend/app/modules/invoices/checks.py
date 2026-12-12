"""Checks our code runs on a reading, so the model need not reason about it (ADR-0020).

A reading that fails one is read again by the careful model; a problem still there after that
is shown on the field it concerns.
"""

import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from app.modules.invoices.result import Extraction

GSTIN_CHARACTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
GSTIN = re.compile(r"\b\d{2}[A-Z0-9]{13}\b")
MINUS = "-\u2212\u2013"  # hyphen, minus sign, en dash
NUMBER = re.compile(rf"[{MINUS}]?\s*\d[\d,]*(?:\.\d+)?")
# Rounding on the invoice itself may leave this much between a sum and its total.
TOLERANCE = Decimal(1)
TAXES = ("cgst_amount", "sgst_amount", "igst_amount", "cess_amount")


@dataclass(frozen=True)
class Problem:
    key: str  # the field to show it on
    reason: str


def problems(extraction: Extraction) -> list[Problem]:
    found = [*_gstins(extraction), *_totals(extraction), *_lines(extraction)]
    doubts = [Problem(f.key, f.reason) for f in extraction.fields if f.check and f.value]
    return found + doubts


def mark(extraction: Extraction, found: list[Problem]) -> Extraction:
    """Shows each problem on its field: `check` set, and the reason when there is none yet."""
    reasons = {problem.key: problem.reason for problem in found}
    fields = [
        field.model_copy(update={"check": True, "reason": field.reason or reasons[field.key]})
        if field.key in reasons
        else field
        for field in extraction.fields
    ]
    return extraction.model_copy(update={"fields": fields})


def gstin_is_valid(gstin: str) -> bool:
    """The 15th character is a check character over the first 14 (base 36, weights 1 and 2)."""
    if len(gstin) != 15 or any(c not in GSTIN_CHARACTERS for c in gstin):
        return False
    total = 0
    for position, character in enumerate(gstin[:14]):
        value = GSTIN_CHARACTERS.index(character) * (2 if position % 2 else 1)
        total += value // 36 + value % 36
    return GSTIN_CHARACTERS[-total % 36] == gstin[14]


def amount(text: str | None) -> Decimal | None:
    """The one number in a printed amount such as "₹ 66,128.00" or "-0.40"; None otherwise."""
    numbers = NUMBER.findall(text or "")
    if len(numbers) != 1:
        return None
    digits = re.sub(r"[\s,]", "", numbers[0])
    digits = re.sub(f"^[{MINUS}]", "-", digits)
    try:
        return Decimal(digits)
    except InvalidOperation:
        return None


def _gstins(extraction: Extraction) -> list[Problem]:
    found = []
    for field in extraction.fields:
        if "gstin" in field.key and field.value:
            numbers = GSTIN.findall(field.value.upper())
            if not numbers or not all(gstin_is_valid(n) for n in numbers):
                found.append(
                    Problem(field.key, "The GSTIN's check character does not match: re-read it.")
                )
    return found


def _values(extraction: Extraction) -> dict[str, Decimal | None]:
    return {field.key: amount(field.value) for field in extraction.fields}


def _totals(extraction: Extraction) -> list[Problem]:
    values = _values(extraction)
    taxable = values.get("taxable_value") or values.get("subtotal")
    total = values.get("grand_total")
    if taxable is None or total is None:
        return []
    taxes = [values[key] for key in TAXES if key in values]
    tax = values.get("tax_total") if "tax_total" in values else sum(t or 0 for t in taxes)
    if tax is None or any(t is None for t in taxes):
        return []
    worked_out = taxable + tax + (values.get("round_off") or 0)
    if abs(worked_out - total) <= TOLERANCE:
        return []
    return [Problem("grand_total", f"The taxable value and taxes add up to {worked_out}.")]


def _lines(extraction: Extraction) -> list[Problem]:
    columns = [column.key for column in extraction.line_item_columns]
    if not columns or not extraction.line_items:
        return []
    found = []
    # A cell left out in the middle of a line moves every later value one column left.
    last = columns[-1]
    if any(last in line for line in extraction.line_items) and any(
        last not in line for line in extraction.line_items
    ):
        found.append(Problem("line_items", "A line has fewer values than columns."))

    taxable = _values(extraction).get("taxable_value") or _values(extraction).get("subtotal")
    if "taxable_amount" in columns and taxable is not None:
        amounts = [amount(line.get("taxable_amount")) for line in extraction.line_items]
        if any(a is None for a in amounts) or abs(sum(a or 0 for a in amounts) - taxable) > (
            TOLERANCE
        ):
            found.append(
                Problem("taxable_value", "The lines' taxable values do not add up to this.")
            )
    return found
