from hashlib import sha256
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.http import Database, Services
from app.modules.audit import log
from app.modules.auth import sessions
from app.modules.auth.access import Admin, Member, cookie_name, may_enter
from app.modules.auth.passwords import verify_password
from app.modules.auth.sessions import Portal
from app.modules.organizations.models import Organization, User

ATTEMPTS = 5
ATTEMPTS_WINDOW_SECONDS = 15 * 60


class Credentials(BaseModel):
    # Length limits keep someone from making the server hash megabytes.
    email: str = Field(max_length=320)
    password: str = Field(max_length=200)


class AdminProfile(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    full_name: str


class OwnOrganization(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    country: str


class ClientProfile(AdminProfile):
    organization: OwnOrganization


admin_router = APIRouter(prefix="/admin/auth", tags=["admin sign-in"])
client_router = APIRouter(prefix="/client/auth", tags=["client sign-in"])


@admin_router.post("/login")
async def admin_login(
    credentials: Credentials, request: Request, response: Response, db: Database, services: Services
) -> AdminProfile:
    user, _ = await _sign_in(credentials, request, response, db, services.redis, "admin")
    return AdminProfile.model_validate(user)


@client_router.post("/login")
async def client_login(
    credentials: Credentials, request: Request, response: Response, db: Database, services: Services
) -> ClientProfile:
    user, organization = await _sign_in(
        credentials, request, response, db, services.redis, "client"
    )
    return _client_profile(user, organization)


@admin_router.post("/logout", status_code=204)
async def admin_logout(request: Request, response: Response, services: Services) -> None:
    await _sign_out(request, response, services.redis, "admin")


@client_router.post("/logout", status_code=204)
async def client_logout(request: Request, response: Response, services: Services) -> None:
    await _sign_out(request, response, services.redis, "client")


@admin_router.get("/me")
async def admin_me(admin: Admin) -> AdminProfile:
    return AdminProfile.model_validate(admin)


@client_router.get("/me")
async def client_me(member: Member) -> ClientProfile:
    return _client_profile(member.user, member.organization)


def _client_profile(user: User, organization: Organization | None) -> ClientProfile:
    return ClientProfile(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        organization=OwnOrganization.model_validate(organization),
    )


async def _sign_in(
    credentials: Credentials,
    request: Request,
    response: Response,
    db: AsyncSession,
    redis: Redis,
    portal: Portal,
) -> tuple[User, Organization | None]:
    email = credentials.email.strip().lower()
    attempts_key = f"sign-in-attempts:{sha256(email.encode()).hexdigest()}"
    await _count_attempt(redis, attempts_key)

    row = (
        await db.execute(
            select(User, Organization)
            .outerjoin(Organization, Organization.id == User.organization_id)
            .where(User.email == email)
        )
    ).one_or_none()
    user, organization = row if row is not None else (None, None)
    password_ok = await verify_password(credentials.password, user and user.password_hash)

    if user is None or not password_ok or not may_enter(user, organization, portal):
        log.record(
            db,
            request,
            "sign_in.failed",
            actor_id=user and user.id,
            organization_id=organization and organization.id,
            portal=portal,
            # Left out when it is no email: people type their password there by mistake.
            email=email if "@" in email else None,
        )
        await db.commit()
        # One answer for every cause, so it does not reveal which emails exist.
        raise HTTPException(401, "The email or password is not right.")

    await redis.delete(attempts_key)
    log.record(
        db,
        request,
        "sign_in.succeeded",
        actor_id=user.id,
        organization_id=organization and organization.id,
        portal=portal,
    )
    await db.commit()
    response.set_cookie(
        cookie_name(portal),
        await sessions.start(redis, user.id, portal),
        max_age=sessions.LIFETIME_SECONDS,
        path=_cookie_path(portal),
        secure=request.app.state.cookie_secure,
        httponly=True,
        samesite="strict",
    )
    return user, organization


async def _sign_out(request: Request, response: Response, redis: Redis, portal: Portal) -> None:
    if token := request.cookies.get(cookie_name(portal)):
        await sessions.end(redis, token)
    response.delete_cookie(cookie_name(portal), path=_cookie_path(portal))


async def _count_attempt(redis: Redis, key: str) -> None:
    """Counted before the password check, so parallel guesses cannot slip past the limit."""
    async with redis.pipeline(transaction=True) as pipeline:
        pipeline.incr(key)
        pipeline.expire(key, ATTEMPTS_WINDOW_SECONDS, nx=True)
        pipeline.ttl(key)
        attempts, _, seconds_left = await pipeline.execute()
    if attempts > ATTEMPTS:
        raise HTTPException(
            429,
            "Too many sign-in attempts. Try again later.",
            headers={"Retry-After": str(max(seconds_left, 1))},
        )


def _cookie_path(portal: Portal) -> str:
    return f"/api/v1/{portal}"
