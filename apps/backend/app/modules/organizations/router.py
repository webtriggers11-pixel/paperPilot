from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    field_validator,
)
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.http import Database, Page, Paging, Services
from app.modules.audit import log
from app.modules.auth import sessions
from app.modules.auth.access import Admin
from app.modules.auth.passwords import hash_password
from app.modules.invoices.models import Invoice
from app.modules.organizations.models import Organization, OrganizationStatus, Prompt, User

DEFAULT_PROMPT = """\
Read this invoice and extract its data.

Include the invoice number, issue date, due date, supplier name, supplier address, \
supplier tax number, customer name, purchase order number, currency, net total, \
tax rate, tax amount and grand total, plus every line item.

Copy values exactly as they are printed. Leave out anything the invoice does not show."""

type Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
type Country = Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")]
type PromptBody = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20_000)
]


class OrganizationIn(BaseModel):
    name: Name
    country: Country
    prompt: PromptBody = DEFAULT_PROMPT


class OrganizationChange(BaseModel):
    name: Name | None = None
    country: Country | None = None
    status: OrganizationStatus | None = None


class OrganizationOut(BaseModel):
    id: UUID
    name: str
    country: str
    status: OrganizationStatus
    created_at: datetime
    user_count: int
    invoice_count: int


class UserIn(BaseModel):
    email: Annotated[EmailStr, AfterValidator(str.lower)]
    full_name: Name
    password: str = Field(min_length=12, max_length=200)


class UserChange(BaseModel):
    is_active: bool


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    full_name: str
    is_active: bool
    created_at: datetime


type FieldKey = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{0,59}$")]
type FieldLabel = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]


class RequiredField(BaseModel):
    """A key every result has: the value, or null when the invoice does not print it."""

    key: FieldKey
    label: FieldLabel


type RequiredFields = Annotated[list[RequiredField], Field(max_length=60)]


class PromptIn(BaseModel):
    body: PromptBody
    # Header level: one value per invoice. Line level: one value per line item.
    header_fields: RequiredFields = []
    line_fields: RequiredFields = []

    @field_validator("header_fields", "line_fields")
    @classmethod
    def _keys_once(cls, fields: list[RequiredField]) -> list[RequiredField]:
        keys = [field.key for field in fields]
        if len(keys) != len(set(keys)):
            raise ValueError("Each key can be used only once.")
        return fields


class PromptOut(BaseModel):
    id: UUID
    version: int
    body: str
    header_fields: list[RequiredField]
    line_fields: list[RequiredField]
    created_by: str
    created_at: datetime


router = APIRouter(prefix="/admin", tags=["organizations"])


@router.get("/organizations")
async def list_organizations(
    _: Admin, db: Database, paging: Paging, search: str = ""
) -> Page[OrganizationOut]:
    matches = Organization.name.icontains(search, autoescape=True)
    rows = await db.execute(
        _organizations()
        .where(matches)
        .order_by(func.lower(Organization.name))
        .limit(paging.limit)
        .offset(paging.offset)
    )
    total = await db.scalar(select(func.count()).select_from(Organization).where(matches))
    return Page(items=[_organization_out(*row) for row in rows], total=total or 0)


@router.post("/organizations", status_code=201)
async def create_organization(
    body: OrganizationIn, admin: Admin, request: Request, db: Database
) -> OrganizationOut:
    organization = Organization(name=body.name, country=body.country)
    db.add(organization)
    await _flush_or_409(db, "An organization with this name already exists.")
    db.add(
        Prompt(organization_id=organization.id, version=1, body=body.prompt, created_by=admin.id)
    )
    log.record(
        db,
        request,
        "organization.created",
        actor_id=admin.id,
        organization_id=organization.id,
        target_id=organization.id,
        name=organization.name,
    )
    await db.commit()
    return await _get_organization(db, organization.id)


@router.get("/organizations/{organization_id}")
async def get_organization(organization_id: UUID, _: Admin, db: Database) -> OrganizationOut:
    return await _get_organization(db, organization_id)


