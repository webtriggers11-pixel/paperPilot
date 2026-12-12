"""Gmail connectors in the admin portal: list, Google sign-in, options, pause and disconnect.

Google sign-in (ADR-0021): `connect` keeps a single-use `state` and the PKCE verifier in Redis
for 10 minutes, bound to the admin and the organization, and returns Google's consent URL.
Google sends the browser back to the portal page /admin/mailboxes/return, which POSTs what it
got to `callback` (the admin cookie is SameSite=Strict, so it does not come with Google's
redirect). The callback always answers with a portal path built here, carrying a code from a
fixed list; Google's own words never reach the admin, the logs or the activity log.

Tokens are never logged, audited or returned; failures are logged by exception type only.
"""

import asyncio
import hashlib
import json
import logging
from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import case, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.http import Database, Services
from app.modules.audit import log
from app.modules.auth.access import AdminNotClient
from app.modules.mailboxes.gmail import Google, GoogleError, new_state, new_verifier
from app.modules.mailboxes.models import (
    ACTIVE,
    DISCONNECTED,
    NEEDS_RECONNECT,
    PAUSED,
    Mailbox,
    MailboxStatus,
    normalize_address,
)
from app.modules.mailboxes.secrets import TokenBox, TokenUnreadable
from app.modules.organizations.models import Organization, User

logger = logging.getLogger(__name__)

# How long a started sign-in may take.
STATE_SECONDS = 600
FIELD_LIMIT = 2048
FILTER_LIMIT = 200
NOT_CONFIGURED = "Email import is not configured."
SUSPENDED = "This organization is suspended."
NOT_FOUND = "This mailbox does not exist."
ALREADY_DISCONNECTED = "This mailbox is already disconnected."
RECONNECT_FIRST = "Connect this mailbox again first."
DISCONNECTED_FINAL = "This mailbox is disconnected. Connect it again instead."
# Where an unknown or foreign `state` sends the admin: its organization is not known.
UNKNOWN_STATE = "/admin/organizations?mailbox=error&code=state"
# Characters a filter may not have: brackets would let it escape `(<filter>)` in the query.
FORBIDDEN = frozenset("(){}")

type Code = Literal["denied", "state", "scope", "no_refresh", "conflict", "suspended", "google"]


class MailboxOut(BaseModel):
    id: UUID
    email: str
    status: MailboxStatus
    since: datetime
    filter: str | None
    # The full name of the admin who connected it.
    connected_by: str
    connected_at: datetime
    last_checked_at: datetime | None
    last_imported_at: datetime | None
    imported_count: int
    skipped_count: int
    failed_checks: int
    last_error: str | None


class Mailboxes(BaseModel):
    """Not paged: an organization has a handful."""

    configured: bool
    items: list[MailboxOut]


class SignInUrl(BaseModel):
    url: str


type Field2048 = Annotated[str, Field(max_length=FIELD_LIMIT)]


class CallbackIn(BaseModel):
    """What Google put in the address of the landing page."""

    state: Field2048
    code: Field2048 | None = None
    error: Field2048 | None = None


class Redirect(BaseModel):
    """A path of the admin portal, built by the server."""

    redirect: str


