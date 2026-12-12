# ADR-0019: Nothing is deleted for good, and anything removed or final asks first

**Status:** Accepted
**Date:** 2026-12-12 · **Deciders:** human ("we are only going to delete soft delete"; "give a confirmation box before" removing anything), agent chose how · **Work item:** FEAT-003 (T15), BUG-006

## Confidence

**Level:** High
**Basis:** The human set the rule. Both halves are checked automatically: `tests/test_soft_delete.py` fails on any DELETE endpoint or hard delete in the backend, and the UI tests cover each question.

## Research depth

**Depth:** Judgment call

**Sources:**
- The codebase on 2026-12-12: no DELETE endpoint; users are disabled (`is_active`) and organizations suspended (`status`), both already asking first

## Context and problem

Invoices, users and organizations are business records and evidence of what was billed. Losing one by a slip, or by a later "delete" feature, cannot be put right. BUG-006 showed a quieter form: a retry overwrote what an earlier read had cost.

## Options considered

1. **Soft delete only, checked by a test; ask before anything removed or final** — chosen
2. **Hard delete with backups** — a restore is slow, whole-database and loses later work
3. **Undo toasts instead of questions** — fine for reversible steps; a soft delete can use one later, but the human asked for a question

## Decision

- Records are never removed: a "delete" sets a state (`is_active = false`, `status = 'suspended'`, or a `deleted_at` column when a delete is added) and lists leave those rows out. No `DELETE` endpoint, no `session.delete`, `delete()` statement or `TRUNCATE` outside migrations. Values are not overwritten when history matters (BUG-006: reads add their cost).
- Exceptions, listed in the test: Redis keys that expire anyway (sessions, sign-in counters), and the file of an upload that failed before its invoice was saved.
- The interface asks before: disabling a user, suspending an organization, removing a filled-in row, closing a form with typed input, leaving unsaved prompt changes, and any future delete. The question names the thing and says what happens and whether it can be undone; the safe answer has the focus.

## Consequences

Tables only grow, so lists and counts must filter switched-off rows and indexes include the state. A person's right to have their data erased (e.g. GDPR) will need a separate, audited erasure job; that is a new decision when it comes.

## Revisit trigger

A legal erasure request, or storage growth that needs archiving.