@router.patch("/organizations/{organization_id}")
async def change_organization(
    organization_id: UUID,
    body: OrganizationChange,
    admin: Admin,
    request: Request,
    db: Database,
    services: Services,
) -> OrganizationOut:
    organization = await _find_organization(db, organization_id)
    changes = {
        field: value
        for field, value in body.model_dump(exclude_none=True).items()
        if value != getattr(organization, field)
    }
    if changes:
        for field, value in changes.items():
            setattr(organization, field, value)
        await _flush_or_409(db, "An organization with this name already exists.")
        log.record(
            db,
            request,
            "organization.changed",
            actor_id=admin.id,
            organization_id=organization.id,
            target_id=organization.id,
            **changes,
        )
        if changes.get("status") == "suspended":
            await sessions.end_all(services.redis, organization.id)
        await db.commit()
    return await _get_organization(db, organization_id)


@router.get("/organizations/{organization_id}/users")
async def list_users(
    organization_id: UUID, _: Admin, db: Database, paging: Paging
) -> Page[UserOut]:
    await _find_organization(db, organization_id)
    in_organization = User.organization_id == organization_id
    users = await db.scalars(
        select(User)
        .where(in_organization)
        .order_by(User.full_name, User.id)
        .limit(paging.limit)
        .offset(paging.offset)
    )
    total = await db.scalar(select(func.count()).select_from(User).where(in_organization))
    return Page(items=[UserOut.model_validate(user) for user in users], total=total or 0)


@router.post("/organizations/{organization_id}/users", status_code=201)
async def create_user(
    organization_id: UUID, body: UserIn, admin: Admin, request: Request, db: Database
) -> UserOut:
    await _find_organization(db, organization_id)
    user = User(
        organization_id=organization_id,
        email=body.email,
        full_name=body.full_name,
        password_hash=await hash_password(body.password),
        role="member",
    )
    db.add(user)
    await _flush_or_409(db, "A user with this email already exists.")
    log.record(
        db,
        request,
        "user.created",
        actor_id=admin.id,
        organization_id=organization_id,
        target_id=user.id,
        email=user.email,
    )
    await db.commit()
    await db.refresh(user)
    return UserOut.model_validate(user)


@router.patch("/users/{user_id}")
async def change_user(
    user_id: UUID,
    body: UserChange,
    admin: Admin,
    request: Request,
    db: Database,
    services: Services,
) -> UserOut:
    user = await db.scalar(select(User).where(User.id == user_id, User.role == "member"))
    if user is None:
        raise HTTPException(404, "This user does not exist.")
    if user.is_active != body.is_active:
        user.is_active = body.is_active
        log.record(
            db,
            request,
            "user.enabled" if body.is_active else "user.disabled",
            actor_id=admin.id,
            organization_id=user.organization_id,
            target_id=user.id,
            email=user.email,
        )
        if not body.is_active:
            await sessions.end_all(services.redis, user.id)
        await db.commit()
    return UserOut.model_validate(user)


IS_ADMIN = User.role == "super_admin"


@router.get("/admins")
async def list_admins(_: Admin, db: Database, paging: Paging) -> Page[UserOut]:
    admins = await db.scalars(
        select(User)
        .where(IS_ADMIN)
        .order_by(User.full_name, User.id)
        .limit(paging.limit)
        .offset(paging.offset)
    )
    total = await db.scalar(select(func.count()).select_from(User).where(IS_ADMIN))
    return Page(items=[UserOut.model_validate(user) for user in admins], total=total or 0)


@router.post("/admins", status_code=201)
async def create_admin(body: UserIn, admin: Admin, request: Request, db: Database) -> UserOut:
    user = User(
        organization_id=None,
        email=body.email,
        full_name=body.full_name,
        password_hash=await hash_password(body.password),
        role="super_admin",
    )
    db.add(user)
    await _flush_or_409(db, "A user with this email already exists.")
    log.record(db, request, "admin.created", actor_id=admin.id, target_id=user.id, email=user.email)
    await db.commit()
    await db.refresh(user)
    return UserOut.model_validate(user)


