"""The JSON stored for an invoice (JSONB) and returned by the API.

Built by our code from the model's plain-text answer, never written by the model."""

from typing import Annotated, Any

from pydantic import BaseModel, Field, model_validator


class ExtractedField(BaseModel):
    key: str
    label: str
    value: str
    confidence: Annotated[int, Field(ge=0, le=100)]
    # Empty when the model is sure.
    reason: str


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
