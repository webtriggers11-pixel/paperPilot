"""Turns the model's short plain-text answer into the JSON we store (ADR-0016, ADR-0020).

Output tokens are most of what a read costs, so the model writes as little as it can: a short
code instead of a key and label for the usual values, no confidence number, and a doubt only
when it has one. Our code builds the JSON.

    FIELDS
    name<TAB>value[<TAB>? why]     name: a code from FIELD_CODES, or the printed label
    COLUMNS
    name<TAB>name<TAB>...          one line, left to right; codes from COLUMN_CODES
    LINES
    value<TAB>value<TAB>...        one value per column, in the COLUMNS order
"""

import re

from app.modules.invoices.result import (
    DOUBTFUL_BELOW,
    Column,
    ExtractedField,
    Extraction,
    label_for,
)

SECTIONS = ("FIELDS", "COLUMNS", "LINES")

# code: (key, label). The instruction lists the same codes; a test keeps them in step.
FIELD_CODES: dict[str, tuple[str, str]] = {
    # Document
    "no": ("invoice_number", "Invoice number"),
    "date": ("invoice_date", "Invoice date"),
    "due": ("due_date", "Due date"),
    "title": ("document_title", "Document title"),
    "copy": ("copy_note", "Copy"),
    "po": ("po_number", "PO number"),
    "podate": ("po_date", "PO date"),
    "ref": ("reference", "Reference"),
    "cur": ("currency", "Currency"),
    "pos": ("place_of_supply", "Place of supply"),
    "rc": ("reverse_charge", "Reverse charge"),
    "irn": ("irn", "IRN"),
    "ack": ("ack_number", "Acknowledgement number"),
    "ackdate": ("ack_date", "Acknowledgement date"),
    "ewb": ("eway_bill_number", "E-way bill number"),
    # Supplier
    "sn": ("supplier_name", "Supplier"),
    "sa": ("supplier_address", "Supplier address"),
    "sg": ("supplier_gstin", "Supplier GSTIN"),
    "sp": ("supplier_pan", "Supplier PAN"),
    "se": ("supplier_email", "Supplier email"),
    "sph": ("supplier_phone", "Supplier phone"),
    # Bill to
    "bn": ("customer_name", "Bill to"),
    "ba": ("customer_address", "Bill-to address"),
    "bg": ("customer_gstin", "Bill-to GSTIN"),
    "bp": ("customer_pan", "Bill-to PAN"),
    # Ship to
    "tn": ("ship_to_name", "Ship to"),
    "ta": ("ship_to_address", "Ship-to address"),
    "tg": ("ship_to_gstin", "Ship-to GSTIN"),
    # Totals
    "sub": ("subtotal", "Subtotal"),
    "disc": ("discount_total", "Discount"),
    "taxable": ("taxable_value", "Taxable value"),
    "cgst": ("cgst_amount", "CGST"),
    "sgst": ("sgst_amount", "SGST"),
    "igst": ("igst_amount", "IGST"),
    "cess": ("cess_amount", "Cess"),
    "tax": ("tax_total", "Total tax"),
    "tds": ("tds_amount", "TDS"),
    "ro": ("round_off", "Round off"),
    "total": ("grand_total", "Total"),
    "words": ("amount_in_words", "Amount in words"),
    "paid": ("amount_paid", "Amount paid"),
    "bal": ("balance_due", "Balance due"),
    # Payment
    "bank": ("bank_name", "Bank"),
    "acname": ("account_name", "Account name"),
    "acno": ("account_number", "Account number"),
    "ifsc": ("ifsc_code", "IFSC"),
    "swift": ("swift_code", "SWIFT"),
    "upi": ("upi_id", "UPI ID"),
    "terms": ("payment_terms", "Payment terms"),
    "note": ("notes", "Notes"),
    # Transport
    "via": ("dispatched_via", "Dispatched via"),
    "lr": ("lr_number", "LR number"),
    "veh": ("vehicle_number", "Vehicle number"),
}

