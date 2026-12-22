"""One nightly backup (ADR-0024): content, permissions, failures, the lock, the healthcheck."""

import hashlib
import json
import re
import time

from conftest import STARTED, Box

PDF_A = b"%PDF-1.7\n" + bytes(range(256)) * 40 + b"\n%%EOF\n"
PDF_B = b"%PDF-1.4\nanother invoice\n%%EOF\n"
A = "0b8f3c1e-1111-4a5b-9c1d-000000000001.pdf"
B = "0b8f3c1e-2222-4a5b-9c1d-000000000002.pdf"
NIGHTLY = re.compile(r"^nightly-\d{8}T\d{6}Z$")
SECRET = "not-the-password-9f2c"


def digest(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def test_one_run_makes_one_complete_backup(box: Box) -> None:
    box.put_invoice(A, PDF_A)
    box.put_invoice(B, PDF_B)
    box.put_invoice("0b8f3c1e-3333-4a5b-9c1d-000000000003.part", b"half an upload")

    result = box.backup()

    assert result.code == 0, result.output
    [folder] = box.folders()
    assert NIGHTLY.match(folder)
    assert re.fullmatch(rf"backup: done name={folder} files=2", result.output)
    sums = box.sha256s(f"/backups/{folder}")
    assert set(sums) == {"database.dump", "manifest.json", f"files/{A}", f"files/{B}"}
    assert sums[f"files/{A}"] == digest(PDF_A)
    assert sums[f"files/{B}"] == digest(PDF_B)
    listing = box.root(f"pg_restore --list /backups/{folder}/database.dump")
    assert listing.code == 0 and "TABLE public invoices" in listing.output
    manifest = json.loads(box.root(f"cat /backups/{folder}/manifest.json").output)
    assert manifest["dump"] == {"name": "database.dump", "sha256": sums["database.dump"]}
    assert {entry["name"]: entry["sha256"] for entry in manifest["files"]} == {
        f"files/{A}": digest(PDF_A),
        f"files/{B}": digest(PDF_B),
    }
    assert box.folders(".tmp-*") == []


def test_an_empty_invoice_folder_still_makes_a_valid_manifest(box: Box) -> None:
    result = box.backup()
    assert result.code == 0, result.output
    [folder] = box.folders()
    manifest = json.loads(box.root(f"cat /backups/{folder}/manifest.json").output)
    assert manifest["files"] == []


def test_only_the_backup_user_can_read_a_backup(box: Box) -> None:
    box.put_invoice(A, PDF_A)
    assert box.backup().code == 0
    [folder] = box.folders()
    modes = box.root(
        f"cd /backups && stat -c '%a %u %n' {folder} {folder}/files {folder}/* {folder}/files/* "
        "last-success"
    ).output.splitlines()
    for line in modes:
        mode, owner, name = line.split(maxsplit=2)
        is_folder = name in (folder, f"{folder}/files")
        assert (mode, owner) == ("700" if is_folder else "600", "70"), line
    assert box.root("stat -c '%a' /backups").output == "700"


def test_a_failing_dump_leaves_no_backup_and_says_only_the_step(box: Box) -> None:
    assert box.backup().code == 0
    [earlier] = box.folders()
    before = box.sha256s(f"/backups/{earlier}")
    time.sleep(1.1)  # a new backup would get a new name

    result = box.backup(PGPASSWORD=SECRET)

    assert result.code != 0
    assert result.output == "backup: failed step=dump"
    assert SECRET not in result.output and "postgres" not in result.output
    assert box.folders() == [earlier]
    assert box.sha256s(f"/backups/{earlier}") == before
    assert box.folders(".tmp-*") == []


def test_a_file_that_cannot_be_copied_fails_the_files_step(box: Box) -> None:
    box.put_invoice(A, PDF_A)
    box.root(f"chown root:root /data/invoices/{A} && chmod 000 /data/invoices/{A}")

    result = box.backup()

    assert result.code != 0
    assert result.output == "backup: failed step=files"
    assert box.folders() == []
    assert box.folders(".tmp-*") == []


def test_a_strange_file_name_fails_loudly_instead_of_being_skipped(box: Box) -> None:
    box.put_invoice("bad;name.pdf", PDF_A)
    result = box.backup()
    assert result.output == "backup: failed step=files"
    assert box.folders() == []


def test_a_second_backup_leaves_while_one_is_running(box: Box) -> None:
    # The first run itself holds the lock, all through its dump.
    result = box.with_stub(
        "pg_dump",
        '[ ! -e /tmp/started ] || exec "$REAL" "$@"; touch /tmp/started; '
        'until [ -e /tmp/second ]; do sleep 0.1; done; exec "$REAL" "$@"',
        "/opt/backup/backup.sh & "
        f"{STARTED}/opt/backup/backup.sh; echo exit=$?; touch /tmp/second; wait",
    )
    left, code, done = result.output.splitlines()
    assert (left, code) == ("backup: another backup is running", "exit=0")
    assert done.startswith("backup: done name=") and len(box.folders()) == 1


def test_a_wrong_setting_is_refused_before_anything_is_touched(box: Box) -> None:
    for setting in (
        {"PAPERPILOT_BACKUP_KEEP": "0"},
        {"PAPERPILOT_BACKUP_KEEP": "010"},  # the shell would read it as 8
        {"PAPERPILOT_BACKUP_KEEP": str(2**64 - 1)},  # and this as -1
        {"PAPERPILOT_BACKUP_HOUR": "24"},
        {"PAPERPILOT_BACKUP_HOUR": "9" * 20},
    ):
        result = box.backup(**setting)
        assert (result.code, result.output) == (1, "backup: failed step=config")
    assert box.folders() == []


def test_the_healthcheck_wants_a_backup_from_the_last_26_hours(box: Box) -> None:
    check = "/opt/backup/healthcheck.sh"
    assert box.run(check).code != 0  # never backed up
    for hours, healthy in ((25, True), (27, False)):
        box.sh(f"echo $(( $(date -u +%s) - {hours} * 3600 )) > /backups/last-success")
        assert (box.run(check).code == 0) is healthy, hours
    assert box.backup().code == 0
    assert box.run(check).code == 0


def test_a_backup_without_checksums_is_no_backup_and_prunes_nothing(box: Box) -> None:
    box.put_invoice(A, PDF_A)
    box.sh("mkdir /backups/nightly-20260101T020000Z /backups/nightly-20260102T020000Z")
    earlier = box.folders()
    run = "/opt/backup/backup.sh"
    env = {"PAPERPILOT_BACKUP_KEEP": "1"}
    for body in ("exit 1", 'case "$1" in *.pdf) exit 1 ;; esac; exec "$REAL" "$@"'):
        result = box.with_stub("sha256sum", body, run, env=env)
        assert (result.code, result.output) == (1, "backup: failed step=manifest"), body
        assert box.folders() == earlier
        assert box.root("ls /backups/last-success").code != 0


def test_a_stopped_run_leaves_nothing_behind(box: Box) -> None:
    box.put_invoice(A, PDF_A)
    box.put_invoice(B, PDF_B)
    for tool in ("pg_dump", "cp", "sha256sum"):
        # Stopped while the tool works; nothing complete has a backup's name meanwhile.
        result = box.with_stub(
            tool,
            "touch /tmp/started; exec sleep 20",
            "/opt/backup/backup.sh & pid=$!; "
            f"{STARTED}"
            "ls -d /backups/nightly-* 2>/dev/null; kill -TERM $pid; wait $pid; echo exit=$?",
        )
        assert result.output.splitlines() == ["backup: failed step=stopped", "exit=1"], tool
        assert box.folders() == [] and box.folders(".tmp-*") == []
    # The lock is free again: nothing the stopped run started still holds it.
    result = box.with_stub(
        "sha256sum",
        "[ ! -e /tmp/started ] || exec $REAL $*; touch /tmp/started; exec sleep 20",
        "/opt/backup/backup.sh & pid=$!; "
        f"{STARTED}"
        "kill -TERM $pid; wait $pid; /opt/backup/backup.sh",
    )
    assert re.search(r"backup: done name=nightly-\S+ files=2$", result.output), result.output


def test_a_folder_that_cannot_be_locked_says_so(box: Box) -> None:
    box.root("touch /backups/.lock && chown root /backups/.lock && chmod 600 /backups/.lock")
    result = box.backup()
    assert (result.code, result.output) == (1, "backup: failed step=lock")


def test_a_hidden_file_among_the_invoices_fails_loudly(box: Box) -> None:
    box.put_invoice(".hidden.pdf", PDF_A)
    assert box.backup().output == "backup: failed step=files"


def test_a_success_in_the_future_is_not_healthy(box: Box) -> None:
    box.sh("echo $(( $(date -u +%s) + 7200 )) > /backups/last-success")
    assert box.run("/opt/backup/healthcheck.sh").code != 0


def test_a_link_among_the_invoices_is_not_followed(box: Box) -> None:
    for target in ("/proc/self/environ", "/nowhere"):
        box.root(f"ln -sf {target} /data/invoices/{A}")
        assert box.backup().output == "backup: failed step=files", target
        assert box.folders() == []
