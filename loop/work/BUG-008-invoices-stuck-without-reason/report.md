# BUG-008 — Invoices stay checking/extracting with no reason after a hard time limit, a crash loop, or a database error while failing

**Status:** triaged · **Priority:** P1 · **Opened:** 2026-12-12

## What happens

Hard limit 210 s acks the message (task_acks_on_failure_or_timeout default), soft 180 s < two 120 s Gemini calls (queue.py:72-73, extraction.py:142); RabbitMQ's own delivery-limit dead-letter bypasses _give_up (queue.py:32); fail() hitting a DB error drops or dead-letters the job (worker.py:105-126).

Found by the whole-app reliability review (2026-12-12), recorded in loop/work/FEAT-005-reliability-audit-storage/review.md.
