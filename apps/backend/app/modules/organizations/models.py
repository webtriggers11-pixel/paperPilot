from typing import Any, Literal
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Record

type OrganizationStatus = Literal["active", "suspended"]
type Role = Literal["super_admin", "member"]


class Organization(Record):
    __tablename__ = "organizations"

    name: Mapped[str]
    country: Mapped[str]
    status: Mapped[str] = mapped_column(server_default="active")

    __table_args__ = (
        CheckConstraint("status IN ('active', 'suspended')", name="status"),
        Index("uq_organizations_name", text("lower(name)"), unique=True),
    )


class User(Record):
    __tablename__ = "users"

    organization_id: Mapped[UUID | None] = mapped_column(ForeignKey("organizations.id"), index=True)
    email: Mapped[str] = mapped_column(unique=True)
    full_name: Mapped[str]
    password_hash: Mapped[str]
    role: Mapped[str]
    is_active: Mapped[bool] = mapped_column(server_default="true")

    __table_args__ = (
        CheckConstraint("role IN ('super_admin', 'member')", name="role"),
        CheckConstraint(
            "(role = 'super_admin') = (organization_id IS NULL)", name="member_has_organization"
        ),
        CheckConstraint("email = lower(email)", name="email_lowercase"),
    )


class Prompt(Record):
    """One saved version of an organization's extraction prompt. Rows are never changed."""

    __tablename__ = "prompts"

    organization_id: Mapped[UUID] = mapped_column(ForeignKey("organizations.id"))
    version: Mapped[int]
    body: Mapped[str]
    # Keys every result of this version has, as null when the invoice does not print them:
    # [{"key": "invoice_number", "label": "Invoice number"}, ...]
    header_fields: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default="[]")
    line_fields: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default="[]")
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))

    __table_args__ = (UniqueConstraint("organization_id", "version"),)
