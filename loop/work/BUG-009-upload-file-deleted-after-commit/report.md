# BUG-009 — An upload whose commit fails ambiguously deletes the PDF of a saved invoice

**Status:** triaged · **Priority:** P1 · **Opened:** 2026-12-12

## What happens

except BaseException deletes the file even when the row committed (invoices/router.py:145-151); rename not directory-fsynced (storage.py:25); .part left on disk-full.

Found by the whole-app reliability review (2026-12-12), recorded in loop/work/FEAT-005-reliability-audit-storage/review.md.
