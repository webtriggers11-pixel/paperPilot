"""The backup scripts run inside their own image against the throwaway PostgreSQL of
compose.test.yaml. Files, SHA-256s and modes are read inside a container, so the tests behave the
same on macOS and on a Linux runner."""

import subprocess
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from uuid import uuid4

import pytest

BACKUP = Path(__file__).parents[1]
ROOT = BACKUP.parents[1]
BACKEND = ROOT / "apps" / "backend"
COMPOSE_FILE = ROOT / "compose.test.yaml"
NETWORK = "paperpilot-test_default"
# One image per checkout: a reviewer's worktree must not replace the scripts under test here.
IMAGE = f"paperpilot-backup:test-{sha256(str(ROOT).encode()).hexdigest()[:8]}"
SERVER = "postgresql+psycopg://test:test@127.0.0.1:5437"
PASSWORD = "test"
# Waits in a script until a stand-in for a tool has run `touch /tmp/started`, but not for ever.
STARTED = "timeout 60 sh -c 'until [ -e /tmp/started ]; do sleep 0.1; done'; "


@dataclass
class Result:
    code: int
    output: str


def docker(*args: str, stdin: bytes | str | None = None, check: bool = False) -> Result:
    data = stdin.encode() if isinstance(stdin, str) else stdin
    done = subprocess.run(["docker", *args], input=data, capture_output=True, timeout=600)
    output = (done.stdout + done.stderr).decode(errors="replace").strip()
    if check and done.returncode != 0:
        raise AssertionError(f"docker {args[0]} failed: {output}")
    return Result(done.returncode, output)


@pytest.fixture(scope="session")
def image() -> str:
    docker("compose", "-f", str(COMPOSE_FILE), "up", "-d", "--wait", check=True)
    docker("build", "-q", "-t", IMAGE, str(BACKUP), check=True)
    return IMAGE


@pytest.fixture(scope="session")
def migrated(image: str) -> Iterator[str]:
    """A database migrated once with the backend's Alembic; each test gets a copy of it."""
    from alembic import command
    from alembic.config import Config

    with new_database("backup_template") as name:
        config = Config(BACKEND / "alembic.ini")  # it puts the backend on the path itself
        config.attributes["url"] = f"{SERVER}/{name}"
        command.upgrade(config, "head")
        yield name


@contextmanager
def new_database(prefix: str, template: str = "template1") -> Iterator[str]:
    from sqlalchemy import create_engine, text

    name = f"{prefix}_{uuid4().hex}"
    server = create_engine(f"{SERVER}/test", isolation_level="AUTOCOMMIT")
    with server.connect() as connection:
        connection.execute(text(f"CREATE DATABASE {name} TEMPLATE {template}"))
    try:
        yield name
    finally:
        with server.connect() as connection:
            connection.execute(text(f"DROP DATABASE {name} WITH (FORCE)"))
        server.dispose()


@pytest.fixture
def database(migrated: str) -> Iterator[str]:
    """A new database with the real schema."""
    with new_database("backup", migrated) as name:
        yield name


@pytest.fixture
def volume(image: str) -> Iterator[Callable[[], str]]:
    """New named volumes for this test, removed afterwards."""
    made: list[str] = []

    def make() -> str:
        name = f"paperpilot-backup-test-{uuid4().hex[:12]}"
        docker("volume", "create", name, check=True)
        made.append(name)
        return name

    yield make
    for name in made:
        docker("volume", "rm", "-f", name)


@dataclass
class Box:
    """One test's database and volumes, and a way to run commands against them."""

    image: str
    database: str
    backups: str
    invoices: str
    password: str = PASSWORD

    def run(
        self,
        *command: str,
        env: dict[str, str] | None = None,
        user: str | None = None,
        stdin: bytes | str | None = None,
        invoices_mode: str = "ro",
    ) -> Result:
        settings = {
            "PGHOST": "postgres",
            "PGUSER": "test",
            "PGPASSWORD": self.password,
            "PGDATABASE": self.database,
            **(env or {}),
        }
        args = ["run", "--rm", *(["-i"] if stdin is not None else [])]
        args += ["--network", NETWORK]
        for key, value in settings.items():
            args += ["-e", f"{key}={value}"]
        args += ["-v", f"{self.backups}:/backups"]
        args += ["-v", f"{self.invoices}:/data/invoices:{invoices_mode}"]
        if user:
            args += ["--user", user]
        return docker(*args, self.image, *command, stdin=stdin)

    def sh(self, script: str, **kwargs: object) -> Result:
        return self.run("sh", "-c", script, **kwargs)  # type: ignore[arg-type]

    def root(self, script: str) -> Result:
        """Arranging and reading files as root, with the invoice volume writable."""
        return self.run("sh", "-c", script, user="root", invoices_mode="rw")

    def with_stub(self, tool: str, body: str, command: str, **kwargs: object) -> Result:
        """Runs a command with a stand-in for one tool; `$REAL` is the tool itself."""
        return self.sh(
            f"REAL=$(command -v {tool}); export REAL; mkdir /tmp/bin; "
            f"printf '%s\\n' '#!/bin/sh' '{body}' > /tmp/bin/{tool}; "
            f"chmod +x /tmp/bin/{tool}; PATH=/tmp/bin:$PATH {command}",
            **kwargs,
        )

    def backup(self, **env: str) -> Result:
        return self.run("/opt/backup/backup.sh", env=env)

    def put_invoice(self, name: str, content: bytes) -> None:
        result = self.run(
            "sh",
            "-c",
            f"cat > '/data/invoices/{name}' && chown 10001:10001 '/data/invoices/{name}'",
            user="root",
            invoices_mode="rw",
            stdin=content,
        )
        assert result.code == 0, result.output

    def folders(self, pattern: str = "nightly-*") -> list[str]:
        result = self.root(f'cd /backups && for f in {pattern}; do [ -e "$f" ] && echo "$f"; done')
        return sorted(line for line in result.output.splitlines() if line)

    def sha256s(self, folder: str) -> dict[str, str]:
        result = self.root(f"cd {folder} && find . -type f -exec sha256sum {{}} +")
        pairs = (line.split(maxsplit=1) for line in result.output.splitlines() if line)
        return {name.removeprefix("./"): digest for digest, name in pairs}


@pytest.fixture
def box(image: str, database: str, volume: Callable[[], str]) -> Box:
    return Box(image, database, volume(), volume())
