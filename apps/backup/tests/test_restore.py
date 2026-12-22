"""Restoring a backup: the drill (AC6), every refusal (AC5) and the host's wrapper."""

import json
import os
import subprocess
from collections.abc import Callable, Iterator
from dataclasses import replace
from pathlib import Path

import pytest
from conftest import ROOT, SERVER, Box, Result, new_database
from sqlalchemy import Engine, Text, cast, create_engine, literal_column, select, text
from sqlalchemy import table as table_name
from test_backup import PDF_A, PDF_B, digest

SEED = """
INSERT INTO organizations (id, name, country) VALUES
  ('00000000-0000-7000-8000-000000000001', 'Kaveri Süppliers', 'IN'),
  ('00000000-0000-7000-8000-000000000002', 'Northwind', 'GB');
INSERT INTO users (id, organization_id, email, full_name, password_hash, role) VALUES
  ('00000000-0000-7000-8000-000000000011', NULL, 'a@x.test', 'Admin', 'h', 'super_admin'),
  ('00000000-0000-7000-8000-000000000012', '00000000-0000-7000-8000-000000000001',
   'm@x.test', 'Member', 'h', 'member');
INSERT INTO prompts (organization_id, version, body, created_by) VALUES
  ('00000000-0000-7000-8000-000000000001', 1, 'Read it.', '00000000-0000-7000-8000-000000000011');
INSERT INTO invoices (id, organization_id, uploaded_by, file_name, file_size, status, result,
                      cost_usd, search_text) VALUES
  ('00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-000000000001',
   '00000000-0000-7000-8000-000000000012', 'a.pdf', 10, 'done', '{"fields": ["₹ 1,200"]}',
   0.00123456, 'a.pdf'),
  ('00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-000000000001',
   '00000000-0000-7000-8000-000000000012', 'b.pdf', 10, 'queued', NULL, NULL, 'b.pdf');
INSERT INTO audit_events (action, actor_id, request_id, details) VALUES
  ('invoice.done', NULL, 'request-1', '{"n": 1}');
INSERT INTO invoice_edits (invoice_id, organization_id, actor_kind, actor_id, version, path,
                           before, after) VALUES
  ('00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-000000000001', 'user',
   '00000000-0000-7000-8000-000000000012', 2, 'fields.total', '"1"', '"₹ 1,200"');
INSERT INTO mailboxes (id, organization_id, email, token_ciphertext, since, connected_by) VALUES
  ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000000001', 'in@x.test',
   '\\x00ff10', now(), '00000000-0000-7000-8000-000000000011');
INSERT INTO mail_seen_messages (mailbox_id, gmail_message_id) VALUES
  ('00000000-0000-7000-8000-0000000000b1', 'message-1');
"""
FILES = {
    "00000000-0000-7000-8000-0000000000a1.pdf": PDF_A,
    "00000000-0000-7000-8000-0000000000a1.ocr.pdf": PDF_B,
    "00000000-0000-7000-8000-0000000000a2.pdf": PDF_B,
}


def connect(database: str) -> Engine:
    return create_engine(f"{SERVER}/{database}")


def rows(database: str) -> dict[str, list[str]]:
    """Every row of every table, as text."""
    engine = connect(database)
    with engine.connect() as db:
        tables = db.scalars(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
            )
        ).all()
        found = {
            table: sorted(
                db.scalars(
                    select(cast(literal_column(table), Text)).select_from(table_name(table))
                ).all()
            )
            for table in tables
        }
    engine.dispose()
    return found


@pytest.fixture
def saved(box: Box) -> tuple[Box, str]:
    """A seeded stack and the name of its backup."""
    engine = connect(box.database)
    with engine.begin() as db:
        db.exec_driver_sql(SEED)
    engine.dispose()
    for name, content in FILES.items():
        box.put_invoice(name, content)
    result = box.backup()
    assert result.code == 0, result.output
    [name] = box.folders()
    return box, name


@pytest.fixture
def empty(saved: tuple[Box, str], volume: Callable[[], str]) -> Iterator[Box]:
    """A new stack beside the same backups: a database without tables, an empty folder."""
    with new_database("restore") as name:
        yield replace(saved[0], database=name, invoices=volume())


def restore(box: Box, *args: str, stdin: str | None = None) -> Result:
    return box.run("/opt/backup/restore.sh", *args, user="root", invoices_mode="rw", stdin=stdin)


def untouched(box: Box) -> bool:
    return rows(box.database) == {} and box.root("ls -A /data/invoices").output == ""