@router.patch("/admins/{user_id}")
async def change_admin(
    user_id: UUID,
    body: UserChange,
    admin: Admin,
    request: Request,
    db: Database,
    services: Services,
) -> UserOut:
    user = await db.scalar(select(User).where(User.id == user_id, IS_ADMIN))
    if user is None:
        raise HTTPException(404, "This admin does not exist.")
    if user.is_active == body.is_active:
        return UserOut.model_validate(user)
    if not body.is_active:
        if user.id == admin.id:
            raise HTTPException(409, "You cannot disable yourself. Ask another admin.")
        # Locked, so two admins disabling each other at once cannot leave nobody to sign in.
        active = await db.scalars(select(User.id).where(IS_ADMIN, User.is_active).with_for_update())
        if len(active.all()) < 2:
            raise HTTPException(409, "At least one admin must be able to sign in.")
    user.is_active = body.is_active
    log.record(
        db,
        request,
        "admin.enabled" if body.is_active else "admin.disabled",
        actor_id=admin.id,
        target_id=user.id,
        email=user.email,
    )
    if not body.is_active:
        await sessions.end_all(services.redis, user.id)
    await db.commit()
    return UserOut.model_validate(user)


@router.get("/organizations/{organization_id}/prompts")
async def list_prompts(
    organization_id: UUID, _: Admin, db: Database, paging: Paging
) -> Page[PromptOut]:
    await _find_organization(db, organization_id)
    rows = await db.execute(
        select(Prompt, User.full_name)
        .join(User, User.id == Prompt.created_by)
        .where(Prompt.organization_id == organization_id)
        .order_by(Prompt.version.desc())
        .limit(paging.limit)
        .offset(paging.offset)
    )
    total = await db.scalar(
        select(func.count()).select_from(Prompt).where(Prompt.organization_id == organization_id)
    )
    return Page(items=[_prompt_out(*row) for row in rows], total=total or 0)


@router.post("/organizations/{organization_id}/prompts", status_code=201)
async def save_prompt(
    organization_id: UUID, body: PromptIn, admin: Admin, request: Request, db: Database
) -> PromptOut:
    # The lock makes two saves at the same moment get two different version numbers.
    await _find_organization(db, organization_id, lock=True)
    newest = await db.scalar(
        select(func.max(Prompt.version)).where(Prompt.organization_id == organization_id)
    )
    prompt = Prompt(
        organization_id=organization_id,
        version=(newest or 0) + 1,
        body=body.body,
        header_fields=[field.model_dump() for field in body.header_fields],
        line_fields=[field.model_dump() for field in body.line_fields],
        created_by=admin.id,
    )
    db.add(prompt)
    await db.flush()
    log.record(
        db,
        request,
        "prompt.saved",
        actor_id=admin.id,
        organization_id=organization_id,
        target_id=prompt.id,
        version=prompt.version,
    )
    await db.commit()
    await db.refresh(prompt)
    return _prompt_out(prompt, admin.full_name)


def _organizations():
    user_count = (
        select(func.count())
        .select_from(User)
        .where(User.organization_id == Organization.id)
        .correlate(Organization)
        .scalar_subquery()
    )
    invoice_count = (
        select(func.count())
        .select_from(Invoice)
        .where(Invoice.organization_id == Organization.id)
        .correlate(Organization)
        .scalar_subquery()
    )
    return select(Organization, user_count, invoice_count)


def _organization_out(
    organization: Organization, user_count: int, invoice_count: int
) -> OrganizationOut:
    return OrganizationOut(
        id=organization.id,
        name=organization.name,
        country=organization.country,
        status=organization.status,
        created_at=organization.created_at,
        user_count=user_count,
        invoice_count=invoice_count,
    )


def _prompt_out(prompt: Prompt, author: str) -> PromptOut:
    return PromptOut(
        id=prompt.id,
        version=prompt.version,
        body=prompt.body,
        header_fields=prompt.header_fields,
        line_fields=prompt.line_fields,
        created_by=author,
        created_at=prompt.created_at,
    )


async def _get_organization(db: AsyncSession, organization_id: UUID) -> OrganizationOut:
    query = _organizations().where(Organization.id == organization_id)
    row = (await db.execute(query.execution_options(populate_existing=True))).one_or_none()
    if row is None:
        raise HTTPException(404, "This organization does not exist.")
    return _organization_out(*row)


async def _find_organization(
    db: AsyncSession, organization_id: UUID, *, lock: bool = False
) -> Organization:
    organization = await db.get(Organization, organization_id, with_for_update=lock or None)
    if organization is None:
        raise HTTPException(404, "This organization does not exist.")
    return organization


async def _flush_or_409(db: AsyncSession, message: str) -> None:
    try:
        await db.flush()
    except IntegrityError as error:
        if getattr(error.orig, "sqlstate", None) != "23505":  # unique_violation
            raise
        raise HTTPException(409, message) from error
