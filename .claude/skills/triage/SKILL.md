---
name: triage
description: THE single entry point for all new work. Use whenever the user requests, reports, or suggests ANYTHING actionable — "add X", "Y is broken", "we should clean up Z" — before any other skill runs.
---

# Triage — classify, tag, register, route

Every piece of work gets an ID before anything else happens. No untracked work
— `scripts/check_loop.py` fails verification for a `loop/work/` folder with no
registry row, and the commit-msg hook rejects commits naming unknown IDs.

## 1. Classify

- New capability / change in behavior → **FEAT**
- Existing behavior wrong/broken → **BUG**
- Refactor, tooling, docs, upgrades (no behavior change) → **CHORE**
- Ambiguous? Ask the user — one question, with your best guess stated first.

## 2. Assign ID and priority

- ID = type + next number in `loop/REGISTRY.md` (FEAT-007, BUG-003, ...).
  Re-read the registry immediately before writing — another session may have
  taken the number.
- Propose a priority (P0-P3 per the registry scale); user can override.
- Propose a **size** — it picks the lane, so the loop is fast where it can be
  and heavy only where it must be. The human can override; when unsure, go up.
  | Size | Means | Lane |
  |---|---|---|
  | **S** | one task, ≤ ~3 files, no new ADR, no dependency, nothing touching auth / stored data / secrets / payments | fast lane: one approval, one reviewer |
  | **M** | several tasks or any new logic worth a plan | standard flow |
  | **L** | cross-layer, new decision (ADR), or any of the risky areas above | standard flow, every applicable reviewer |
  Record it in the opening LOG entry: `Tags: size=S`. An S item that grows
  (second task, new decision, risky area) is re-sized to M on the spot — say so
  in the LOG and continue in the standard flow.

## 3. Register

- Create `loop/work/<ID>-kebab-slug/` from the matching `loop/_templates/`
  folder (`feature/`, `bug/`, or `chore/`), replacing `NNN` with the number.
- Add a row to `loop/REGISTRY.md` (status: `triaged`, folder with trailing `/`).
- Append a LOG.md entry: `<ID> — opened`.
- Run `python3 scripts/check_loop.py` — it must print `LOOP: PASS`.

## 4. Route

- FEAT → **new-feature** skill
- BUG → **fix-bug** skill
- CHORE → mini flow: fill the folder's `README.md` (intent + "Done when") and
  `tasks.md` → human approves (record `**Approved by:**`) → status `planned` →
  `echo CHORE-NNN > loop/.active` → the normal loop: implement → V1 → commit
  `chore(CHORE-NNN): ...` → V2 (code-reviewer in a worktree; it checks that
  existing tests pass UNMODIFIED) **while** `bash scripts/v3.sh` runs in the
  background (see new-feature step 4) → LOG entry with the reviewer's `TAGS:`
  line and `Tags: V2:approve V3:pass sha=<sha>` → done, `rm loop/.active`.
  (`check_loop.py` refuses `done` without those two tags.)

If the user reports several things at once, triage ALL of them into separate
IDs in one pass (one registry edit, one `check_loop.py` run), then ask which to
start with. Items whose `files:` cannot overlap may be worked in parallel
sessions/worktrees — `loop/.active` is per checkout. Duplicates of an existing item: close
the new row as `duplicate` with a Closed date and a LOG entry naming the original.
