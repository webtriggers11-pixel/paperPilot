from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, LargeBinary, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Record

type MailboxStatus = Literal["active", "paused", "needs_reconnect", "disconnected"]

ACTIVE = "active"
PAUSED = "paused"
NEEDS_RECONNECT = "needs_reconnect"
DISCONNECTED = "disconnected"
STATUSES: tuple[MailboxStatus, ...] = (ACTIVE, PAUSED, NEEDS_RECONNECT, DISCONNECTED)
# A token is kept exactly while the connector can run.
RUNNING: tuple[MailboxStatus, ...] = (ACTIVE, PAUSED)

# Where an admin may move a connector: PATCH `status` (active, paused) or disconnect.
# Connecting the same address again is the way back from needs_reconnect and disconnected.
TRANSITIONS: dict[str, frozenset[str]] = {
    ACTIVE: frozenset({PAUSED, DISCONNECTED}),
    PAUSED: frozenset({ACTIVE, DISCONNECTED}),
    NEEDS_RECONNECT: frozenset({DISCONNECTED}),
    DISCONNECTED: frozenset(),
}

# Shown as the connector's last error when its token is gone or no longer accepted.
RECONNECT = "Connect this mailbox again."


def normalize_address(address: str) -> str:
    """The address a connector holds: lowercase, with googlemail.com treated as gmail.com.

    Dots and `+` tags are kept: in Workspace domains they may name different mailboxes.
    """
    local, at, domain = address.strip().lower().rpartition("@")
    if not at or not local or not domain:
        raise ValueError("This is not an email address.")
    if domain == "googlemail.com":
        domain = "gmail.com"
    return f"{local}@{domain}"


class Mailbox(Record):
    """One Gmail account feeding one organization. Only its refresh token is kept, encrypted."""

    __tablename__ = "mailboxes"

    organization_id: Mapped[UUID] = mapped_column(ForeignKey("organizations.id"), index=True)
    email: Mapped[str]
    status: Mapped[str] = mapped_column(server_default=ACTIVE)
    # AES-256-GCM: nonce, then ciphertext and tag; see secrets.TokenBox.
    token_ciphertext: Mapped[bytes | None] = mapped_column(LargeBinary)
    key_version: Mapped[str | None]
    # Mail received before this is never imported.
    since: Mapped[datetime]
    # Gmail search words added to every query, e.g. "from:billing@supplier.com".
    filter: Mapped[str | None]
    connected_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    connected_at: Mapped[datetime] = mapped_column(server_default=func.now())
    last_checked_at: Mapped[datetime | None]
    last_imported_at: Mapped[datetime | None]
    imported_count: Mapped[int] = mapped_column(server_default="0")
    skipped_count: Mapped[int] = mapped_column(server_default="0")
    # Consecutive failed checks; the wait before the next one doubles with each.
    failed_checks: Mapped[int] = mapped_column(server_default="0")
    # Fixed PaperPilot text, never Google's.
    last_error: Mapped[str | None]
    next_check_at: Mapped[datetime] = mapped_column(server_default=func.now())
    # The lease of the check running now; a dead check's lease simply expires.
    checking_until: Mapped[datetime | None]

    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        CheckConstraint(
            "status IN ('active', 'paused', 'needs_reconnect', 'disconnected')", name="status"
        ),
        CheckConstraint("char_length(filter) <= 200", name="filter_length"),
        CheckConstraint(
            "(status IN ('active', 'paused')) = (token_ciphertext IS NOT NULL)",
            name="token_while_running",
        ),
        # A connector that is not disconnected holds its address, across organizations.
        Index(
            "uq_mailboxes_email_live",
            "email",
            unique=True,
            postgresql_where=text("status <> 'disconnected'"),
        ),
        Index("ix_mailboxes_status_next_check_at", "status", "next_check_at"),
    )

    def __repr__(self) -> str:
        # Never the token, not even encrypted.
        return f"Mailbox(id={self.id}, organization={self.organization_id}, status={self.status})"

    def erase_token(self) -> None:
        """A secret, not business data: erased, while the row stays (ADR-0019, ADR-0021)."""
        self.token_ciphertext = None
        self.key_version = None

    def mark_needs_reconnect(self, error: str = RECONNECT) -> None:
        self.status = NEEDS_RECONNECT
        self.last_error = error
        self.erase_token()


class SeenMessage(Record):
    """A Gmail message a connector has handled, with or without a usable PDF (AC11)."""

    __tablename__ = "mail_seen_messages"

    mailbox_id: Mapped[UUID] = mapped_column(ForeignKey("mailboxes.id"))
    gmail_message_id: Mapped[str]
    # Gmail's internalDate.
    received_at: Mapped[datetime | None]
    imported: Mapped[int] = mapped_column(server_default="0")
    skipped: Mapped[int] = mapped_column(server_default="0")

    __table_args__ = (UniqueConstraint("mailbox_id", "gmail_message_id"),)