def test_the_drill_every_row_and_file_comes_back(saved: tuple[Box, str], empty: Box) -> None:
    source, name = saved
    result = restore(empty, "--yes", name)
    assert result.code == 0
    assert result.output.splitlines() == [
        f"backup: restore: started name={name}",
        f"backup: restore: done name={name}",
    ]

    before = rows(source.database)
    assert len(before["invoices"]) == 2
    assert all(before.values()), "seed every table, or its loss would go unseen"
    assert rows(empty.database) == before
    assert empty.sha256s("/data/invoices") == {f: digest(data) for f, data in FILES.items()}
    owners = empty.root("stat -c '%u:%g %a' /data/invoices/*").output.splitlines()
    assert set(owners) == {"10001:10001 644"}
    # A restored stack is not empty any more: a second restore changes nothing.
    again = restore(empty, "--yes", name)
    assert again.code == 2 and "the database is not empty" in again.output


@pytest.mark.parametrize(
    ("tool", "body", "step"),
    [
        ("cp", "exit 1", "files"),
        ("cp", 'echo damaged > "$2"', "files"),
        ("pg_restore", "exit 1", "database"),
    ],
)
def test_a_restore_that_fails_midway_says_the_stack_is_incomplete(
    saved: tuple[Box, str], empty: Box, tool: str, body: str, step: str
) -> None:
    command = f"/opt/backup/restore.sh --yes {saved[1]}"
    result = empty.with_stub(tool, body, command, user="root", invoices_mode="rw")
    assert result.code == 1
    assert f"restore: INCOMPLETE, failed step={step}. Do not start the stack" in result.output
    assert "restore: done" not in result.output


def test_the_operator_types_the_name(saved: tuple[Box, str], empty: Box) -> None:
    _, name = saved
    for answer in ("nightly-20200101T000000Z\n", "yes\n", ""):
        assert restore(empty, name, stdin=answer).code == 2
    assert untouched(empty)
    assert restore(empty, name, stdin=f"{name}\n").code == 0


def test_a_wrong_name_is_refused(saved: tuple[Box, str], empty: Box) -> None:
    _, name = saved
    empty.root(f"cp -r /backups/{name} /backups/premigrate-20260101T000000Z")
    wrong = ["../" + name, f"{name}/files", "..", "nightly-20200101T000000Z"]
    for given in [*wrong, "premigrate-20260101T000000Z", "nightly-foo"]:
        assert restore(empty, "--yes", given).code == 2, given
    assert restore(empty, "--yes").code == 2
    assert untouched(empty)


def test_a_folder_with_files_is_refused(saved: tuple[Box, str], empty: Box) -> None:
    for name in (".hidden", "someone.pdf"):
        empty.put_invoice(name, PDF_A)
        result = restore(empty, "--yes", saved[1])
        assert result.code == 2 and "the invoice folder is not empty" in result.output
        assert rows(empty.database) == {}
        assert empty.root("ls -A /data/invoices").output == name
        empty.root(f"rm /data/invoices/{name}")


@pytest.mark.parametrize(
    "damage",
    [
        "printf X >> files/00000000-0000-7000-8000-0000000000a1.pdf",
        "printf X >> database.dump",
        "mv files/00000000-0000-7000-8000-0000000000a2.pdf /tmp/",
        "mv manifest.json /tmp/",
        "touch files/extra.pdf",
    ],
)
def test_a_damaged_backup_is_refused(saved: tuple[Box, str], empty: Box, damage: str) -> None:
    _, name = saved
    assert empty.root(f"cd /backups/{name} && {damage}").code == 0
    assert restore(empty, "--yes", name).code == 2
    assert untouched(empty)


@pytest.mark.parametrize(
    ("name", "arrange"),
    [
        ("files/s.pdf", "ln -s /etc/alpine-release files/s.pdf"),
        ("../../etc/alpine-release", "true"),
    ],
)
def test_an_altered_backup_is_refused_though_its_manifest_agrees(
    saved: tuple[Box, str], empty: Box, name: str, arrange: str
) -> None:
    folder = f"/backups/{saved[1]}"
    # The same file in every container, so only the name or the link can be the reason.
    digest = empty.root(f"cd {folder} && {arrange} && sha256sum {name}").output.split()[0]
    manifest = empty.root(f"cat {folder}/manifest.json").output
    entry = json.dumps({"name": name, "sha256": digest})
    altered = manifest.replace('"files": [\n', f'"files": [\n{entry},\n')
    assert altered != manifest
    empty.run("sh", "-c", f"cat > {folder}/manifest.json", user="root", stdin=altered)
    assert restore(empty, "--yes", saved[1]).code == 2
    assert untouched(empty)


