import asyncio

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import Session

from app.models import Organization, Prompt, User
from app.seed import SeedSettings, seed


def run_seed(database_url: str, **values: str) -> None:
    async def run() -> None:
        engine = create_async_engine(database_url)
        async with AsyncSession(engine) as db:
            await seed(db, SeedSettings(**values))
        await engine.dispose()

    asyncio.run(run())


def counts(db: Session) -> list[int]:
    db.rollback()
    return [db.scalar(select(func.count()).select_from(t)) for t in (User, Organization, Prompt)]


def test_seed_creates_working_accounts_once(
    client: TestClient, db: Session, database_url: str
) -> None:
    run_seed(database_url, admin_password="first admin pass", client_password="first client pass")
    assert counts(db) == [2, 1, 1]

    run_seed(database_url, admin_password="other", client_password="other")
    assert counts(db) == [2, 1, 1]

    for portal, email, password in (
        ("admin", "admin@paperpilot.test", "first admin pass"),
        ("client", "demo@northwind.test", "first client pass"),
    ):
        response = client.post(
            f"/api/v1/{portal}/auth/login", json={"email": email, "password": password}
        )
        assert response.status_code == 200


def test_without_a_client_password_there_is_no_demo_data(db: Session, database_url: str) -> None:
    run_seed(database_url, admin_password="first admin pass")

    assert counts(db) == [1, 0, 0]
