"""The daily loop and the backup before a migration (ADR-0024, AC1, AC2, AC7)."""

import json
import time
from datetime import UTC, datetime, timedelta

import pytest
from conftest import STARTED, Box
from test_backup import SECRET

DAY = 86400
# The loop sleeps for hours: a stand-in returns at once and says how long it was asked to wait.
FAST = (
    "mkdir /tmp/bin && printf '#!/bin/sh\\necho slept=$1\\n' > /tmp/bin/sleep"
    " && chmod +x /tmp/bin/sleep && PATH=/tmp/bin:$PATH /opt/backup/schedule.sh"
)


def test_the_next_backup_is_at_the_hour(box: Box) -> None:
    cases = [
        (2, 3600, 3600),
        (2, 2 * 3600, DAY),
        (2, 3 * 3600, 23 * 3600),
        (0, DAY - 1, 1),
        (23, 0, 23 * 3600),
        ("08", 0, 8 * 3600),
    ]
    script = ". /opt/backup/lib.sh; "
    script += "; ".join(f"seconds_until_hour {hour} {5 * DAY + now}" for hour, now, _ in cases)
    result = box.sh(script)
    assert result.output.split() == [str(seconds) for *_, seconds in cases]


@pytest.mark.parametrize("hour", ["24", "-1", "x"])
def test_a_wrong_hour_stops_the_service_at_start(box: Box, hour: str) -> None:
    result = box.run("/opt/backup/schedule.sh", env={"PAPERPILOT_BACKUP_HOUR": hour})
    assert (result.code, result.output) == (1, "backup: failed step=config")


def test_a_failed_run_is_tried_again_and_keeps_what_is_there(box: Box) -> None:
    box.sh("mkdir /backups/nightly-20260101T020000Z")
    result = box.sh(FAST, env={"BACKUP_MAX_RUNS": "2", "PGPASSWORD": SECRET})
    lines = result.output.splitlines()
    assert lines[0] == lines[2] == "backup: failed step=dump"
    assert lines[1].startswith("slept=") and len(lines) == 3
    assert box.folders() == ["nightly-20260101T020000Z"]


def test_a_missing_or_old_backup_is_made_at_start_a_fresh_one_waits(box: Box) -> None:
    first = box.sh(FAST, env={"BACKUP_MAX_RUNS": "1"})
    assert first.output.startswith("backup: done"), first.output
    assert len(box.folders()) == 1
    # Now there is a fresh one: it waits for the hour first, here two to three hours away.
    hour = (datetime.now(UTC) + timedelta(hours=3)).hour
    env = {"BACKUP_MAX_RUNS": "1", "PAPERPILOT_BACKUP_HOUR": str(hour)}
    waited = box.sh(FAST, env=env).output.splitlines()[0]
    assert 3600 < int(waited.removeprefix("slept=")) <= 3 * 3600, waited


def premigrate(box: Box, **env: str):
    return box.run("/opt/backup/premigrate.sh", env=env)


def test_a_database_without_tables_needs_no_backup(box: Box) -> None:
    result = premigrate(box, PGDATABASE="template1")
    assert (result.code, result.output) == (0, "backup: skipped: no tables (first deploy)")
    assert box.folders("premigrate-*") == []


def test_a_migration_gets_a_dump_of_its_own(box: Box) -> None:
    assert premigrate(box).code == 0
    [folder] = box.folders("premigrate-*")
    assert set(box.sha256s(f"/backups/{folder}")) == {"database.dump", "manifest.json"}
    manifest = json.loads(box.root(f"cat /backups/{folder}/manifest.json").output)
    assert manifest["files"] == []
    modes = box.root(f"cd /backups && stat -c %a {folder} {folder}/database.dump").output
    assert modes.split() == ["700", "600"]
    assert box.root("ls /backups/last-success").code != 0  # it is no nightly backup


def test_it_removes_those_older_than_30_days(box: Box) -> None:
    old, recent = (
        f"premigrate-{datetime.now(UTC) - timedelta(days=days):%Y%m%dT%H%M%SZ}" for days in (31, 29)
    )
    box.sh(f"mkdir /backups/{old} /backups/{recent}")
    assert premigrate(box).code == 0
    left = box.folders("premigrate-*")
    assert len(left) == 2 and left[0] == recent


def test_without_its_backup_the_migration_does_not_start(box: Box) -> None:
    result = premigrate(box, PGPASSWORD=SECRET)
    assert (result.code, result.output) == (1, "backup: failed step=check")
    assert box.folders("premigrate-*") == []


def test_it_waits_for_a_running_backup_instead_of_leaving(box: Box) -> None:
    result = box.sh(
        # The running backup's own folder must be left alone while it holds the lock (ADR-0029).
        "flock /backups/.lock sh -c 'mkdir /backups/.tmp-nightly-aB3dEf; touch /tmp/started; "
        "sleep 3; ls -d /backups/.tmp-nightly-aB3dEf > /tmp/released' & "
        f"{STARTED}/opt/backup/premigrate.sh && cat /tmp/released"
    )
    assert result.code == 0 and "done name=premigrate-" in result.output
    assert result.output.splitlines()[-1] == "/backups/.tmp-nightly-aB3dEf"
    assert len(box.folders("premigrate-*")) == 1


def test_a_failed_dump_stops_the_migration(box: Box) -> None:
    for tool, step in (("pg_dump", "dump"), ("sha256sum", "manifest")):
        result = box.with_stub(tool, "exit 1", "/opt/backup/premigrate.sh")
        assert (result.code, result.output) == (1, f"backup: failed step={step}")
        assert box.folders("premigrate-*") == [] and box.folders(".tmp-*") == []


def test_stopping_the_service_stops_its_backup_cleanly(box: Box) -> None:
    result = box.with_stub(
        "pg_dump",
        "touch /tmp/started; exec sleep 30",
        f"/opt/backup/schedule.sh & pid=$!; {STARTED}kill -TERM $pid; wait $pid; echo exit=$?",
    )
    assert result.output.splitlines() == ["backup: failed step=stopped", "exit=0"]
    assert box.folders(".tmp-*") == []


@pytest.mark.parametrize("script", ["premigrate.sh", "schedule.sh"])
def test_a_stop_does_not_wait_for_a_leftover_tool(box: Box, script: str) -> None:
    # As the container's main process, as in Compose: what a stopped step started becomes its child.
    began = time.monotonic()
    result = box.with_stub(
        "sha256sum",
        "touch /tmp/started; exec sleep 90",
        f"sh -c true; ({STARTED}kill -TERM 1) & PATH=/tmp/bin:$PATH; exec /opt/backup/{script}",
    )
    assert result.output == "backup: failed step=stopped"
    assert time.monotonic() - began < 60
    assert box.folders(".tmp-*") == []
