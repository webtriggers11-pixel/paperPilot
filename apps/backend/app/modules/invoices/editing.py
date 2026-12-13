"""People's edits to an invoice's reviewed copy (FEAT-010 AC5-AC11, ADR-0025; tables ADR-0027).

One service, `apply_edit`, applies a list of ops to `moderated` in order, all or none, and
returns one change per op. The AI's reading (`prediction`) is never touched. Rejections carry
fixed text naming the op's position, never what was sent: values, keys and labels may be
invoice data.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Any, Literal, Protocol
from uuid import UUID

from pydantic import BaseModel, Discriminator, Field, Tag

from app.modules.invoices.models import InvoiceEdit
from app.modules.invoices.stored import (
    Box,
    EditedBy,
    InvoiceFacts,
    ModeratedColumn,
    ModeratedField,
    ModeratedLine,
    ModeratedSide,
    ModeratedTable,
    StoredResult,
    read_stored,
    search_text,
)

KEY_PATTERN = r"^[a-z][a-z0-9_]{0,63}$"
MAX_OPS = 50
MAX_FIELDS = 200
MAX_LINES = 1_000
MAX_COLUMNS = 100
MAX_LABEL = 100
MAX_VALUE = 2_000
# Made tables (ADR-0027). Removed tables count towards MAX_TABLES; rows and columns are
# counted as stored, removed ones included, as for Line items.
MAX_TABLES = 20
MAX_TABLE_COLUMNS = 30
MAX_TABLE_ROWS = 500
MAX_TABLE_CELLS = 5_000

type Key = Annotated[str, Field(pattern=KEY_PATTERN)]
type Label = Annotated[str, Field(min_length=1, max_length=MAX_LABEL)]
type Value = Annotated[str, Field(max_length=MAX_VALUE)] | None
type Index = Annotated[int, Field(ge=0)]
type PageNumber = Annotated[int, Field(ge=1)]


class SetField(BaseModel):
    op: Literal["set_field"]
    key: Key
    value: Value
    # Left out: unchanged. Null: cleared.
    page: PageNumber | None = None
    box: Box | None = None


class AddField(BaseModel):
    op: Literal["add_field"]
    key: Key
    label: Label
    value: Value
    page: PageNumber | None
    box: Box | None


class RemoveField(BaseModel):
    op: Literal["remove_field"]
    key: Key


class _OnSheet(BaseModel):
    # The made table the op acts on (ADR-0027). Left out: Line items.
    table: Key | None = None


class SetCell(_OnSheet):
    op: Literal["set_cell"]
    row: Index
    column: Key
    value: Value


class AddRow(_OnSheet):
    op: Literal["add_row"]
    # Null: the new row comes first.
    after: Index | None
    # Checked by `apply_edit`: a pydantic error would name the rejected key.
    values: dict[str, Any]


class RemoveRow(_OnSheet):
    op: Literal["remove_row"]
    row: Index


class AddColumn(_OnSheet):
    op: Literal["add_column"]
    key: Key
    label: Label
    # Null: the new column comes first.
    after: Key | None


class RemoveColumn(_OnSheet):
    op: Literal["remove_column"]
    key: Key


class Rename(_OnSheet):
    op: Literal["rename"]
    # Field keys and column keys share names (cgst_amount...), so the op says which. `table`
    # names the table of a column; with `of: "table"` the key is the table's own.
    of: Literal["field", "column", "table"]
    key: Key
    label: Label


class NewColumn(BaseModel):
    key: Key
    label: Label


class AddTable(BaseModel):
    op: Literal["add_table"]
    key: Key
    label: Label
    page: PageNumber | None
    box: Box | None
    columns: Annotated[list[NewColumn], Field(min_length=1)]
    # Checked by `apply_edit`, as `AddRow.values` is: a pydantic error would name the key.
    rows: Annotated[list[dict[str, Any]], Field(min_length=1)]


class RemoveTable(BaseModel):
    op: Literal["remove_table"]
    key: Key


_OPS = frozenset(
    {
        "set_field",
        "add_field",
        "remove_field",
        "set_cell",
        "add_row",
        "remove_row",
        "add_column",
        "remove_column",
        "rename",
        "add_table",
        "remove_table",
    }
)


def _op_name(data: Any) -> str | None:
    name = data.get("op") if isinstance(data, dict) else getattr(data, "op", None)
    return name if name in _OPS else None


type Op = Annotated[
    Annotated[SetField, Tag("set_field")]
    | Annotated[AddField, Tag("add_field")]
    | Annotated[RemoveField, Tag("remove_field")]
    | Annotated[SetCell, Tag("set_cell")]
    | Annotated[AddRow, Tag("add_row")]
    | Annotated[RemoveRow, Tag("remove_row")]
    | Annotated[AddColumn, Tag("add_column")]
    | Annotated[RemoveColumn, Tag("remove_column")]
    | Annotated[Rename, Tag("rename")]
    | Annotated[AddTable, Tag("add_table")]
    | Annotated[RemoveTable, Tag("remove_table")],
    # Fixed text: pydantic's own message for a string discriminator repeats the name sent.
    Discriminator(
        _op_name, custom_error_type="unknown_op", custom_error_message="This change is not known."
    ),
]


class ResultEdit(BaseModel):
    """The body of `PATCH .../result`: the version the client holds and the ops, in order."""

    version: int
    ops: Annotated[list[Op], Field(min_length=1, max_length=MAX_OPS)]


@dataclass(frozen=True)
class Actor:
    """Who changes an invoice: a client user or an admin."""

    kind: Literal["user", "admin"]
    id: UUID
    name: str


@dataclass(frozen=True)
class Change:
    """One change to the reviewed copy; `path` is relative to `moderated`."""

    path: str
    before: Any
    after: Any


class EditRejected(Exception):
    """An op that cannot be applied. The message is fixed text, safe to return."""


class Editable(InvoiceFacts, Protocol):
    result: dict[str, Any] | None
    search_text: str


def _reject(position: int, reason: str) -> EditRejected:
    return EditRejected(f"Change {position + 1} cannot be applied: {reason}.")


def _same(value: str | None, other: str | None) -> bool:
    """Equal after trimming outer whitespace: setting the AI's value back is not an edit (AC6)."""
    return (value.strip() if value is not None else None) == (
        other.strip() if other is not None else None
    )


