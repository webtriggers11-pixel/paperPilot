"""The result stored for an invoice (JSONB) and returned by the API, in its third shape (ADR-0025).

`prediction` is what the AI read and is never edited. `moderated` is the reviewed copy that
people edit. `metadata` holds the file's facts and who edited last. Results saved before this
shape (ADR-0016) have no `prediction` key; `read_stored` turns either shape into this one, so
the API only ever answers in it.
"""

from copy import deepcopy
from dataclasses import dataclass, field
from datetime import datetime
from typing import Annotated, Any, Literal, Protocol
from uuid import UUID

from pydantic import (
    BaseModel,
    Field,
    SerializerFunctionWrapHandler,
    model_serializer,
    model_validator,
)

from app.modules.invoices.result import Extraction

type Source = Literal["ai", "user"]
type Page = Annotated[int, Field(ge=1)]


class Box(BaseModel):
    """A rectangle on a page, in fractions of its width and height, from the top left corner."""

    x: Annotated[float, Field(ge=0, le=1)]
    y: Annotated[float, Field(ge=0, le=1)]
    w: Annotated[float, Field(gt=0, le=1)]
    h: Annotated[float, Field(gt=0, le=1)]

    @model_validator(mode="after")
    def _inside_the_page(self) -> "Box":
        # A little room for floating point: 0.1 + 0.9 is 1.0000000000000002.
        if self.x + self.w > 1 + 1e-9 or self.y + self.h > 1 + 1e-9:
            raise ValueError("The box is outside the page.")
        return self


class _Removable(BaseModel):
    # Left out of the JSON until the entry is removed (FEAT-010 plan, note 4).
    removed: bool = False

    @model_serializer(mode="wrap")
    def _leave_out_not_removed(self, handler: SerializerFunctionWrapHandler) -> dict[str, Any]:
        data = handler(self)
        if not self.removed:
            data.pop("removed", None)
        return data


class PredictedField(BaseModel):
    key: str
    label: str
    value: str | None
    # The page the value was found on by our code, or null (ADR-0026).
    page: Page | None = None
    # Results read before ADR-0020 carry a number; newer ones carry `check` instead.
    confidence: Annotated[int, Field(ge=0, le=100)] | None = None
    check: bool = False
    reason: str = ""


class ModeratedField(_Removable, PredictedField):
    box: Box | None = None
    is_editable: bool = True
    is_edited: bool = False
    source: Source = "ai"


class Column(BaseModel):
    key: str
    label: str


class ModeratedColumn(_Removable, Column):
    is_edited: bool = False
    source: Source = "ai"


class PredictedLine(BaseModel):
    page: Page | None = None
    values: dict[str, str | None]


class ModeratedLine(_Removable, PredictedLine):
    is_edited: bool = False
    source: Source = "ai"


class PredictedSide(BaseModel):
    fields: list[PredictedField]
    line_item_columns: list[Column]
    line_items: list[PredictedLine]


class ModeratedTable(_Removable):
    """A table a person made from an area drawn on the PDF (ADR-0027): rows shaped like line
    items, each on the table's page. Only people make them, so `prediction` has none."""

    key: str
    label: str
    page: Page | None = None
    box: Box | None = None
    columns: list[ModeratedColumn]
    rows: list[ModeratedLine]
    is_edited: bool = False
    source: Literal["user"] = "user"


class ModeratedSide(BaseModel):
    fields: list[ModeratedField]
    line_item_columns: list[ModeratedColumn]
    line_items: list[ModeratedLine]
    # In creation order. Results stored before ADR-0027 have none: no migration.
    tables: list[ModeratedTable] = Field(default_factory=list)

    @model_serializer(mode="wrap")
    def _leave_out_no_tables(self, handler: SerializerFunctionWrapHandler) -> dict[str, Any]:
        # Left out until a table is made, as `removed` is: a result without tables is stored
        # and answered in the shape it had before ADR-0027, and reads back as `[]`.
        data = handler(self)
        if not self.tables:
            data.pop("tables", None)
        return data


class EditedBy(BaseModel):
    kind: Literal["user", "admin"]
    id: UUID


class Metadata(BaseModel):
    file_name: str
    file_size: int
    # The row's, counted from the PDF, never the model's.
    page_count: int | None
    source: Literal["upload", "email"]
    uploaded_at: datetime
    extracted_at: datetime | None
    model: str | None
    prompt_id: UUID | None
    edited_by: EditedBy | None = None
    edited_by_name: str | None = None
    edited_at: datetime | None = None


class StoredResult(BaseModel):
    # Counts edits; it is not a schema version (plan, note 7).
    version: int
    metadata: Metadata
    prediction: PredictedSide
    moderated: ModeratedSide


class InvoiceFacts(Protocol):
    """What `metadata_for` reads from an invoice row."""

    file_name: str
    file_size: int
    page_count: int | None
    created_at: datetime
    finished_at: datetime | None
    model: str | None
    prompt_id: UUID | None

    @property
    def source(self) -> Literal["upload", "email"]: ...


@dataclass(frozen=True)
class Located:
    """The page of each value, found by our code: fields by key, line items by position."""

    fields: dict[str, int | None] = field(default_factory=dict)
    lines: list[int | None] = field(default_factory=list)


def metadata_for(invoice: InvoiceFacts) -> Metadata:
    """The row's facts. `uploaded_at` is `created_at`: `queued_at` moves on every retry."""
    return Metadata(
        file_name=invoice.file_name,
        file_size=invoice.file_size,
        page_count=invoice.page_count,
        source=invoice.source,
        uploaded_at=invoice.created_at,
        extracted_at=invoice.finished_at,
        model=invoice.model,
        prompt_id=invoice.prompt_id,
    )