@pytest.mark.parametrize("args", [[], ["../x"], ["premigrate-20260101T000000Z"], ["--yes"]])
def test_the_wrapper_refuses_a_bad_name_without_docker(tmp_path: Path, args: list[str]) -> None:
    code, called = wrapper(tmp_path, args)
    assert (code, called) == (2, None)


def test_the_wrapper_passes_the_name_and_the_exit_code(tmp_path: Path) -> None:
    name = "nightly-20260101T020000Z"
    run = ["compose", "run", "--rm"]
    assert wrapper(tmp_path, [name]) == (2, [*run, "restore", name])
    assert wrapper(tmp_path, ["--yes", name]) == (2, [*run, "-T", "restore", "--yes", name])


def wrapper(folder: Path, args: list[str]) -> tuple[int, list[str] | None]:
    """scripts/restore.sh with a stand-in for docker that notes its arguments and exits 2."""
    called = folder / "called"
    called.unlink(missing_ok=True)
    fake = folder / "docker"
    fake.write_text(f'#!/bin/sh\nprintf "%s\\n" "$@" > "{called}"\nexit 2\n')
    fake.chmod(0o755)
    done = subprocess.run(
        ["bash", str(ROOT / "scripts" / "restore.sh"), *args],
        env={**os.environ, "PATH": f"{folder}:{os.environ['PATH']}"},
        capture_output=True,
        timeout=30,
    )
    return done.returncode, called.read_text().splitlines() if called.exists() else None


def compose(**settings: str) -> dict:
    """compose.yaml as Docker reads it, with made-up passwords and no .env."""
    secrets = ("POSTGRES_PASSWORD", "REDIS_PASSWORD", "RABBITMQ_PASSWORD", "SEED_ADMIN_PASSWORD")
    done = subprocess.run(
        [
            *("docker", "compose", "--env-file", os.devnull, "--profile", "*"),
            *("-f", str(ROOT / "compose.yaml"), "config", "--format", "json"),
        ],
        env={**os.environ, **dict.fromkeys(secrets, "x"), **settings},
        capture_output=True,
        timeout=60,
        check=True,
    )
    return json.loads(done.stdout)["services"]


def test_compose_limits_logs_and_wires_the_backups() -> None:
    services = compose()
    assert len(services) > 10
    for name, service in services.items():
        assert service.get("logging") == {
            "driver": "local",
            "options": {"max-size": "10m", "max-file": "5"},
        }, name

    def mounts(name: str) -> dict[tuple[str, str], bool]:
        volumes = services[name]["volumes"]
        return {(v["source"], v["target"]): v.get("read_only", False) for v in volumes}

    backups, invoices = ("backups", "/backups"), ("invoices", "/data/invoices")
    server = services["postgres"]["environment"]
    for name in ("backup", "premigrate-backup", "restore"):
        environment = services[name]["environment"]
        assert environment["PGHOST"] == "postgres"
        assert environment["PGUSER"] == server["POSTGRES_USER"]
        assert environment["PGPASSWORD"] == server["POSTGRES_PASSWORD"]
        assert environment["PGDATABASE"] == server["POSTGRES_DB"]
    assert services["backend"]["volumes"][0]["source"] == "invoices"
    assert "user" not in services["backup"] and "user" not in services["premigrate-backup"]
    assert services["restore"]["user"] == "root"
    assert services["restore"]["entrypoint"] == ["/opt/backup/restore.sh"]

    waits = services["migrate"]["depends_on"]["premigrate-backup"]
    assert waits["condition"] == "service_completed_successfully"
    assert services["premigrate-backup"]["command"] == ["/opt/backup/premigrate.sh"]
    assert services["backup"]["command"] == ["/opt/backup/schedule.sh"]
    settings = services["backup"]["environment"]
    assert settings["PAPERPILOT_BACKUP_HOUR"] == "2"
    assert settings["PAPERPILOT_BACKUP_KEEP"] == "14"
    chosen = compose(BACKUP_HOUR="5", BACKUP_KEEP="3")["backup"]["environment"]
    assert chosen["PAPERPILOT_BACKUP_HOUR"] == "5" and chosen["PAPERPILOT_BACKUP_KEEP"] == "3"
    assert mounts("backup") == {backups: False, invoices: True}
    assert mounts("premigrate-backup") == {backups: False}
    assert mounts("restore") == {backups: True, invoices: False}
    assert services["restore"]["profiles"] == ["restore"]
    assert services["backup"]["healthcheck"]["test"] == ["CMD", "/opt/backup/healthcheck.sh"]
    # A missing backup never stops the app.
    assert not [n for n, s in services.items() if "backup" in s.get("depends_on", {})]