@dataclass
class _Sheet:
    """Line items or a made table: what the cell, row and column ops change, and where."""

    columns: list[ModeratedColumn]
    rows: list[ModeratedLine]
    columns_path: str
    rows_path: str
    # Who holds the rows, in the limit's text: "an invoice" or "a table".
    holder: str
    max_rows: int
    max_columns: int
    table: ModeratedTable | None = None

    @property
    def page(self) -> int | None:
        """The page of a new row: a table's rows are on its page."""
        return None if self.table is None else self.table.page

    def touched(self) -> None:
        if self.table is not None:
            self.table.is_edited = True


def _table_sheet(table: ModeratedTable) -> _Sheet:
    prefix = f"tables.{table.key}"
    return _Sheet(
        table.columns,
        table.rows,
        f"{prefix}.columns",
        f"{prefix}.rows",
        "a table",
        MAX_TABLE_ROWS,
        MAX_TABLE_COLUMNS,
        table,
    )


class _Editor:
    def __init__(self, stored: StoredResult, page_count: int | None) -> None:
        self.stored = stored
        self.side: ModeratedSide = stored.moderated
        self.page_count = page_count
        self.predicted = {item.key: item for item in stored.prediction.fields}
        self.position = 0

    def reject(self, reason: str) -> EditRejected:
        return _reject(self.position, reason)

    # Lookups ---------------------------------------------------------------------------

    def field(self, key: str, *, editable: bool = True) -> ModeratedField:
        found = next((f for f in self.side.fields if f.key == key and not f.removed), None)
        if found is None:
            raise self.reject("the field does not exist")
        if editable and not found.is_editable:
            raise self.reject("the field cannot be edited")
        return found

    def table(self, key: str) -> ModeratedTable:
        found = next((t for t in self.side.tables if t.key == key and not t.removed), None)
        if found is None:
            raise self.reject("the table does not exist")
        return found

    def sheet(self, table: str | None) -> _Sheet:
        """Line items when no table is named, else the named table that is not removed."""
        if table is not None:
            return _table_sheet(self.table(table))
        return _Sheet(
            self.side.line_item_columns,
            self.side.line_items,
            "line_item_columns",
            "line_items",
            "an invoice",
            MAX_LINES,
            MAX_COLUMNS,
        )

    def column(self, sheet: _Sheet, key: str) -> ModeratedColumn:
        found = next((c for c in sheet.columns if c.key == key and not c.removed), None)
        if found is None:
            raise self.reject("the column does not exist")
        return found

    def line(self, sheet: _Sheet, row: int) -> ModeratedLine:
        if row >= len(sheet.rows) or sheet.rows[row].removed:
            raise self.reject("the row does not exist")
        return sheet.rows[row]

    def page(self, page: int | None) -> int | None:
        if page is not None and (self.page_count is None or page > self.page_count):
            raise self.reject("the page is not in the PDF")
        return page

    def fits(self, sheet: _Sheet, rows: int, columns: int) -> None:
        """The sheet's limits for a sheet of this many rows and columns, removed ones counted."""
        if columns > sheet.max_columns:
            raise self.reject(f"{sheet.holder} holds at most {sheet.max_columns} columns")
        if rows > sheet.max_rows:
            raise self.reject(f"{sheet.holder} holds at most {sheet.max_rows} rows")
        if sheet.table is not None and rows * columns > MAX_TABLE_CELLS:
            raise self.reject(f"a table holds at most {MAX_TABLE_CELLS} cells")

    def values(self, sent: dict[str, Any], columns: set[str]) -> dict[str, str | None]:
        """A new row's values, each in one of the columns and text or null."""
        values: dict[str, str | None] = {}
        for key, value in sent.items():
            if key not in columns:
                raise self.reject("the column does not exist")
            if value is not None and (not isinstance(value, str) or len(value) > MAX_VALUE):
                raise self.reject(f"a value is text of at most {MAX_VALUE} characters")
            values[key] = value
        return values

    def touched(self, item: ModeratedField) -> None:
        """Recomputes `is_edited` and clears the doubt: someone has looked at it (AC6)."""
        predicted = self.predicted.get(item.key)
        item.is_edited = (
            item.source == "user"
            or item.removed
            or predicted is None
            or not _same(item.value, predicted.value)
            or item.label != predicted.label
        )
        item.check = False
        item.reason = ""

    # Ops ------------------------------------------------------------------------------

    def apply(self, op: Op) -> list[Change]:
        match op:
            case SetField():
                return self.set_field(op)
            case AddField():
                return self.add_field(op)
            case RemoveField():
                item = self.field(op.key)
                item.removed = True
                self.touched(item)
                return [Change(f"fields.{op.key}.removed", False, True)]
            case SetCell():
                return self.set_cell(op)
            case AddRow():
                return self.add_row(op)
            case RemoveRow():
                sheet = self.sheet(op.table)
                line = self.line(sheet, op.row)
                line.removed = line.is_edited = True
                sheet.touched()
                return [Change(f"{sheet.rows_path}.{op.row}.removed", False, True)]
            case AddColumn():
                return self.add_column(op)
            case RemoveColumn():
                sheet = self.sheet(op.table)
                column = self.column(sheet, op.key)
                column.removed = column.is_edited = True
                sheet.touched()
                return [Change(f"{sheet.columns_path}.{op.key}.removed", False, True)]
            case Rename():
                return self.rename(op)
            case AddTable():
                return self.add_table(op)
            case RemoveTable():
                table = self.table(op.key)
                table.removed = table.is_edited = True
                return [Change(f"tables.{op.key}.removed", False, True)]

    def set_field(self, op: SetField) -> list[Change]:
        item = self.field(op.key)
        changes = [Change(f"fields.{op.key}.value", item.value, op.value)]
        item.value = op.value
        sent = op.model_fields_set
        if "page" in sent and self.page(op.page) != item.page:
            changes.append(Change(f"fields.{op.key}.page", item.page, op.page))
            item.page = op.page
        if "box" in sent and op.box != item.box:
            box = None if op.box is None else op.box.model_dump()
            was = None if item.box is None else item.box.model_dump()
            changes.append(Change(f"fields.{op.key}.box", was, box))
            item.box = op.box
        self.touched(item)
        return changes

    def add_field(self, op: AddField) -> list[Change]:
        fields = self.side.fields
        at = next((i for i, f in enumerate(fields) if f.key == op.key), None)
        if at is not None and not fields[at].removed:
            raise self.reject("a field with this key exists")
        if at is None and len(fields) >= MAX_FIELDS:
            raise self.reject(f"an invoice holds at most {MAX_FIELDS} fields")
        added = ModeratedField(
            key=op.key,
            label=op.label,
            value=op.value,
            page=self.page(op.page),
            box=op.box,
            # A removed field comes back as what it was: the AI's or a person's.
            source="user" if at is None else fields[at].source,
        )
        self.touched(added)
        if at is None:
            fields.append(added)
        else:
            fields[at] = added
        return [Change(f"fields.{op.key}", None, added.model_dump(mode="json"))]

    def set_cell(self, op: SetCell) -> list[Change]:
        sheet = self.sheet(op.table)
        line = self.line(sheet, op.row)
        self.column(sheet, op.column)
        before = line.values.get(op.column)
        line.values[op.column] = op.value
        line.is_edited = True
        sheet.touched()
        return [Change(f"{sheet.rows_path}.{op.row}.values.{op.column}", before, op.value)]

    def add_row(self, op: AddRow) -> list[Change]:
        sheet = self.sheet(op.table)
        lines = sheet.rows
        if op.after is not None and op.after >= len(lines):
            raise self.reject("the row does not exist")
        self.fits(sheet, len(lines) + 1, len(sheet.columns))
        live = {c.key for c in sheet.columns if not c.removed}
        values = self.values(op.values, live)
        at = 0 if op.after is None else op.after + 1
        lines.insert(
            at, ModeratedLine(page=sheet.page, values=values, is_edited=True, source="user")
        )
        sheet.touched()
        return [Change(f"{sheet.rows_path}.{at}", None, values)]

    def add_column(self, op: AddColumn) -> list[Change]:
        sheet = self.sheet(op.table)
        columns = sheet.columns
        keys = [c.key for c in columns]
        if op.key in keys:
            raise self.reject("a column with this key exists")
        if op.after is not None and op.after not in keys:
            raise self.reject("the column does not exist")
        self.fits(sheet, len(sheet.rows), len(columns) + 1)
        at = 0 if op.after is None else keys.index(op.after) + 1
        columns.insert(
            at, ModeratedColumn(key=op.key, label=op.label, is_edited=True, source="user")
        )
        sheet.touched()
        return [Change(f"{sheet.columns_path}.{op.key}", None, op.label)]

    def rename(self, op: Rename) -> list[Change]:
        if op.table is not None and op.of != "column":
            raise self.reject("only a column is renamed in a table")
        if op.of == "field":
            item = self.field(op.key)
            before, item.label = item.label, op.label
            self.touched(item)
            return [Change(f"fields.{op.key}.label", before, op.label)]
        if op.of == "table":
            table = self.table(op.key)
            before, table.label = table.label, op.label
            table.is_edited = True
            return [Change(f"tables.{op.key}.label", before, op.label)]
        sheet = self.sheet(op.table)
        column = self.column(sheet, op.key)
        before, column.label = column.label, op.label
        column.is_edited = True
        sheet.touched()
        return [Change(f"{sheet.columns_path}.{op.key}.label", before, op.label)]

    def add_table(self, op: AddTable) -> list[Change]:
        tables = self.side.tables
        # Removed tables keep their key and count: a key never names two tables (ADR-0027).
        if any(t.key == op.key for t in tables):
            raise self.reject("a table with this key exists")
        if len(tables) >= MAX_TABLES:
            raise self.reject(f"an invoice holds at most {MAX_TABLES} tables")
        keys = [c.key for c in op.columns]
        if len(set(keys)) != len(keys):
            raise self.reject("two columns have the same key")
        table = ModeratedTable(
            key=op.key,
            label=op.label,
            page=self.page(op.page),
            box=op.box,
            columns=[ModeratedColumn(key=c.key, label=c.label, source="user") for c in op.columns],
            rows=[],
        )
        self.fits(_table_sheet(table), len(op.rows), len(keys))
        table.rows = [
            ModeratedLine(page=table.page, values=self.values(row, set(keys)), source="user")
            for row in op.rows
        ]
        tables.append(table)
        return [Change(f"tables.{op.key}", None, table.model_dump(mode="json"))]


