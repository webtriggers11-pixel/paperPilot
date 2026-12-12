"""Who is calling: `Admin` and `Member` are the only way an endpoint learns that."""

from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select

from app.core.http import Database, Services
from app.modules.auth import sessions
from app.modules.auth.sessions import Portal
from app.modules.organizations.models import Organization, User

ROLES: dict[Portal, str] = {"admin": "super_admin", "client": "member"}


def cookie_name(portal: Portal) -> str:
    return f"paperpilot_{portal}"


def may_enter(user: User, organization: Organization | None, portal: Portal) -> bool:
    return (
        user.is_active
        and user.role == ROLES[portal]
        and (organization is None or organization.status == "active")
    )


async def _signed_in(
    request: Request, db: Database, services: Services, portal: Portal
) -> tuple[User, Organization | None]:
    token = request.cookies.get(cookie_name(portal))
    session = await sessions.find(services.redis, token) if token else None
    if session is not None and session.portal == portal:
        # Read again on every request, so disabling a user or organization works at once.
        row = (
            await db.execute(
                select(User, Organization)
                .outerjoin(Organization, Organization.id == User.organization_id)
                .where(User.id == session.user_id)
            )
        ).one_or_none()
        if row is not None:
            user, organization = row
            subjects = [user.id] + ([organization.id] if organization else [])
            if may_enter(user, organization, portal) and not await sessions.was_ended(
                services.redis, session, *subjects
            ):
                return user, organization
    raise HTTPException(401, "Sign in to continue.")


async def _admin(request: Request, db: Database, services: Services) -> User:
    user, _ = await _signed_in(request, db, services, "admin")
    return user


class Membership:
    """A client user together with the only organization they can reach."""

    def __init__(self, user: User, organization: Organization) -> None:
        self.user = user
        self.organization = organization


async def _member(request: Request, db: Database, services: Services) -> Membership:
    user, organization = await _signed_in(request, db, services, "client")
    if organization is None:
        raise HTTPException(401, "Sign in to continue.")
    return Membership(user, organization)


async def _admin_not_client(request: Request, db: Database, services: Services) -> User:
    """An admin; a signed-in client user is told they may not (403) instead of to sign in."""
    try:
        return await _admin(request, db, services)
    except HTTPException:
        pass
    try:
        await _member(request, db, services)
    except HTTPException:
        raise HTTPException(401, "Sign in to continue.") from None
    raise HTTPException(403, "Only admins can manage mailboxes.")


Admin = Annotated[User, Depends(_admin)]
Member = Annotated[Membership, Depends(_member)]
# Mailbox routes only (FEAT-004 AC6): other admin routes keep answering 401 to clients.
AdminNotClient = Annotated[User, Depends(_admin_not_client)]
