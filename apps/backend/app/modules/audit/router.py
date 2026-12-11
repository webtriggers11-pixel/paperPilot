from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, select

from app.core.http import Database, Page, Paging
from app.modules.audit.models import AuditEvent
from app.modules.auth.access import Admin
from app.modules.organizations.models import Organization, User


class AuditEventOut(BaseModel):
    id: UUID
    at: datetime
    action: str
    actor: str | None
    organization: str | None
    target_id: UUID | None
    request_id: str
    details: dict[str, Any]


router = APIRouter(prefix="/admin/audit-events", tags=["audit log"])


@router.get("")
async def list_events(
    _: Admin, db: Database, paging: Paging, organization_id: UUID | None = None
) -> Page[AuditEventOut]:
    filters = [AuditEvent.organization_id == organization_id] if organization_id else []
    rows = await db.execute(
        select(AuditEvent, User.email, Organization.name)
        .outerjoin(User, User.id == AuditEvent.actor_id)
        .outerjoin(Organization, Organization.id == AuditEvent.organization_id)
        .where(*filters)
        .order_by(AuditEvent.id.desc())
        .limit(paging.limit)
        .offset(paging.offset)
    )
    total = await db.scalar(select(func.count()).select_from(AuditEvent).where(*filters))
    return Page(
        items=[
            AuditEventOut(
                id=event.id,
                at=event.created_at,
                action=event.action,
                actor=email,
                organization=organization,
                target_id=event.target_id,
                request_id=event.request_id,
                details=event.details,
            )
            for event, email, organization in rows
        ],
        total=total or 0,
    )