COLUMN_CODES: dict[str, tuple[str, str]] = {
    "n": ("item_number", "#"),
    "desc": ("description", "Description"),
    "code": ("item_code", "Item code"),
    "hsn": ("hsn_code", "HSN/SAC"),
    "qty": ("quantity", "Quantity"),
    "unit": ("unit", "Unit"),
    "rate": ("unit_price", "Rate"),
    "disc": ("discount", "Discount"),
    "taxable": ("taxable_amount", "Taxable value"),
    "gst": ("tax_rate", "GST rate"),
    "cgst": ("cgst_amount", "CGST"),
    "sgst": ("sgst_amount", "SGST"),
    "igst": ("igst_amount", "IGST"),
    "tax": ("tax_amount", "Tax"),
    "amt": ("amount", "Amount"),
    "batch": ("batch_number", "Batch"),
    "mrp": ("mrp", "MRP"),
}

KEY = re.compile(r"[a-z][a-z0-9_]*")
CONFIDENCE = re.compile(r"\d{1,3}")


class UnusableAnswer(ValueError):
    """The answer does not follow the format."""


def parse_answer(text: str) -> Extraction:
    rows: dict[str, list[list[str]]] = {}
    section: str | None = None
    for raw in text.splitlines():
        line = raw.rstrip("\r")
        if not line.strip() or line.startswith("```"):
            continue
        first, _, rest = line.partition("\t")
        heading = first.strip().rstrip(":").upper()
        if heading in SECTIONS:
            section = heading
            rows.setdefault(section, [])
            if not rest.strip():
                continue
            line = rest  # the model sometimes starts the first row on the heading's line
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
    # A value is one line; the model writes a line break as \n.
    return cell.replace("\\n", "\n").strip()


def _unique(key: str, taken: set[str]) -> str:
    name, number = key, 2
    while name in taken:
        name, number = f"{key}_{number}", number + 1
    taken.add(name)
    return name


def snake(label: str) -> str:
    return "_".join(re.findall(r"[a-z0-9]+", label.casefold())) or "value"


def _name(cell: str, codes: dict[str, tuple[str, str]]) -> tuple[str, str]:
    """A code, a key the organization asked for, or a printed label: the key and the label."""
    name = cell.rstrip(":").strip()
    if name in codes:
        return codes[name]
    if KEY.fullmatch(name):
        return name, label_for(name)
    return snake(name), name


def _fields(rows: list[list[str]]) -> list[ExtractedField]:
    fields: list[ExtractedField] = []
    taken: set[str] = set()
    for cells in rows:
        if len(cells) > 3:
            raise UnusableAnswer("a field line with more than three cells")
        name, value, doubt = [*cells, "", ""][:3]
        if not value:
            continue  # nothing printed: the field is left out, not invented
        if not name:
            raise UnusableAnswer("a field without a name")
        key, label = _name(name, FIELD_CODES)
        check, reason = _doubt(doubt)
        fields.append(
            ExtractedField(
                key=_unique(key, taken),
                label=label,
                value=value,
                confidence=None,
                check=check,
                reason=reason,
            )
        )
    return fields


def _doubt(cell: str) -> tuple[bool, str]:
    if not cell:
        return False, ""
    if cell.startswith("?"):
        return True, cell[1:].strip() or "The value may be misread."
    if CONFIDENCE.fullmatch(cell):  # a lapse into the old format
        return int(cell) < DOUBTFUL_BELOW, ""
    return True, cell


def _columns(rows: list[list[str]]) -> list[Column]:
    # One line of names; one name per line is read the same way.
    names = rows[0] if len(rows) == 1 else [cells[0] for cells in rows]
    taken: set[str] = set()
    columns: list[Column] = []
    for name in names:
        if not name:
            raise UnusableAnswer("a column without a name")
        key, label = _name(name, COLUMN_CODES)
        columns.append(Column(key=_unique(key, taken), label=label))
    return columns


def _line(cells: list[str], columns: list[Column]) -> dict[str, str | None]:
    while len(cells) > len(columns) and not cells[-1]:
        cells = cells[:-1]
    if len(cells) > len(columns):
        raise UnusableAnswer("a line with more values than columns")
    return {column.key: value for column, value in zip(columns, cells, strict=False) if value}
