from typing import Any
from uuid import UUID

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.audit.models import AuditEvent


def record(
    db: AsyncSession | Session,
    request: Request | str,
    action: str,
    *,
    actor_id: UUID | None,
    organization_id: UUID | None = None,
    target_id: UUID | None = None,
    **details: Any,
) -> None:
    """Adds an event to the caller's transaction, so it is saved exactly when the change is.

    Workers have no request; they pass the ID of the request that started the job.

    Never pass passwords, prompt text or invoice contents in `details`.
    """
    db.add(
        AuditEvent(
            action=action,
            actor_id=actor_id,
            organization_id=organization_id,
            target_id=target_id,
            request_id=request if isinstance(request, str) else request.state.request_id,
            details=details,
        )
    )
