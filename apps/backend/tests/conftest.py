import subprocess
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from argon2 import PasswordHasher
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.main import create_app
from app.models import Base, Organization, Prompt, User

BACKEND = Path(__file__).parents[1]
COMPOSE_FILE = BACKEND.parents[1] / "compose.test.yaml"
DATABASE = "postgresql+psycopg://test:test@127.0.0.1:5437"
REDIS = "redis://127.0.0.1:6382/0"

PASSWORD = "correct horse battery"  # noqa: S105
# Hashed once, with the cheapest settings: the tests create many users.
PASSWORD_HASH = PasswordHasher(time_cost=1, memory_cost=8, parallelism=1).hash(PASSWORD)


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    """A new, migrated database for this run, so parallel runs do not meet."""
    subprocess.run(  # noqa: S603
        ["docker", "compose", "-f", COMPOSE_FILE, "up", "-d", "--wait"],  # noqa: S607
        check=True,
        capture_output=True,
    )
    name = f"test_{uuid4().hex}"
    server = create_engine(f"{DATABASE}/test", isolation_level="AUTOCOMMIT")
    with server.connect() as connection:
        connection.execute(text(f"CREATE DATABASE {name}"))
    url = f"{DATABASE}/{name}"
    config = Config(BACKEND / "alembic.ini")
    config.attributes["url"] = url
    command.upgrade(config, "head")
    yield url
    with server.connect() as connection:
        connection.execute(text(f"DROP DATABASE {name} WITH (FORCE)"))
    server.dispose()


@pytest.fixture
def db(database_url: str) -> Iterator[Session]:
    """Direct database access for arranging and checking. Every table is emptied afterwards."""
    engine = create_engine(database_url)
    with Session(engine) as session:
        yield session
    with engine.begin() as connection:
        tables = ", ".join(table.name for table in Base.metadata.sorted_tables)
        connection.execute(text(f"TRUNCATE {tables}"))
    engine.dispose()


def settings(
    database_url: str, redis_url: str, storage_dir: Path = Path("/nonexistent")
) -> Settings:
    return Settings(
        database_url=database_url,
        redis_url=redis_url,
        # Port 1 is never listened on: a forgotten real connection fails instead of passing.
        rabbitmq_url="amqp://test:test@127.0.0.1:1/",
        allowed_origins=["http://testserver"],
        cookie_secure=False,
        storage_dir=storage_dir,
        # One model, unless a test of the first and careful reads asks for two.
        gemini_first_model="",
    )


@pytest.fixture
def app(database_url: str, db: Session, tmp_path: Path) -> FastAPI:
    return create_app(settings(database_url, REDIS, tmp_path))


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client


def new_browser(client: TestClient) -> TestClient:
    """Another visitor of the same running app, with its own cookies."""
    browser = TestClient(client.app, raise_server_exceptions=False)
    browser.portal = client.portal  # the same event loop, which owns the connections
    return browser


@dataclass(frozen=True)
class Account:
    user_id: UUID
    email: str
    organization_id: UUID | None


type MakeMember = Callable[..., Account]


def _save_user(db: Session, role: str, organization_id: UUID | None) -> Account:
    # A new email each time: sign-in attempts are counted per email in the shared Redis.
    user = User(
        email=f"{uuid4().hex}@example.com",
        full_name="Alex Example",
        password_hash=PASSWORD_HASH,
        role=role,
        organization_id=organization_id,
    )
    db.add(user)
    db.commit()
    return Account(user.id, user.email, organization_id)


@pytest.fixture
def admin(db: Session) -> Account:
    return _save_user(db, "super_admin", None)


@pytest.fixture
def make_member(db: Session, admin: Account) -> MakeMember:
    """Creates a client user, in a new organization unless one is given."""

    def make(organization_id: UUID | None = None) -> Account:
        if organization_id is None:
            organization = Organization(name=f"Organization {uuid4().hex}", country="GB")
            db.add(organization)
            db.flush()
            organization_id = organization.id
            db.add(
                Prompt(
                    organization_id=organization_id,
                    version=1,
                    body="Read it.",
                    created_by=admin.user_id,
                )
            )
        return _save_user(db, "member", organization_id)

    return make


def sign_in(client: TestClient, portal: str, account: Account) -> None:
    response = client.post(
        f"/api/v1/{portal}/auth/login", json={"email": account.email, "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
