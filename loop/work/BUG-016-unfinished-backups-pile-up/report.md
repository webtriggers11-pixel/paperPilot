# BUG-016 — Backups cut off by a hard kill are never removed

**Status:** in-progress · **Priority:** P2 · **Opened:** 2026-12-22 · **Reporter:** code-reviewer (FEAT-005, M1)

## Observed vs expected

- **Observed:** `kill -9` or a power cut leaves a `.tmp-nightly-*` or `.tmp-premigrate-*` folder, up to a full copy of the data. Nothing removes it, so repeated ones can fill the disk.
- **Expected:** The next run removes it, once it holds the lock and so no other backup is running.
- **Where:** `apps/backup/backup.sh`, `premigrate.sh`.

## Reproduction (the spec for this bug)

- **Failing test:** `apps/backup/tests/test_prune.py::test_a_run_removes_what_a_killed_one_left`
- **Reproduced on:** 2026-12-22

## Root cause

A run removes only its own folder, in a trap that a hard kill skips.

## Decision-log check

ADR-0024 allows removing only a run's own unfinished folder. The human agreed to widen it on 2026-12-22 ("yes to all"): ADR-0029.

## Fix

- **Commit:** <hash — `fix(BUG-016): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