def apply_edit(invoice: Editable, ops: list[Op], actor: Actor) -> list[Change]:
    """Applies the ops to the invoice's reviewed copy, in order, all or none.

    On success the invoice holds a new result (version + 1, the editor in `metadata`) and a
    rebuilt `search_text`; an op that changes nothing still counts (AC6). Raises
    `EditRejected` and leaves the invoice as it was otherwise.
    """
    if invoice.result is None:
        raise EditRejected("This invoice has no result to edit.")
    stored = read_stored(invoice.result, invoice).model_copy(deep=True)
    editor = _Editor(stored, invoice.page_count)
    changes: list[Change] = []
    for position, op in enumerate(ops):
        editor.position = position
        changes += editor.apply(op)

    stored.version += 1
    stored.metadata.edited_by = EditedBy(kind=actor.kind, id=actor.id)
    stored.metadata.edited_by_name = actor.name
    stored.metadata.edited_at = datetime.now(UTC)
    # A new dict: SQLAlchemy does not see changes made inside a JSONB value.
    invoice.result = stored.model_dump(mode="json")
    invoice.search_text = search_text(invoice.file_name, stored)
    return changes


def history_rows(
    invoice_id: UUID, organization_id: UUID, version: int, changes: list[Change], actor: Actor
) -> list[InvoiceEdit]:
    """One history row per change, to add in the edit's own transaction (AC11)."""
    return [
        InvoiceEdit(
            invoice_id=invoice_id,
            organization_id=organization_id,
            actor_kind=actor.kind,
            actor_id=actor.id,
            version=version,
            path=change.path,
            before=change.before,
            after=change.after,
        )
        for change in changes
    ]