def _predicted(extraction: Extraction, located: Located | None) -> PredictedSide:
    pages = located or Located()
    return PredictedSide(
        fields=[
            PredictedField(
                key=item.key,
                label=item.label,
                value=item.value,
                page=pages.fields.get(item.key),
                confidence=item.confidence,
                check=item.check,
                reason=item.reason,
            )
            for item in extraction.fields
        ],
        line_item_columns=[Column(key=c.key, label=c.label) for c in extraction.line_item_columns],
        line_items=[
            PredictedLine(
                page=pages.lines[index] if index < len(pages.lines) else None,
                values=dict(values),
            )
            for index, values in enumerate(extraction.line_items)
        ],
    )


def _moderated(prediction: PredictedSide) -> ModeratedSide:
    """The reviewed copy before anyone reviewed it: the prediction plus the defaults."""
    return ModeratedSide(
        fields=[ModeratedField(**item.model_dump()) for item in prediction.fields],
        line_item_columns=[
            ModeratedColumn(**column.model_dump()) for column in prediction.line_item_columns
        ],
        line_items=[ModeratedLine(**line.model_dump()) for line in prediction.line_items],
    )


def _new(extraction: Extraction, located: Located | None, metadata: Metadata) -> StoredResult:
    prediction = _predicted(extraction, located)
    return StoredResult(
        version=1, metadata=metadata, prediction=prediction, moderated=_moderated(prediction)
    )


def fresh_result(
    extraction: Extraction, located: Located | None, metadata: Metadata
) -> dict[str, Any]:
    """The JSON to store for a new read. Without `located` every page is null."""
    return _new(extraction, located, metadata).model_dump(mode="json")


def read_stored(raw: dict[str, Any], invoice: InvoiceFacts) -> StoredResult:
    """Either stored shape, as the current one. An old result is both the prediction and the
    reviewed copy, with no pages, and takes its metadata from the row."""
    if "prediction" in raw:
        return StoredResult.model_validate(raw)
    return _new(Extraction.model_validate(raw), None, metadata_for(invoice))


def _as_model(result: StoredResult | dict[str, Any]) -> StoredResult:
    return result if isinstance(result, StoredResult) else StoredResult.model_validate(result)


def search_text(file_name: str, result: StoredResult | dict[str, Any]) -> str:
    """The file name, then every distinct value of the prediction and of the parts of the
    reviewed copy that are not removed, one per line: the AI's old value is still found (Q8)."""
    stored = _as_model(result)
    values: list[str | None] = [item.value for item in stored.prediction.fields]
    values += [v for line in stored.prediction.line_items for v in line.values.values()]
    moderated = stored.moderated
    values += [item.value for item in moderated.fields if not item.removed]
    removed_columns = {c.key for c in moderated.line_item_columns if c.removed}
    values += [
        value
        for line in moderated.line_items
        if not line.removed
        for key, value in line.values.items()
        if key not in removed_columns
    ]
    for table in moderated.tables:
        if table.removed:
            continue
        live = {c.key for c in table.columns if not c.removed}
        values += [
            value
            for row in table.rows
            if not row.removed
            for key, value in row.values.items()
            if key in live
        ]
    distinct = dict.fromkeys(value for value in values if value)
    return "\n".join([file_name, *distinct])


def merge_reread(
    previous: StoredResult | dict[str, Any], fresh: StoredResult | dict[str, Any]
) -> dict[str, Any]:
    """A new read of an invoice people have reviewed (Q4b, plan note 9).

    - The prediction is the new one.
    - Fields edited, added by a person or removed keep their reviewed entry, by key.
    - Columns a person added stay, by key, after the column they followed. Their values stay
      on rows a person added, and on the new read's rows by position while that row exists.
    - Rows a person added stay, after the new read's rows. Every other row is the new read's.
    - Tables are people's alone: they stay as they were, removed ones included (ADR-0027).
    - `version` goes up by one and the last editor is kept.
    """
    old, new = _as_model(previous), deepcopy(_as_model(fresh))
    moderated = new.moderated

    kept = {
        item.key: item
        for item in old.moderated.fields
        if item.is_edited or item.source == "user" or item.removed
    }
    fields = [kept.pop(item.key, item) for item in moderated.fields]
    moderated.fields = fields + list(kept.values())

    user_columns = [c for c in old.moderated.line_item_columns if c.source == "user"]
    columns = [c for c in moderated.line_item_columns if c.key not in {u.key for u in user_columns}]
    old_order = [c.key for c in old.moderated.line_item_columns]
    for column in user_columns:
        before = old_order[: old_order.index(column.key)]
        placed = [i for i, c in enumerate(columns) if c.key in before]
        columns.insert(placed[-1] + 1 if placed else 0, column)
    moderated.line_item_columns = columns

    # By position among the AI's rows: a row a person added must not lend its values to one.
    old_ai_rows = [line for line in old.moderated.line_items if line.source != "user"]
    for index, line in enumerate(moderated.line_items):
        if index < len(old_ai_rows):
            was = old_ai_rows[index].values
            for column in user_columns:
                if column.key in was:
                    line.values[column.key] = was[column.key]
    moderated.line_items += [line for line in old.moderated.line_items if line.source == "user"]
    moderated.tables = old.moderated.tables

    metadata = old.metadata
    new.metadata = new.metadata.model_copy(
        update={
            "edited_by": metadata.edited_by,
            "edited_by_name": metadata.edited_by_name,
            "edited_at": metadata.edited_at,
        }
    )
    new.version = old.version + 1
    return new.model_dump(mode="json")
