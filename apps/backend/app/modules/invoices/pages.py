"""Which page each value is printed on, found by our code from the PDF's text (ADR-0026).

The model is never asked for pages: that would cost output tokens on every read. Runs only in
the workers, so it is plain synchronous code. The browser normalises text the same way
(`findValue.ts`), and both test suites share the vectors in the FEAT-010 plan.
"""

import re
from collections import Counter
from datetime import date
from pathlib import Path

from pypdf import PdfReader

from app.modules.invoices.result import Extraction
from app.modules.invoices.stored import Located

# A page with fewer non-space characters than this is a picture of text (a scan).
SCANNED_BELOW = 20

_IGNORED = re.compile(r"[\s,₹$€£¥]+")


def page_texts(path: Path) -> list[str]:
    """The text of every page, in order. A page whose text cannot be read counts as empty."""
    reader = PdfReader(path)
    if reader.is_encrypted:
        # Some PDFs are only protected against editing; those open with an empty password.
        reader.decrypt("")
    texts = []
    for page in reader.pages:
        try:
            texts.append(page.extract_text() or "")
        except Exception:  # pypdf raises many types for damaged content streams
            texts.append("")
    return texts


def scanned(texts: list[str]) -> list[int]:
    """The 1-based numbers of the pages with (almost) no text: those need OCR."""
    return [
        number
        for number, text in enumerate(texts, start=1)
        if len("".join(text.split())) < SCANNED_BELOW
    ]


def normalise(text: str) -> str:
    """Case folded, without whitespace, thousands separators or currency symbols."""
    return _IGNORED.sub("", text.casefold())


def normalise_value(value: str) -> str:
    """As `normalise`, and without a trailing `.00`: `10.00` is printed as `10` too."""
    text = normalise(value)
    return text.removesuffix(".00")


_CODE = r"(?:gbp|inr|usd|eur|rs\.?|[₹$€£])"
_CURRENCY = re.compile(rf"^{_CODE}\s*|\s*{_CODE}$", re.IGNORECASE)
_AMOUNT = re.compile(r"^\d[\d,.\s]*$")
_ISO = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})$")
_DAY_FIRST = re.compile(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$")
_MONTHS = (
    "january february march april may june july august september october november december"
).split()


def _date(value: str) -> date | None:
    """A value written as a date: `2026-11-28`, or day first as `28/11/2026` (or `-`, `.`)."""
    if found := _ISO.match(value):
        year, month, day = (int(part) for part in found.groups())
    elif found := _DAY_FIRST.match(value):
        day, month, year = (int(part) for part in found.groups())
        year += 2000 if year < 100 else 0
    else:
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _ordinal(day: int) -> str:
    suffix = "th" if 10 <= day % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(day % 10, "th")
    return f"{day}{suffix}"


def _printed_dates(when: date) -> list[str]:
    """The usual ways an invoice prints a date (AC22), not yet normalised."""
    years = [str(when.year), f"{when.year % 100:02}"]
    days = [str(when.day), f"{when.day:02}"]
    months = [str(when.month), f"{when.month:02}"]
    full = _MONTHS[when.month - 1]
    names = [full, full[:3]] + (["sept"] if when.month == 9 else [])
    forms = [when.isoformat()]
    forms += [f"{d}{sep}{m}{sep}{y}" for d in days for m in months for sep in "/-." for y in years]
    forms += [f"{m}/{d}/{years[0]}" for d in days for m in months]
    for name in names:
        for d in [*days, _ordinal(when.day)]:
            forms += [f"{d} {name} {y}" for y in years] + [f"{d}-{name}-{y}" for y in years]
            forms.append(f"{name} {d}, {years[0]}")
    return forms


def value_variants(value: str) -> list[str]:
    """The normalised texts that count as `value` on a page, the exact one first (AC22).

    A date also matches its usual printed forms; an amount also matches without a currency
    code or sign before or after it. Shared with `findValue.ts`, through the plan's vectors.
    """
    text = value.strip()
    forms = [text]
    # Only a number keeps its meaning without the code: "Traders" does not end in rupees.
    if (bare := _CURRENCY.sub("", text)) != text and _AMOUNT.match(bare):
        forms.append(bare)
    if when := _date(text):
        forms += _printed_dates(when)
    needles = [normalise_value(form) for form in forms]
    return [needle for needle in dict.fromkeys(needles) if needle]


def _pages_with(value: str | None, pages: list[str]) -> list[int]:
    needles = value_variants(value) if value else []
    return [
        number
        for number, text in enumerate(pages, start=1)
        if any(needle in text for needle in needles)
    ]


def locate(extraction: Extraction, texts: list[str]) -> Located:
    """The page of each value.

    - A field is on the one page whose text holds its value. On no page, or on more than one,
      its page is unknown (FEAT-010 plan, note 6).
    - A line item is on the page that holds most of its values. A tie, or none, is unknown.
    """
    pages = [normalise(text) for text in texts]

    fields: dict[str, int | None] = {}
    for item in extraction.fields:
        found = _pages_with(item.value, pages)
        fields[item.key] = found[0] if len(found) == 1 else None

    lines: list[int | None] = []
    for values in extraction.line_items:
        votes = Counter(number for value in values.values() for number in _pages_with(value, pages))
        ranked = votes.most_common(2)
        if not ranked or (len(ranked) == 2 and ranked[0][1] == ranked[1][1]):
            lines.append(None)
        else:
            lines.append(ranked[0][0])
    return Located(fields=fields, lines=lines)
