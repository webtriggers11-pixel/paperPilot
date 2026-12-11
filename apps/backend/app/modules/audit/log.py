from typing import Any
from uuid import UUID

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.audit.models import AuditEvent


def record(
    db: AsyncSession,
    request: Request,
    action: str,
    *,
    actor_id: UUID | None,
    organization_id: UUID | None = None,
    target_id: UUID | None = None,
    **details: Any,
) -> None:
    """Adds an event to the caller's transaction, so it is saved exactly when the change is.

    Never pass passwords, prompt text or invoice contents in `details`.
    """
    db.add(
        AuditEvent(
            action=action,
            actor_id=actor_id,
            organization_id=organization_id,
            target_id=target_id,
            request_id=request.state.request_id,
            details=details,
        )
    )
