"""Removing old backups, the one exception to ADR-0019 (ADR-0024, AC3)."""

import pytest
from conftest import STARTED, Box

LIB = ". /opt/backup/lib.sh; "


def night(day: int) -> str:
    return f"nightly-202601{day:02}T020000Z"


def make(box: Box, *names: str) -> None:
    result = box.sh("cd /backups && mkdir " + " ".join(names))
    assert result.code == 0, result.output


def test_keeps_the_newest_nightly_backups_and_touches_nothing_else(box: Box) -> None:
    make(box, *(night(day) for day in range(1, 17)))
    others = ["premigrate-20250101T000000Z", ".tmp-nightly-abc", "nightly-foo"]
    others.append("nightly-20260101T020000Z.bak")
    make(box, *others, "elsewhere")
    box.sh(
        "cd /backups && touch last-success .lock nightly-20250101T000000Z elsewhere/kept"
        " && ln -s /backups/elsewhere nightly-20250102T000000Z"
    )

    result = box.sh(LIB + "prune_nightly 14")

    assert result.code == 0, result.output
    assert result.output.splitlines() == [
        f"backup: pruned name={night(1)}",
        f"backup: pruned name={night(2)}",
    ]
    left = set(box.sh("ls -A /backups").output.split())
    assert left == {
        *(night(day) for day in range(3, 17)),
        *others,
        "elsewhere",
        "last-success",
        ".lock",
        "nightly-20250101T000000Z",
        "nightly-20250102T000000Z",
    }
    assert box.sh("ls /backups/elsewhere").output == "kept"


def test_a_backup_run_prunes_after_it_succeeds_and_never_when_it_fails(box: Box) -> None:
    make(box, night(1), night(2))
    assert box.backup(PAPERPILOT_BACKUP_KEEP="1", PGPASSWORD="wrong").code != 0
    assert box.folders() == [night(1), night(2)]

    result = box.backup(PAPERPILOT_BACKUP_KEEP="1")

    assert result.code == 0, result.output
    [kept] = box.folders()
    assert kept not in (night(1), night(2))


@pytest.mark.parametrize("keep", ["0", "-1", "x", "08", "''", "9" * 19, str(2**64 - 1)])
def test_a_wrong_number_to_keep_removes_nothing(box: Box, keep: str) -> None:
    make(box, night(1), night(2))
    assert box.sh(LIB + f"prune_nightly {keep}").code != 0
    assert box.folders() == [night(1), night(2)]


def test_an_unsafe_backup_folder_is_refused(box: Box) -> None:
    make(box, night(1), night(2))
    box.sh("ln -s /backups /tmp/link")
    cases = {
        "empty": "BACKUP_DIR=",
        "root": "BACKUP_DIR=/",
        "the invoices": "INVOICE_DIR=/backups",
        "the invoices through a link": "ln -s /backups /tmp/link; INVOICE_DIR=/tmp/link",
    }
    for case, setting in cases.items():
        result = box.sh(f"{setting}; {LIB} prune_nightly 1")
        assert result.code != 0 and "pruned" not in result.output, case
        assert box.sh(f"{setting}; {LIB} prune_premigrate 1").code != 0, case
    assert box.folders() == [night(1), night(2)]
    refused = box.backup(INVOICE_DIR="/backups")
    assert (refused.code, refused.output) == (1, "backup: failed step=config")


def test_premigrate_backups_go_after_30_days_but_never_the_newest(box: Box) -> None:
    ages = "for days in 90 31 29; do "
    ages += "mkdir /backups/premigrate-$(date -u -d @$(($(date -u +%s) - days * 86400)) "
    ages += "+%Y%m%dT%H%M%SZ); done"
    assert box.sh(ages).code == 0
    make(box, night(1))
    before = box.folders("premigrate-*")

    assert box.sh(LIB + "prune_premigrate 30").code == 0
    assert box.folders("premigrate-*") == before[2:]
    assert box.folders() == [night(1)]


def test_the_newest_premigrate_backup_stays_however_old(box: Box) -> None:
    make(box, "premigrate-20250101T000000Z", "premigrate-20250201T000000Z")
    assert box.sh(LIB + "prune_premigrate 30").code == 0
    assert box.folders("premigrate-*") == ["premigrate-20250201T000000Z"]


def test_a_backup_from_the_future_stops_pruning_and_the_new_one_stays(box: Box) -> None:
    make(box, night(1), "nightly-20990101T000000Z")
    result = box.backup(PAPERPILOT_BACKUP_KEEP="1")
    assert result.code == 1
    assert result.output.splitlines()[-1] == "backup: failed step=prune"
    assert "pruned" not in result.output
    assert len(box.folders()) == 3


@pytest.mark.parametrize("script", ["backup.sh", "premigrate.sh"])
def test_a_run_removes_what_a_killed_one_left(box: Box, script: str) -> None:
    make(box, ".tmp-nightly-aB3dEf", ".tmp-premigrate-aB3dEf", ".tmp-other-aB3dEf", "elsewhere")
    box.sh(
        "cd /backups && touch .tmp-nightly-aB3dEf/database.dump elsewhere/kept .tmp-nightly-afile1"
        " && ln -s /backups/elsewhere .tmp-nightly-alink1"
    )
    # Not while another backup runs: the folder may be its own.
    busy = "flock /backups/.lock sh -c 'touch /tmp/started; sleep 3' & "
    assert "another backup" in box.sh(f"{busy}{STARTED}/opt/backup/backup.sh").output
    assert ".tmp-nightly-aB3dEf" in box.folders(".tmp-*")

    result = box.run(f"/opt/backup/{script}")

    assert result.code == 0, result.output
    assert result.output.splitlines()[:2] == [
        "backup: removed unfinished name=.tmp-nightly-aB3dEf",
        "backup: removed unfinished name=.tmp-premigrate-aB3dEf",
    ]
    left = [".tmp-nightly-afile1", ".tmp-nightly-alink1", ".tmp-other-aB3dEf"]
    assert box.folders(".tmp-*") == left
    assert box.sh("ls /backups/elsewhere").output == "kept"


def test_an_unfinished_folder_that_stays_is_reported(box: Box) -> None:
    make(box, ".tmp-nightly-aB3dEf")
    # Fails for that folder only: the run still removes its own with the same tool.
    body = 'case "$*" in *aB3dEf*) exit 1 ;; esac; exec "$REAL" "$@"'
    result = box.with_stub("rm", body, "/opt/backup/backup.sh")
    assert result.code == 0, result.output
    assert "backup: could not remove unfinished name=.tmp-nightly-aB3dEf" in result.output
    assert len(box.folders()) == 1
