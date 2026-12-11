---
name: retrospective
description: Weekly meta-loop — analyze how we actually code and prompt, then propose improvements to the loop itself. Use when the user says "retro", "retrospective", "improve the loop", or roughly weekly (check Last retro date in loop/retros/).
---

# Retrospective — the loop that improves the loop

Cadence: weekly (or every ~5 closed work items). This skill PROPOSES;
only the human APPLIES. The loop never silently rewrites its own rules.

## 1. Gather

Delegate to the **pattern-analyst** subagent (fresh context, read-only).
It returns evidence-backed patterns from git, LOG.md `Tags:` counts,
REGISTRY.md, ADRs, `loop/LESSONS.md`, and session transcripts if available.
Also run `python3 scripts/check_loop.py` — its `promote` warnings list the
lessons that have earned an automated check.

## 2. Report

Write `loop/retros/YYYY-MM-DD.md`:
- **Metrics:** items closed, bug:feature ratio, cycle times per state,
  V1 attempts per task (median/max), V2 verdicts by reviewer and category,
  V3 flaky count, regression-guard proven rate, cost per item, ADR
  confidence distribution, active / promoted / retired lessons.
- **Patterns found** (max 5, each with evidence).
- **Proposals** (max 3 — small and reversible beats sweeping): each mapped to
  exactly one mechanism:
  | Pattern | Proposal | Mechanism |
  e.g. "same manual instruction 4x this week" → new skill; "V2 catches most
  issues in controllers" → line in nestjs-conventions; "3 judgment-call ADRs
  bit us" → tighten write-adr; "items stall in-review" → smaller task slices.
- **Lesson promotions** — every lesson with Hits ≥ 2: the exact check that
  would enforce it (new `check_loop.py` rule, hook rule + test in
  `.claude/hooks/test_hooks.py`, lint rule, test, or template field). These
  count toward the 3-proposal cap and should usually win it: a check beats prose.
- **Rejected ideas** and why (so next retro doesn't re-propose them).

## 3. Human gate

Present the proposals table. STOP. Apply nothing without explicit approval —
the human may approve all, some, or none.

## 4. Apply (approved items only)

- Make each change (skill / template / hook / check / lesson). Promoted
  lessons: set Status `promoted (→ <path of the check>)`. Hook or
  check_loop.py changes need a matching test, and `bash scripts/verify.sh`
  must pass after.
- Process changes that alter framework behavior → ADR via write-adr skill
  (these are usually Judgment call or Quick check — say so honestly).
- Append LOG entry: `retro — N proposals, M applied, ADRs: ...`.
- Commit `chore(retro): apply YYYY-MM-DD retrospective improvements`.

## 5. Meta-rule

If a proposal type is applied 2+ retros in a row and keeps helping, promote it
into the boilerplate source repo (framework upgrade), not just this project.

## Scheduling

- Manual: "run the retrospective skill" at week's end (most reliable).
- Automated report: `/schedule weekly on Friday at 4pm: run the retrospective
  skill through step 2 only — write the report, do not apply anything.` Then
  approve proposals in your next session.
