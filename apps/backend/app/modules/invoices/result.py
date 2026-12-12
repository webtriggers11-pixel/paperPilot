"""The JSON stored for an invoice (JSONB) and returned by the API.

Built by our code from the model's plain-text answer, never written by the model."""

from typing import Annotated, Any

from pydantic import BaseModel, Field, model_validator

# Below this an old confidence number is a doubt, as the portal showed it ("Check this").
DOUBTFUL_BELOW = 70


class ExtractedField(BaseModel):
    key: str
    label: str
    # Null only for a required field the invoice does not print.
    value: str | None
    # Results read before ADR-0020 carry a number; newer ones carry `check` instead.
    confidence: Annotated[int, Field(ge=0, le=100)] | None
    # True when the model doubts the value or one of our checks fails; `reason` says why.
    check: bool = False
    reason: str

    @model_validator(mode="before")
    @classmethod
    def _check_from_confidence(cls, data: Any) -> Any:
        if isinstance(data, dict) and "check" not in data:
            sure = data.get("confidence")
            data = {**data, "check": sure is not None and sure < DOUBTFUL_BELOW}
        return data


class Column(BaseModel):
    key: str
    label: str


# Results saved when every invoice had these four columns. JSONB does not keep the order of
# an object's keys, which is why new results carry `line_item_columns`.
OLD_COLUMNS = {
    "description": "Description",
    "quantity": "Quantity",
    "unit_price": "Unit price",
    "amount": "Amount",
}


def label_for(key: str) -> str:
    return OLD_COLUMNS.get(key, key.replace("_", " ").capitalize())


def _old_order(key: str) -> int:
    return list(OLD_COLUMNS).index(key) if key in OLD_COLUMNS else len(OLD_COLUMNS)


class Extraction(BaseModel):
    """A line item has no fixed shape: its keys are the columns this invoice prints,
    and `line_item_columns` gives their printed headings, left to right."""

    fields: list[ExtractedField]
    line_item_columns: list[Column]
    line_items: list[dict[str, str | None]]

    @model_validator(mode="before")
    @classmethod
    def _name_old_columns(cls, data: Any) -> Any:
        if isinstance(data, dict) and "line_item_columns" not in data:
            seen = dict.fromkeys(key for line in data.get("line_items", []) for key in line)
            keys = sorted(seen, key=_old_order)
            data = {**data, "line_item_columns": [{"key": k, "label": label_for(k)} for k in keys]}
        return data

    def words(self) -> str:
        """Every value read, one per line, for searching: supplier, invoice number, items..."""
        values = [field.value for field in self.fields]
        values += [value for line in self.line_items for value in line.values()]
        return "\n".join(value for value in values if value)

    def with_required(
        self, header: list[dict[str, Any]], line: list[dict[str, Any]]
    ) -> "Extraction":
        """Every required key is in the result: its value, or null when it is not printed.

        Required header fields come first, in the organization's order, under its labels.
        """
        found = {field.key: field for field in self.fields}
        required = [
            found[item["key"]].model_copy(update={"label": item["label"]})
            if item["key"] in found
            else ExtractedField(
                key=item["key"], label=item["label"], value=None, confidence=None, reason=""
            )
            for item in header
        ]
        named = {item["key"] for item in header}
        fields = required + [field for field in self.fields if field.key not in named]

        labels = {item["key"]: item["label"] for item in line}
        columns = [
            column.model_copy(update={"label": labels.get(column.key, column.label)})
            for column in self.line_item_columns
        ]
        printed = {column.key for column in columns}
        columns += [Column(key=k, label=label) for k, label in labels.items() if k not in printed]
        lines = [{**dict.fromkeys(labels), **item} for item in self.line_items]
        return Extraction(fields=fields, line_item_columns=columns, line_items=lines)
