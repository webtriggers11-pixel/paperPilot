# BUG-007 — Billed AI cost is lost when a read ends in a temporary failure or a duplicate delivery

**Status:** triaged · **Priority:** P1 · **Opened:** 2026-12-12

## What happens

TemporaryError carries no spent (errors.py:28-38, extraction.py:178-189); a second delivery during extraction calls Gemini again and its cost is dropped (processing.py:60-75).

Found by the whole-app reliability review (2026-12-12), recorded in loop/work/FEAT-005-reliability-audit-storage/review.md.
