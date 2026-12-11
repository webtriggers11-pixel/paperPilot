"""Creates the first accounts: `python -m app.seed`. Safe to run again.

Everything already there is left as it is, so a changed password is never reset.
"""

import asyncio

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.config import Settings
from app.modules.auth.passwords import hash_password
from app.modules.organizations.models import Organization, Prompt, User
from app.modules.organizations.router import DEFAULT_PROMPT

DEMO_ORGANIZATION = "Northwind Trading"


class SeedSettings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PAPERPILOT_SEED_", env_ignore_empty=True)

    admin_email: str = "admin@paperpilot.test"
    admin_password: SecretStr
    # Leave out to create no demo organization, for example in production.
    client_email: str = "demo@northwind.test"
    client_password: SecretStr | None = None


async def seed(db: AsyncSession, settings: SeedSettings) -> None:
    admin = await _user(db, settings.admin_email)
    if admin is None:
        admin = User(
            email=settings.admin_email.lower(),
            full_name="Super Admin",
            password_hash=await hash_password(settings.admin_password.get_secret_value()),
            role="super_admin",
        )
        db.add(admin)
        await db.flush()

    if settings.client_password is not None and await _user(db, settings.client_email) is None:
        organization = await db.scalar(
            select(Organization).where(Organization.name == DEMO_ORGANIZATION)
        )
        if organization is None:
            organization = Organization(name=DEMO_ORGANIZATION, country="GB")
            db.add(organization)
            await db.flush()
            db.add(
                Prompt(
                    organization_id=organization.id,
                    version=1,
                    body=DEFAULT_PROMPT,
                    created_by=admin.id,
                )
            )
        db.add(
            User(
                organization_id=organization.id,
                email=settings.client_email.lower(),
                full_name="Demo User",
                password_hash=await hash_password(settings.client_password.get_secret_value()),
                role="member",
            )
        )
    await db.commit()


async def _user(db: AsyncSession, email: str) -> User | None:
    return await db.scalar(select(User).where(User.email == email.lower()))


async def main() -> None:
    engine = create_async_engine(Settings().database_url.get_secret_value())
    async with AsyncSession(engine) as db:
        await seed(db, SeedSettings())
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
