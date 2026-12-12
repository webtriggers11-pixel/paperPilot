"""required header and line-item fields on each prompt version"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"


def upgrade() -> None:
    # Existing versions get no required fields, so they read invoices as before.
    for name in ("header_fields", "line_fields"):
        op.add_column(
            "prompts",
            sa.Column(name, postgresql.JSONB(), server_default="[]", nullable=False),
        )


def downgrade() -> None:
    op.drop_column("prompts", "line_fields")
    op.drop_column("prompts", "header_fields")
