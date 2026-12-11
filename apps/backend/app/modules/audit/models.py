from typing import Any
from uuid import UUID

from sqlalchemy import ForeignKey, Index
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Record


class AuditEvent(Record):
    """Who did what, and when (`created_at`). Rows are only ever added."""

    __tablename__ = "audit_events"

    action: Mapped[str]
    actor_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    organization_id: Mapped[UUID | None] = mapped_column(ForeignKey("organizations.id"))
    target_id: Mapped[UUID | None]
    request_id: Mapped[str]
    details: Mapped[dict[str, Any]] = mapped_column(JSONB)

    __table_args__ = (Index("ix_audit_events_organization_id_id", "organization_id", "id"),)
