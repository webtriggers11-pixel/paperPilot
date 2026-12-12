"""the cost of each read, with the prices it was worked out at"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"

# Reads before this change were billed but never priced: they get the default prices of the
# time (US$ per million tokens, gemini-3.6-flash; see ADR-0018), which the rows then record.
BACKFILL = """
UPDATE invoices
   SET price_input_per_million = 1.50,
       price_output_per_million = 7.50,
       cost_usd = (coalesce(input_tokens, 0) * 1.50 + coalesce(output_tokens, 0) * 7.50) / 1000000
 WHERE input_tokens IS NOT NULL OR output_tokens IS NOT NULL
"""


def upgrade() -> None:
    op.add_column("invoices", sa.Column("cost_usd", sa.Numeric(14, 8), nullable=True))
    for name in ("price_input_per_million", "price_output_per_million"):
        op.add_column("invoices", sa.Column(name, sa.Numeric(10, 4), nullable=True))
    op.execute(BACKFILL)


def downgrade() -> None:
    for name in ("price_output_per_million", "price_input_per_million", "cost_usd"):
        op.drop_column("invoices", name)
