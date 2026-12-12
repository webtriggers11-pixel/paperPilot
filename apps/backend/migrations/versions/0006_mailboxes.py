"""Gmail connectors, the messages they have seen, and where an imported invoice came from"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade() -> None:
    op.create_table(
        "mailboxes",
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("email", sa.String(), nullable=False),
        sa.Column("status", sa.String(), server_default="active", nullable=False),
        sa.Column("token_ciphertext", sa.LargeBinary(), nullable=True),
        sa.Column("key_version", sa.String(), nullable=True),
        sa.Column("since", sa.DateTime(timezone=True), nullable=False),
        sa.Column("filter", sa.String(), nullable=True),
        sa.Column("connected_by", sa.Uuid(), nullable=False),
        sa.Column(
            "connected_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("last_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_imported_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("imported_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("skipped_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("failed_checks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("last_error", sa.String(), nullable=True),
        sa.Column(
            "next_check_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("checking_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("email = lower(email)", name=op.f("ck_mailboxes_email_lowercase")),
        sa.CheckConstraint(
            "status IN ('active', 'paused', 'needs_reconnect', 'disconnected')",
            name=op.f("ck_mailboxes_status"),
        ),
        sa.CheckConstraint("char_length(filter) <= 200", name=op.f("ck_mailboxes_filter_length")),
        sa.CheckConstraint(
            "(status IN ('active', 'paused')) = (token_ciphertext IS NOT NULL)",
            name=op.f("ck_mailboxes_token_while_running"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"], name=op.f("fk_mailboxes_organization_id")
        ),
        sa.ForeignKeyConstraint(
            ["connected_by"], ["users.id"], name=op.f("fk_mailboxes_connected_by")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mailboxes")),
    )
    op.create_index("ix_mailboxes_organization_id", "mailboxes", ["organization_id"])
    op.create_index(
        "uq_mailboxes_email_live",
        "mailboxes",
        ["email"],
        unique=True,
        postgresql_where=sa.text("status <> 'disconnected'"),
    )
    op.create_index("ix_mailboxes_status_next_check_at", "mailboxes", ["status", "next_check_at"])

    op.create_table(
        "mail_seen_messages",
        sa.Column("mailbox_id", sa.Uuid(), nullable=False),
        sa.Column("gmail_message_id", sa.String(), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("imported", sa.Integer(), server_default="0", nullable=False),
        sa.Column("skipped", sa.Integer(), server_default="0", nullable=False),
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["mailbox_id"], ["mailboxes.id"], name=op.f("fk_mail_seen_messages_mailbox_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mail_seen_messages")),
        sa.UniqueConstraint(
            "mailbox_id",
            "gmail_message_id",
            name=op.f("uq_mail_seen_messages_mailbox_id_gmail_message_id"),
        ),
    )

    op.add_column("invoices", sa.Column("mailbox_id", sa.Uuid(), nullable=True))
    op.add_column("invoices", sa.Column("email_sender", sa.String(), nullable=True))
    op.add_column("invoices", sa.Column("email_subject", sa.String(), nullable=True))
    op.add_column("invoices", sa.Column("content_sha256", sa.LargeBinary(), nullable=True))
    op.create_foreign_key(
        op.f("fk_invoices_mailbox_id"), "invoices", "mailboxes", ["mailbox_id"], ["id"]
    )
    op.create_check_constraint(
        op.f("ck_invoices_imported_has_sha256"),
        "invoices",
        "(mailbox_id IS NULL) = (content_sha256 IS NULL)",
    )
    op.create_index(
        "uq_invoices_organization_id_content_sha256",
        "invoices",
        ["organization_id", "content_sha256"],
        unique=True,
        postgresql_where=sa.text("mailbox_id IS NOT NULL"),
    )
    op.create_index(
        "ix_invoices_organization_id_created_at_imported",
        "invoices",
        ["organization_id", "created_at"],
        postgresql_where=sa.text("mailbox_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_invoices_organization_id_created_at_imported", table_name="invoices")
    op.drop_index("uq_invoices_organization_id_content_sha256", table_name="invoices")
    op.drop_constraint(op.f("ck_invoices_imported_has_sha256"), "invoices", type_="check")
    op.drop_constraint(op.f("fk_invoices_mailbox_id"), "invoices", type_="foreignkey")
    for name in ("content_sha256", "email_subject", "email_sender", "mailbox_id"):
        op.drop_column("invoices", name)
    op.drop_table("mail_seen_messages")
    op.drop_index("ix_mailboxes_status_next_check_at", table_name="mailboxes")
    op.drop_index("uq_mailboxes_email_live", table_name="mailboxes")
    op.drop_index("ix_mailboxes_organization_id", table_name="mailboxes")
    op.drop_table("mailboxes")