class MailboxChange(BaseModel):
    # A UTC day: mail received from its midnight on is imported.
    since: date | None = None
    # Absent: unchanged. Null or blank: no filter.
    filter: str | None = None
    status: Literal["active", "paused"] | None = None

    @field_validator("filter")
    @classmethod
    def _plain_search_words(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if len(value) > FILTER_LIMIT:
            raise ValueError(f"Use at most {FILTER_LIMIT} characters.")
        if FORBIDDEN & set(value):
            raise ValueError("Leave out brackets: ( ) { }.")
        if value.count('"') % 2:
            # An open quote could join the filter with the date limit that comes before it.
            raise ValueError('Close every quote: use " in pairs.')
        if any(ord(char) < 32 or ord(char) == 127 for char in value):
            raise ValueError("Use letters, numbers and Gmail search words only.")
        return value or None


router = APIRouter(prefix="/admin", tags=["mailboxes"])


@router.get("/organizations/{organization_id}/mailboxes")
async def list_mailboxes(
    organization_id: UUID, _: AdminNotClient, request: Request, db: Database
) -> Mailboxes:
    await _find_organization(db, organization_id)
    rows = await db.execute(
        _with_admin()
        .where(Mailbox.organization_id == organization_id)
        .order_by(
            case((Mailbox.status == DISCONNECTED, 1), else_=0),
            Mailbox.connected_at.desc(),
            Mailbox.id.desc(),
        )
    )
    return Mailboxes(
        configured=_configured(request), items=[_out(mailbox, name) for mailbox, name in rows]
    )


@router.post("/organizations/{organization_id}/mailboxes/connect")
async def connect_mailbox(
    organization_id: UUID,
    admin: AdminNotClient,
    request: Request,
    db: Database,
    services: Services,
) -> SignInUrl:
    organization = await _find_organization(db, organization_id)
    if organization.status != "active":
        raise HTTPException(409, SUSPENDED)
    google = _google(request)
    if google is None or not _configured(request):
        raise HTTPException(503, NOT_CONFIGURED)
    verifier = new_verifier()
    flow = json.dumps(
        {"admin_id": str(admin.id), "organization_id": str(organization_id), "verifier": verifier}
    )
    for _ in range(3):
        state = new_state()
        if await services.redis.set(_state_key(state), flow, ex=STATE_SECONDS, nx=True):
            return SignInUrl(url=google.authorize_url(state, verifier))
    raise RuntimeError("no unused sign-in state was found")


@router.post("/mailboxes/callback")
async def finish_sign_in(
    body: CallbackIn,
    admin: AdminNotClient,
    request: Request,
    db: Database,
    services: Services,
) -> Redirect:
    # Consumed first, whatever happens next: a state works once.
    flow = _flow(await services.redis.getdel(_state_key(body.state)))
    if flow is None or flow[0] != admin.id:
        logger.info("Gmail sign-in ended: state")
        return Redirect(redirect=UNKNOWN_STATE)
    _, organization_id, verifier = flow

    def ended(code: Code) -> Redirect:
        logger.info("Gmail sign-in for organization %s ended: %s", organization_id, code)
        return Redirect(redirect=_back(organization_id, f"error&code={code}"))

    if body.error is not None:
        return ended("denied")
    organization = await db.get(Organization, organization_id)
    if organization is None:
        return Redirect(redirect=UNKNOWN_STATE)
    if organization.status != "active":
        return ended("suspended")
    google, box = _google(request), _box(request)
    if google is None or box is None or not body.code:
        return ended("google")

    try:
        tokens = await asyncio.to_thread(google.exchange, body.code, verifier)
    except GoogleError as error:
        logger.warning("Gmail sign-in: the code exchange failed: %s", type(error).__name__)
        return ended("google")
    refresh_token = tokens.refresh_token
    if refresh_token is None:
        await _revoke(google, tokens.access_token)
        return ended("no_refresh")
    if not tokens.can_read_mail:
        await _revoke(google, refresh_token)
        return ended("scope")
    try:
        email = normalize_address(await asyncio.to_thread(google.profile, tokens.access_token))
    except (GoogleError, ValueError) as error:
        logger.warning("Gmail sign-in: the profile could not be read: %s", type(error).__name__)
        await _revoke(google, refresh_token)
        return ended("google")

    try:
        saved = await _save(db, request, admin, organization_id, email, refresh_token, box)
    except IntegrityError as error:
        await db.rollback()
        if getattr(error.orig, "sqlstate", None) != "23505":  # unique_violation
            # The type only: the statement's values hold the address and the sealed token.
            logger.error("Gmail sign-in could not be saved: %s", type(error).__name__)
            await _revoke(google, refresh_token)
            return ended("google")
        saved = False
    if not saved:
        # Not revoked: Google would end the whole grant of this account, including the
        # connector that already uses this address.
        return ended("conflict")
    logger.info("Gmail sign-in for organization %s ended: connected", organization_id)
    return Redirect(redirect=_back(organization_id, "connected"))


@router.patch("/mailboxes/{mailbox_id}")
async def change_mailbox(
    mailbox_id: UUID,
    body: MailboxChange,
    admin: AdminNotClient,
    request: Request,
    db: Database,
) -> MailboxOut:
    _check_since(body.since, request.app.state.mailbox_since_days)
    mailbox = await _find_mailbox(db, mailbox_id)
    if mailbox.status == DISCONNECTED:
        raise HTTPException(409, DISCONNECTED_FINAL)
    if mailbox.status == NEEDS_RECONNECT:
        raise HTTPException(409, RECONNECT_FIRST)

    def audit(action: str, **details: object) -> None:
        log.record(
            db,
            request,
            action,
            actor_id=admin.id,
            organization_id=mailbox.organization_id,
            target_id=mailbox.id,
            mailbox_id=str(mailbox.id),
            **details,
        )

    since_changed: dict[str, str] = {}
    if body.since is not None:
        since = datetime.combine(body.since, time(), UTC)
        if since != mailbox.since:
            mailbox.since = since
            since_changed["since"] = body.since.isoformat()
    filter_changed = "filter" in body.model_fields_set and body.filter != mailbox.filter
    if filter_changed:
        mailbox.filter = body.filter
    if since_changed or filter_changed:
        # The filter's words are left out: they may name people.
        audit("mailbox.changed", filter_changed=filter_changed, **since_changed)
    if body.status is not None and body.status != mailbox.status:
        mailbox.status = body.status
        if body.status == PAUSED:
            audit("mailbox.paused")
        else:
            mailbox.next_check_at = func.now()
            mailbox.failed_checks = 0
            audit("mailbox.resumed")
    await db.commit()
    return await _get(db, mailbox_id)


@router.post("/mailboxes/{mailbox_id}/disconnect")
async def disconnect_mailbox(
    mailbox_id: UUID, admin: AdminNotClient, request: Request, db: Database
) -> MailboxOut:
    mailbox = await _find_mailbox(db, mailbox_id)
    if mailbox.status == DISCONNECTED:
        raise HTTPException(409, ALREADY_DISCONNECTED)
    revoked = False
    google, box = _google(request), _box(request)
    if mailbox.token_ciphertext is not None and google is not None and box is not None:
        try:
            token, _ = box.open(mailbox.token_ciphertext, mailbox.key_version, mailbox.id)
        except TokenUnreadable:
            logger.warning("mailbox %s: the token could not be read to revoke it", mailbox.id)
        else:
            revoked = await _revoke(google, token)
    mailbox.erase_token()
    mailbox.status = DISCONNECTED
    log.record(
        db,
        request,
        "mailbox.disconnected",
        actor_id=admin.id,
        organization_id=mailbox.organization_id,
        target_id=mailbox.id,
        mailbox_id=str(mailbox.id),
        revoked=revoked,
    )
    await db.commit()
    return await _get(db, mailbox_id)


# Sign-in


def _state_key(state: str) -> str:
    # Only the hash is the key: reading Redis does not give a usable state.
    return f"mailbox-oauth:{hashlib.sha256(state.encode()).hexdigest()}"


def _flow(raw: bytes | str | None) -> tuple[UUID, UUID, str] | None:
    """(admin, organization, verifier) of a started sign-in."""
    if raw is None:
        return None
    try:
        data = json.loads(raw)
        return UUID(data["admin_id"]), UUID(data["organization_id"]), str(data["verifier"])
    except (ValueError, TypeError, KeyError):
        return None


def _back(organization_id: UUID, outcome: str) -> str:
    return f"/admin/organizations/{organization_id}?tab=mailboxes&mailbox={outcome}"


async def _save(
    db: AsyncSession,
    request: Request,
    admin: User,
    organization_id: UUID,
    email: str,
    refresh_token: str,
    box: TokenBox,
) -> bool:
    """Connects `email` to the organization in one transaction. False: another organization
    holds the address."""
    holder = await db.scalar(
        select(Mailbox)
        .where(Mailbox.email == email, Mailbox.status != DISCONNECTED)
        .with_for_update()
    )
    if holder is not None and holder.organization_id != organization_id:
        await db.rollback()
        return False
    if holder is not None:
        # The same address again: a new token, running again, with its history kept.
        mailbox = holder
        mailbox.status = ACTIVE
        mailbox.last_error = None
        mailbox.failed_checks = 0
        mailbox.next_check_at = func.now()
        # A check still running with the old token loses its lease, so its "needs sign-in
        # again" cannot undo this connection.
        mailbox.checking_until = None
        mailbox.connected_by = admin.id
        mailbox.connected_at = func.now()
    else:
        # The token is sealed with the ID, and a running row must hold a token: the ID first.
        today = datetime.now(UTC).date()
        mailbox = Mailbox(
            id=await db.scalar(text("SELECT uuidv7()")),
            organization_id=organization_id,
            email=email,
            since=datetime.combine(
                today - timedelta(days=request.app.state.mailbox_since_days), time(), UTC
            ),
            connected_by=admin.id,
        )
    mailbox.token_ciphertext, mailbox.key_version = box.seal(refresh_token, mailbox.id)
    if holder is None:
        db.add(mailbox)
    await db.flush()
    log.record(
        db,
        request,
        "mailbox.connected",
        actor_id=admin.id,
        organization_id=organization_id,
        target_id=mailbox.id,
        mailbox_id=str(mailbox.id),
        email=email,
        reconnected=holder is not None,
    )
    await db.commit()
    return True


async def _revoke(google: Google, token: str) -> bool:
    """Best effort: a failure is logged by type and does not stop anything."""
    try:
        await asyncio.to_thread(google.revoke, token)
    except GoogleError as error:
        logger.warning("a Gmail token could not be revoked: %s", type(error).__name__)
        return False
    return True


# Helpers


def _google(request: Request) -> Google | None:
    return request.app.state.google


def _box(request: Request) -> TokenBox | None:
    return request.app.state.token_box


def _configured(request: Request) -> bool:
    return request.app.state.google is not None and request.app.state.token_box is not None


def _check_since(since: date | None, days: int) -> None:
    if since is None:
        return
    today = datetime.now(UTC).date()
    message = None
    if since > today:
        message = "Choose today or a day before it."
    elif since < today - timedelta(days=days):
        message = f"Choose a day in the last {days} days."
    if message:
        raise RequestValidationError(
            [{"loc": ("body", "since"), "msg": message, "type": "value_error"}]
        )


def _with_admin():
    return select(Mailbox, User.full_name).join(User, User.id == Mailbox.connected_by)


def _out(mailbox: Mailbox, connected_by: str) -> MailboxOut:
    return MailboxOut(
        id=mailbox.id,
        email=mailbox.email,
        status=mailbox.status,
        since=mailbox.since,
        filter=mailbox.filter,
        connected_by=connected_by,
        connected_at=mailbox.connected_at,
        last_checked_at=mailbox.last_checked_at,
        last_imported_at=mailbox.last_imported_at,
        imported_count=mailbox.imported_count,
        skipped_count=mailbox.skipped_count,
        failed_checks=mailbox.failed_checks,
        last_error=mailbox.last_error,
    )


async def _get(db: AsyncSession, mailbox_id: UUID) -> MailboxOut:
    row = (
        await db.execute(
            _with_admin().where(Mailbox.id == mailbox_id).execution_options(populate_existing=True)
        )
    ).one()
    return _out(*row)


async def _find_mailbox(db: AsyncSession, mailbox_id: UUID) -> Mailbox:
    mailbox = await db.get(Mailbox, mailbox_id, with_for_update=True)
    if mailbox is None:
        raise HTTPException(404, NOT_FOUND)
    return mailbox


async def _find_organization(db: AsyncSession, organization_id: UUID) -> Organization:
    organization = await db.get(Organization, organization_id)
    if organization is None:
        raise HTTPException(404, "This organization does not exist.")
    return organization
