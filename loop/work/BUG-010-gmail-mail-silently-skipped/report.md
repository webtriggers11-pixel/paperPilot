# BUG-010 — Gmail mail older than the window, or behind one failing message, is never imported and nobody is told

**Status:** triaged · **Priority:** P1 · **Opened:** 2026-12-12

## What happens

Cutoff max(since, now-30d) drops mail of long-paused or failing connectors; listing stops at 10,000 newest; one persistent message error blocks every newer message (importer.py:161-255, gmail.py:177-200).

Found by the whole-app reliability review (2026-12-12), recorded in loop/work/FEAT-005-reliability-audit-storage/review.md.
