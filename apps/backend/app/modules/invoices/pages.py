"""Which page each value is printed on, found by our code from the PDF's text (ADR-0026).

The model is never asked for pages: that would cost output tokens on every read. Runs only in
the workers, so it is plain synchronous code. The browser normalises text the same way
(`findValue.ts`), and both test suites share the vectors in the FEAT-010 plan.
"""

import re
from collections import Counter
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


def _pages_with(value: str | None, pages: list[str]) -> list[int]:
    needle = normalise_value(value) if value else ""
    if not needle:
        return []
    return [number for number, text in enumerate(pages, start=1) if needle in text]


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
