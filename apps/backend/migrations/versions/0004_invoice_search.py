"""invoice search, and indexes for lists filtered by status"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"

# The file name, then every value already read: header fields and line-item cells.
BACKFILL = r"""
UPDATE invoices SET search_text = concat_ws(E'\n',
    file_name,
    (SELECT string_agg(field->>'value', E'\n')
       FROM jsonb_array_elements(coalesce(result->'fields', '[]')) AS field),
    (SELECT string_agg(cell.value, E'\n')
       FROM jsonb_array_elements(coalesce(result->'line_items', '[]')) AS line,
            jsonb_each_text(line) AS cell)
)
"""


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.add_column(
        "invoices", sa.Column("search_text", sa.String(), server_default="", nullable=False)
    )
    op.execute(BACKFILL)
    op.create_index(
        "ix_invoices_search_text",
        "invoices",
        ["search_text"],
        postgresql_using="gin",
        postgresql_ops={"search_text": "gin_trgm_ops"},
    )
    op.create_index("ix_invoices_status_id", "invoices", ["status", "id"])
    op.create_index(
        "ix_invoices_organization_id_status_id", "invoices", ["organization_id", "status", "id"]
    )


def downgrade() -> None:
    op.drop_index("ix_invoices_organization_id_status_id", table_name="invoices")
    op.drop_index("ix_invoices_status_id", table_name="invoices")
    op.drop_index("ix_invoices_search_text", table_name="invoices")
    op.drop_column("invoices", "search_text")
    # pg_trgm stays: other databases objects may use it.
