---
name: session-handoff
description: Close out a work session — update HANDOFF.md, append the session to LOG.md, capture lessons, so nothing is lost. Use before ending any session or when the user says "wrap up" or "handoff".
---

# Session handoff

## 1. Overwrite loop/HANDOFF.md ("where are we now")

1. **Last session** — date, goal, result (complete/partial/blocked), active
   item (contents of `loop/.active`, or none).
2. **Verification evidence** — the actual last line of verify.sh
   (`VERIFY: PASS steps=5 mode=full shuffle=off`) plus test counts — not assertions.
3. **Unverified assumptions** — mandatory; "None" must be earned.
4. **Decisions made** — ADR numbers with confidence levels.
5. **Blockers** — and what's needed to unblock.
6. **Next safe action** — one step a fresh session can take without questions.
   (The SessionStart hook injects this section into the next session — make
   it self-contained.)

## 2. Learn (before the context is gone)

Ask: what did this session get wrong first time? A human correction, a 3+
attempt task, a reviewer catch V1 should have made, a wrong assumption about
the codebase. For each: search `loop/LESSONS.md` — hit an existing lesson
(increment Hits, add date/source) or add a new `L-NNN` in the file's format.
Nothing went wrong? Say so — don't invent lessons.

## 3. Append to loop/LOG.md ("how did we get here")

One session entry in the standard format, including `Tags:` for anything
measured (`cost=<from /cost>k`, `lesson=L-NNN`). Append-only — never touch old
entries (check_loop.py fails on edits).

## 4. Sync state and check it

- Check off completed tasks in the active `loop/work/*/tasks.md`.
- Update statuses in `loop/REGISTRY.md` to match reality; clear
  `loop/.active` if its item is done.
- Run `python3 scripts/check_loop.py` — must print `LOOP: PASS`.
