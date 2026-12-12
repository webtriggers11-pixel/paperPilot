"""Turns the model's plain-text answer into the JSON we store.

The model writes tab-separated lines under three headings instead of JSON: JSON repeats every
key on every line item and costs about a third more output tokens. Our code builds the JSON.

    FIELDS
    key<TAB>label<TAB>value<TAB>confidence<TAB>reason
    COLUMNS
    key<TAB>label
    LINES
    value<TAB>value<TAB>...      one value per column, in the COLUMNS order
"""

from app.modules.invoices.result import Column, ExtractedField, Extraction, label_for

SECTIONS = ("FIELDS", "COLUMNS", "LINES")


class UnusableAnswer(ValueError):
    """The answer does not follow the format."""


def parse_answer(text: str) -> Extraction:
    rows: dict[str, list[list[str]]] = {}
    section: str | None = None
    for raw in text.splitlines():
        line = raw.rstrip("\r")
        heading = line.strip().rstrip(":").upper()
        if heading in SECTIONS:
            section = heading
            rows.setdefault(section, [])
        elif line.strip() and not line.startswith("```"):
            if section is None:
                raise UnusableAnswer("text before the first heading")
            rows[section].append([_value(cell) for cell in line.split("\t")])
    if not rows:
        raise UnusableAnswer("no heading")

    fields = _fields(rows.get("FIELDS", []))
    columns = _columns(rows.get("COLUMNS", []))
    lines = [_line(cells, columns) for cells in rows.get("LINES", [])]
    return Extraction(fields=fields, line_item_columns=columns, line_items=[x for x in lines if x])


def _value(cell: str) -> str:
    # A value is one line; the model may still write a line break as \n.
    return cell.replace("\\n", "\n").strip()


def _unique(key: str, taken: set[str]) -> str:
    name, number = key, 2
    while name in taken:
        name, number = f"{key}_{number}", number + 1
    taken.add(name)
    return name


def _fields(rows: list[list[str]]) -> list[ExtractedField]:
    fields: list[ExtractedField] = []
    taken: set[str] = set()
    for cells in rows:
        key, label, value, confidence, reason = [*cells, "", "", "", "", ""][:5]
        if not value:
            continue  # nothing printed: the field is left out, not invented
        if not key:
            raise UnusableAnswer("a field without a key")
        try:
            sure = min(100, max(0, int(confidence)))
        except ValueError:
            raise UnusableAnswer("a confidence that is not a number") from None
        fields.append(
            ExtractedField(
                key=_unique(key, taken),
                # With no printed name the model sometimes repeats the value as its label.
                label=label if label and label.casefold() != value.casefold() else label_for(key),
                value=value,
                confidence=sure,
                reason=reason,
            )
        )
    return fields


def _columns(rows: list[list[str]]) -> list[Column]:
    taken: set[str] = set()
    columns: list[Column] = []
    for cells in rows:
        key, label = [*cells, "", ""][:2]
        if not key:
            raise UnusableAnswer("a column without a key")
        columns.append(Column(key=_unique(key, taken), label=label or label_for(key)))
    return columns


def _line(cells: list[str], columns: list[Column]) -> dict[str, str | None]:
    while len(cells) > len(columns) and not cells[-1]:
        cells = cells[:-1]
    if len(cells) > len(columns):
        raise UnusableAnswer("a line with more values than columns")
    return {column.key: value for column, value in zip(columns, cells, strict=False) if value}
