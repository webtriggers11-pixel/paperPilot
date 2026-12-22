# WORK REGISTRY — every work item, tagged and tracked

> Single index of all features, bugs, and chores. The `triage` skill assigns
> IDs and adds rows; skills update Status as work moves. Never delete rows —
> this table is the project's history at a glance.

**ID format:** `FEAT-NNN` (feature) · `BUG-NNN` (bug) · `CHORE-NNN` (refactor/tooling/docs)
**Status flow:** `triaged → specced → planned → in-progress → in-review → done` (bugs: `triaged → reproduced → in-progress → in-review → done`; chores: `triaged → planned → in-progress → in-review → done`)
**Also allowed as final status:** `wontfix`, `duplicate` (with a Closed date and a LOG entry saying why)
**Validated by** `scripts/check_loop.py` on every `verify.sh` run — bad IDs, statuses, missing folders, or untracked `loop/work/` folders fail verification.

| ID | Title | Status | Priority | Opened | Closed | Folder | Decisions |
|----|-------|--------|----------|--------|--------|--------|-----------|
| _example: FEAT-001_ | _User login_ | _done_ | _P1_ | _2026-07-03_ | _2026-07-05_ | _loop/work/FEAT-001-user-login/_ | _ADR-0004_ |
| CHORE-001 | Restore loop machinery and bootstrap the project | in-review | P1 | 2026-12-11 | — | loop/work/CHORE-001-bootstrap/ | ADR-0002 to ADR-0006 |
| FEAT-001 | Sign-in, organizations and prompts (backend) | in-review | P1 | 2026-12-11 | — | loop/work/FEAT-001-auth-organizations/ | ADR-0007 |
| FEAT-002 | Invoice upload and AI extraction (backend) | in-progress | P1 | 2026-12-11 | — | loop/work/FEAT-002-invoice-extraction/ | ADR-0008, ADR-0009, ADR-0012, ADR-0016, ADR-0017, ADR-0018, ADR-0019, ADR-0020 |
| FEAT-003 | Client portal and admin portal (frontend) | in-review | P1 | 2026-12-11 | — | loop/work/FEAT-003-web-portals/ | ADR-0011, ADR-0013, ADR-0014, ADR-0015 |
| BUG-001 | v3.sh always fails at the hook tests | done | P2 | 2026-12-11 | 2026-12-12 | loop/work/BUG-001-v3-shuffle-leak/ | — |
| BUG-002 | Auth tests fail after five test runs in 15 minutes | in-review | P2 | 2026-12-12 | — | loop/work/BUG-002-sign-in-limit-test-leak/ | — |
| BUG-003 | Activity organization picker misses every organization after the first 100 | in-review | P2 | 2026-12-12 | — | loop/work/BUG-003-activity-picker-100/ | — |
| BUG-004 | Invoice scan panel: links overlap the progress track, labels spill out, long waits read "345 minutes" | in-review | P2 | 2026-12-12 | — | loop/work/BUG-004-scan-panel-overflow/ | — |
| BUG-005 | A failed read loses the model and the tokens it spent | in-review | P2 | 2026-12-12 | — | loop/work/BUG-005-failed-read-loses-tokens/ | — |
| BUG-006 | Retrying an invoice wipes what its earlier read cost | in-review | P2 | 2026-12-12 | — | loop/work/BUG-006-retry-wipes-spend/ | ADR-0019 |
| CHORE-002 | Deploy PaperPilot to the Oracle server (paperpilot.webtriggers.online) | in-progress | P1 | 2026-12-12 | — | loop/work/CHORE-002-deploy-oracle/ | — |
| FEAT-004 | Gmail connectors: pull invoice PDFs from several Gmail accounts per organization | in-review | P1 | 2026-12-12 | — | loop/work/FEAT-004-gmail-connectors/ | ADR-0021 |
| FEAT-005 | Backups, restore and log rotation (split from the reliability review) | done | P1 | 2026-12-12 | 2026-12-22 | loop/work/FEAT-005-reliability-audit-storage/ | ADR-0024 |
| BUG-007 | Billed AI cost is lost on temporary failures and duplicate deliveries | done | P1 | 2026-12-12 | 2026-12-12 | loop/work/BUG-007-billed-cost-lost-on-temporary-failure/ | — |
| BUG-008 | Invoices stay checking/extracting with no reason after a hard time limit, crash loop or DB error | done | P1 | 2026-12-12 | 2026-12-12 | loop/work/BUG-008-invoices-stuck-without-reason/ | ADR-0022, ADR-0023 |
| BUG-009 | An ambiguous upload commit can delete the PDF of a saved invoice | done | P1 | 2026-12-12 | 2026-12-12 | loop/work/BUG-009-upload-file-deleted-after-commit/ | — |
| BUG-010 | Gmail mail outside the window or behind a failing message is never imported, silently | done | P1 | 2026-12-12 | 2026-12-12 | loop/work/BUG-010-gmail-mail-silently-skipped/ | — |
| FEAT-006 | Stuck-invoice recovery, admin Needs attention and worker health | specced | P1 | 2026-12-12 | — | loop/work/FEAT-006-self-healing-queue-health/ | — |
| FEAT-007 | Full audit trail: data access, lockouts, before/after, IP, edit-proof, filters and export | triaged | P1 | 2026-12-12 | — | loop/work/FEAT-007-audit-trail/ | — |
| FEAT-008 | Reasons for skipped Gmail attachments on the Mailboxes tab | triaged | P1 | 2026-12-12 | — | loop/work/FEAT-008-gmail-skip-reasons/ | — |
| FEAT-009 | S3 storage for invoice PDFs, with a copy tool | triaged | P1 | 2026-12-12 | — | loop/work/FEAT-009-s3-pdf-storage/ | — |
| FEAT-010 | Invoice review: PDF-linked editing, prediction/moderated result, page per value | in-progress | P1 | 2026-12-12 | — | loop/work/FEAT-010-invoice-review-editing/ | ADR-0025, ADR-0026 |
| BUG-011 | Extraction misses most values beyond the required fields | triaged | P1 | 2026-12-12 | — | loop/work/BUG-011-extraction-misses-values/ | — |
| FEAT-011 | Table from a drawn area: split it into columns, add it as a new editable table | in-progress | P1 | 2026-12-13 | — | loop/work/FEAT-011-table-from-drawn-area/ | ADR-0027 |
| BUG-012 | CI always fails: a hook test needs the git-ignored loop/.active | done | P1 | 2026-12-22 | 2026-12-22 | loop/work/BUG-012-ci-hook-test-needs-active/ | — |
| BUG-013 | A failed Read again hides the reviewed result and refuses edits | done | P1 | 2026-12-22 | 2026-12-22 | loop/work/BUG-013-failed-reread-hides-result/ | ADR-0028 |
| BUG-014 | Invoice lists load every invoice's full result | done | P2 | 2026-12-22 | 2026-12-22 | loop/work/BUG-014-invoice-lists-load-results/ | — |
| BUG-015 | The approval hook records an agent's message as the human's approval | in-progress | P1 | 2026-12-22 | — | loop/work/BUG-015-agent-message-recorded-as-approval/ | — |
| BUG-016 | Backups cut off by a hard kill are never removed | in-progress | P2 | 2026-12-22 | — | loop/work/BUG-016-unfinished-backups-pile-up/ | ADR-0029 |
| BUG-017 | An agent can forge a plan approval through Bash | triaged | P1 | 2026-12-22 | — | loop/work/BUG-017-approval-can-be-forged-in-bash/ | — |
| FEAT-012 | Password change and reset, and sign-in limits that cannot lock an admin out | specced | P1 | 2026-12-22 | — | loop/work/FEAT-012-account-security/ | — |
| FEAT-013 | Daily limit on paid reads, and a warning for duplicate uploads | specced | P1 | 2026-12-22 | — | loop/work/FEAT-013-read-limits-duplicates/ | — |

## Priority scale

- **P0** — broken production / data loss; drop everything
- **P1** — needed for the next release
- **P2** — important, not urgent
- **P3** — nice to have; revisit quarterly
