# PROJECT LOG — append-only journal

> The permanent record. Skills append entries automatically at every
> meaningful event: work item opened/closed, task completed, decision made,
> session ended. NEVER edit or delete past entries — append only.
> HANDOFF.md says "where are we now"; this file says "how did we get here".

Entry format (newest at the BOTTOM, so git diffs are clean):

```
## <date> <time> — <ID or "session"> — <event>
- What: <one line>
- Evidence: <test output count / manual check / n/a>
- Decisions: <ADR-NNNN or none>
- Tags: <machine-readable, space-separated — see below; omit if none>
- By: <agent | human-approved>
```

**Tags** (the retrospective's pattern-analyst counts these — keep them exact):

| Tag | Meaning |
|-----|---------|
| `V1:pass attempts=N` | task verified; N = verify.sh runs it took (1 = first try) |
| `V2:approve` / `V2:request-changes cats=a,b` | reviewer verdict; cats from: correctness, scope-creep, missing-test, weak-test, error-handling, security, adr-violation, convention, simplicity |
| `V2:reviewers=code,tests,security,acceptance` | which reviewers ran (fan-out) |
| `V3:pass sha=<commit>` / `V3:flaky` | `scripts/v3.sh` result and the commit it ran on (must be HEAD at close) |
| `size=S` / `size=M` / `size=L` | lane chosen at triage (re-sizing is logged with the new value) |
| `regression-guard:proven` | bug test shown red without the fix (V2) |
| `lesson=L-NNN` | lesson captured or hit |
| `cost=<tokens>k` | from `/cost` at item close |

Append-only is enforced: `scripts/check_loop.py` fails verification if git
shows any removed or edited line in this file.

---

## 2026-07-03 — session — boilerplate initialized
- What: loop-boilerplate created; awaiting bootstrap
- Evidence: n/a
- Decisions: ADR-0001 (record decisions)
- By: human-approved

## 2026-12-11 — CHORE-001 — opened
- What: agents, skills, .gitignore and CI workflow restored from loop-boilerplate v1.3.0 (dotfiles were lost in the copy); apps/frontend and apps/backend created empty; stack and hooks await the human
- Evidence: restored agents, skills and .gitignore diff-identical to the boilerplate; verify.sh cannot pass before bootstrap
- Decisions: none
- Tags: size=L
- By: agent

## 2026-12-11 — session — Gemini PDF-to-JSON research note saved
- What: saved loop/IMP/gemini-pdf-to-json.md at the human's request; recommends the google-genai SDK without LangChain, LangSmith later if needed
- Evidence: 3 of 3 models returned correct JSON for one clean sample invoice; scans and real invoices not tested
- Decisions: none (recommendation awaits the human; ADR when the feature is planned)
- By: agent

## 2026-12-11 — session — Langfuse planned for LLM cost tracing
- What: human plans to use Langfuse later for LLM cost; updated loop/IMP/gemini-pdf-to-json.md to recommend google-genai + Pydantic now, Langfuse later, no LangChain or LangSmith
- Evidence: Langfuse docs describe a google-genai integration that does not need LangChain; not run by us
- Decisions: none recorded as ADR yet; dependencies not approved
- By: agent

## 2026-12-11 — session — AI provider must be switchable from env
- What: human requires switching the AI provider (Gemini / Claude Haiku) from environment variables; design added to loop/IMP/gemini-pdf-to-json.md, no code written
- Evidence: Gemini tested with one sample PDF; Haiku from documentation only, not run
- Decisions: none recorded as ADR yet; dependencies not approved
- By: agent

## 2026-12-11 — CHORE-001 — stack chosen, scaffolded and running
- What: hooks and settings restored; React frontend and FastAPI backend with PostgreSQL, Redis and RabbitMQ in Docker Compose; API standard; verify.sh, CI and conventions skills filled. Outage test found the API never reconnected to RabbitMQ; fixed with connect_robust and retested
- Evidence: verify.sh PASS steps=9 (14 backend, 5 frontend tests); 5/5 containers healthy; /health/ready 200 -> 503 -> 200 across a RabbitMQ stop and start
- Decisions: ADR-0002 (High, quick check), ADR-0003 (High, quick check), ADR-0004 (Medium, quick check), ADR-0005 (High, quick check), ADR-0006 (Medium, judgment call)
- Tags: V1:pass attempts=1 lesson=L-001
- By: human-approved

## 2026-12-11 — CHORE-001 — review postponed by the human
- What: the human asked to disable the verify (reviewer) agents while the project is starting. CHORE-001 stays in-review: V2 and V3 have not run
- Evidence: n/a
- Decisions: none
- By: human-approved

## 2026-12-11 — FEAT-001 — opened
- What: auth module, the first product module; spec waits for the human's requirements
- Evidence: n/a
- Decisions: none
- Tags: size=L
- By: agent

## 2026-12-11 — CHORE-001 — frontend proxy fixed
- What: nginx kept the backend's old address after a backend restart and answered 502; it now resolves the name again
- Evidence: backend restarted on a new address, /api/v1/health/ready through port 3100 returned 200; verify.sh rerun before commit
- Decisions: none
- Tags: V1:pass attempts=1
- By: agent

## 2026-12-11 — FEAT-001, FEAT-002, FEAT-003 — specs and plans written
- What: human's request split into backend sign-in and organizations, backend extraction with Celery workers, and the two web portals. Specs, plans and tasks written by the main agent; spec-critic not run because the human has reviewer agents off
- Evidence: n/a
- Decisions: ADR-0007 to ADR-0011 proposed
- Tags: size=L
- By: agent

## 2026-12-11 — FEAT-001, FEAT-002, FEAT-003 — plans approved
- What: the human approved all three plans; FEAT-001 starts in the main tree, FEAT-003 in a separate worktree by another agent
- Evidence: loop/APPROVALS.md
- Decisions: ADR-0007 to ADR-0011 accepted
- By: human-approved

## 2026-12-11 — FEAT-002 — plan changed to Gemini
- What: the human chose Gemini instead of Claude; plan rewritten, so it needs a new approval
- Evidence: n/a
- Decisions: ADR-0012 accepted (confidence: Medium, depth: Quick check), replaces ADR-0010
- By: human-approved

## 2026-12-11 — FEAT-001 — built, waiting for review
- What: T1 to T4: tables and migrations, both sign-ins with Redis sessions, sign-in limit, organizations, users, versioned prompts, audit log, seed and migrate container. Tests run on throwaway PostgreSQL and Redis from compose.test.yaml, also in CI, instead of CI service containers. Done in one commit
- Evidence: verify.sh PASS steps=9 (46 backend tests, 5 frontend); super admin signed in through the running stack. V2 not run: reviewer agents are off
- Decisions: none
- Tags: V1:pass attempts=3
- By: agent

## 2026-12-11 — FEAT-003 — sign-ins and portal shells merged
- What: T1 from the frontend agent merged and deployed against the real sign-in API
- Evidence: verify.sh PASS steps=9 (46 backend, 12 frontend); both sign-ins answer 200 through port 3100
- Decisions: none
- Tags: V1:pass attempts=1
- By: agent

## 2026-12-11 — FEAT-002 — Gemini plan approved, started
- What: the human approved the changed plan
- Evidence: loop/APPROVALS.md
- Decisions: none
- By: human-approved

## 2026-12-11 — FEAT-002 — T1 to T3 built
- What: invoices table and endpoints, two Celery workers with a dead-letter queue and delayed retries, Gemini extraction. Added beyond the plan: `attempt` and `queued_at` columns, so an old job cannot touch a newer run; retry is also allowed when an invoice made no progress for 20 minutes. Done in one commit
- Evidence: verify.sh PASS steps=9 (76 backend tests, 12 frontend); both workers consume their queues in the running stack
- Decisions: none
- Tags: V1:pass attempts=4
- By: agent

## 2026-12-11 — FEAT-003 — portals finished, waiting for review
- What: T2 to T4 from the frontend agent merged; T5 checked against the real API in Chrome at 1440 and 375 px
- Evidence: verify.sh PASS steps=9 (76 backend, 40 frontend); upload, scan, result, JSON and admin pages worked with no script errors. V2 not run: reviewer agents are off
- Decisions: none
- Tags: V1:pass attempts=1
- By: agent

## 2026-12-11 — FEAT-002 — outage tests passed, live Gemini test open
- What: T4 partly done. Killed worker, RabbitMQ stop, PostgreSQL stop and exhausted retries tested on the running stack with a local stand-in for Gemini. My test invoices were deleted afterwards
- Evidence: killed and interrupted jobs finished; after 5 tries the message was in invoice.dead and the invoice failed; upload during the RabbitMQ stop gave 503 and could be retried
- Decisions: none
- By: agent

## 2026-12-11 — BUG-001 — opened
- What: v3.sh always fails at the hook tests, because VERIFY_SHUFFLE reaches their fixtures
- Evidence: VERIFY_SHUFFLE=1 test_hooks.py gives HOOKS: FAIL failures=3
- Decisions: none
- By: agent

## 2026-12-11 — FEAT-003 — T6 done: richer design after the human's feedback
- What: 3D paper scene on the home page and both sign-ins, dark client dashboard with a 14-day chart, rolling numbers, admin chart panel, organization badges and activity timeline. Both summary endpoints gained `days` (additive, in api-contract.md). Tests now load split pages first, because one run failed on a busy machine
- Evidence: VERIFY: PASS steps=9 mode=full shuffle=off (77 backend, 42 frontend); rebuilt stack clicked through in Chrome at 1440 and 375 px and with reduced motion
- Decisions: ADR-0013
- By: agent
- Tags: V1:pass attempts=3

## 2026-12-12 — FEAT-003 — T7 done: dashboard structure and own visual language
- What: left menu and panel grid in both portals; flat mint and violet colours, B612 and Anybody; an invoice that folds into a paper plane while it uploads; split-flap totals; flight-path progress. Rules taken from Emil Kowalski's animation skills, Impeccable and Vercel's interface guidelines (read as references, not installed). NumberFlow and Schibsted Grotesk removed
- Evidence: VERIFY: PASS steps=9 mode=full shuffle=off (77 backend, 44 frontend); rebuilt app clicked through in Chrome at 1440 and 375 px and with reduced motion, 61 frames per second, no console errors besides the expected 401 on the first session check
- Decisions: ADR-0014
- By: agent
- Tags: V1:pass attempts=2

## 2026-12-12 — FEAT-003 — T8 done: dashboards fit the window, three colour schemes
- What: on windows at least 1024x640 the menu and panels fill the window and only long lists scroll inside their panel (a screen-reader table under the chart had stretched the page by 54 px); colour schemes Harbour (deep teal, default), Paper (light with indigo) and Ember (stone and orange), chosen in the account menu and kept in the browser; all text pairs checked at 5.2:1 or better, chart colours checked for colour blindness on white
- Evidence: VERIFY: PASS steps=9 mode=full shuffle=off; checked in the human's Chrome at 1440x812: dashboard, invoices, admin overview, organizations and activity all scroll 0 px
- By: agent
- Tags: V1:pass attempts=1

## 2026-12-12 — FEAT-003 — T9 done: light and dark mode, design system, no unwanted scrolling
- What: three schemes (Harbour, Paper, Ember) each in light and dark plus "Device"; sun/moon switch in the menu and on sign-in, colour changes cross-fade; living design system at /admin/design-system and apps/frontend/DESIGN.md generated from the stylesheet; dashboard greeting; dashboards fill the space under their header so a taller header or a short window never cuts a panel
- Evidence: VERIFY: PASS steps=9 mode=full shuffle=off (77 backend, 46 frontend); every page at 1440x900 and 1280x720 in light and dark scrolls 0 px with no sideways overflow, at 390x844 only downwards; lowest text contrast 4.85:1 over all six combinations
- Decisions: ADR-0015; lesson L-002
- By: agent
- Tags: V1:pass attempts=3

## 2026-12-12 — BUG-002 opened: auth tests leak sign-in counts between runs
Two auth tests use fixed emails; the per-email sign-in limit in the shared test Redis blocks them after five runs in 15 minutes. Found while verifying FEAT-002 T5. Reproduced: both tests fail on a quiet repeat run.
Tags: item=BUG-002 event=open

## 2026-12-12 — BUG-002 fixed: auth tests use a new email each run
The two tests now sign in with a unique unknown email, so earlier runs' counts cannot reach them. Proof: they failed on a quiet run, then passed with the fix while those counts were still in Redis. Tests only; no product code changed. V2 reviewers are off at the human's request; V3 waits on BUG-001.
Tags: item=BUG-002 event=fix V1:pass attempts=1

## 2026-12-12 — FEAT-002 T5 done: open line-item columns, plain-text answer, low thinking
After the human's feedback: no fixed columns in the stored JSON (JSONB). Each line item is an object keyed by the columns this invoice prints; `line_item_columns` keeps the printed headings and order, because JSONB does not keep key order. Every printed value is returned, not only those the prompt names. The model now answers in tab-separated plain text and `answer.py` builds the JSON; thinking level is a setting, default `low`. Measured on the sample GST invoice (gemini-3.6-flash): JSON + default thinking 1,794 output + 3,679 thinking tokens, 14.8 s; text + low thinking 1,279 output, 0 thinking, 3.9 s; 12/12 checked values right in every variant. Through the running app: 10 columns, 6 lines, 32 fields, 1,199 output tokens, 4 s. Results saved in the old four-column shape still open. Model set to gemini-3.6-flash in `.env` at the human's request.
Tags: item=FEAT-002 task=T5 V1:pass attempts=3

## 2026-12-12 — FEAT-002 T6 and T7 done: required fields per prompt version; admin opens any invoice
T6: each prompt version keeps `header_fields` and `line_fields` (`{key, label}`, snake_case keys, used once, at most 60), added by additive migration 0003 with `[]` defaults. The model is told the keys; our code adds every missing one as null, with the organization's label, so absent values cost no output tokens. T7: `GET /api/v1/admin/invoices/{id}` (result, organization, uploader, tokens) and `/file`; clients get 401 there. ADR-0016 records the open JSON, the plain-text answer and required fields. The human asked not to be asked, so the migration went ahead; it only adds columns.
Tags: item=FEAT-002 task=T6,T7 V1:pass attempts=2 decision=ADR-0016

## 2026-12-12 — FEAT-002 T5 follow-up: a field's label never repeats its value
Seen in the browser: with no printed name beside a value, gemini-3.6-flash sometimes wrote the value as the label too. The parser now names such a field from its key (`seller_name` becomes "Seller name"). Test added.
Tags: item=FEAT-002 task=T5 V1:pass attempts=1

## 2026-12-12 — FEAT-003 T10 done: PDF zoom, open line-item table, admin invoice page, required fields in the prompt editor
Zoom 100–400% with buttons, double-click and drag to pan; the page is drawn again at each size, so print stays sharp, and the middle of the view stays put. The line-item table uses the invoice's own columns and headings in printed order; numeric columns line up right; long text wraps; a fade and a note show hidden columns, and "See the whole table" opens it full width. A required field the invoice does not print reads "Not on this invoice" and is listed under the headline. Admins open any invoice at /admin/invoices/:id (organization, uploader, model, prompt version, tokens, PDF and result) from every invoice table. The prompt editor edits invoice fields and line-item columns (key follows the name until typed; duplicates and bad keys block saving). Checked in headless Chrome at 1440x900 on the real stack: no page overflow, no console errors.
Tags: item=FEAT-003 task=T10 V1:pass attempts=4

## 2026-12-12 — Session end
Done: BUG-002; FEAT-002 T5, T6, T7; FEAT-003 T8 to T10; real Gemini working with gemini-3.6-flash. Live check of required fields with prompt version 2 of the demo organization (saved for that check). HANDOFF updated.
Tags: event=session-end

## 2026-12-12 — Triage: review of paging, search and the invoice page; cost for admins
From the human's review request and a screenshot of a failed invoice on the admin page. Opened BUG-003 (Activity picker stops at 100 organizations), BUG-004 (scan panel overlaps and spills out; "345 minutes"), BUG-005 (failed read loses model and tokens). Added FEAT-002 T8 (cursor paging, capped totals, status indexes, invoice search) and T9 (cost per read, usage endpoint); FEAT-003 T11 (search UI) and T12 (cost column and Usage page). The human asked for all of it to be done without asking.
Tags: event=triage item=BUG-003,BUG-004,BUG-005,FEAT-002,FEAT-003

## 2026-12-12 — BUG-004 fixed: scan panel no longer overlaps or spills out
Reproduced as `format.test.ts` (345 minutes read "345 minutes"; red, then green). The controls row and the progress track no longer shrink, the preview gives up room instead, "Open the PDF" is an icon button, and the admin panel is shorter. Measured in headless Chrome at 1344x756 (the human's window) and 1280x680: controls end above the track, the last label sits inside the panel, no page overflow. Lesson L-003 added.
Tags: item=BUG-004 V1:pass attempts=2

## 2026-12-12 — BUG-005 fixed: a failed read keeps its model and tokens
Reproduced as `test_a_read_that_finds_nothing_still_keeps_what_it_spent` (no data, and a cut-off answer; red, then green). `PermanentError` now carries what the answer cost and the worker stores it on the failed invoice. The admin page says "Not sent to the AI service" / "None" for a finished invoice instead of "Not read yet" / "None yet". Earlier failed invoices keep empty counts; their tokens were never stored.
Tags: item=BUG-005 V1:pass attempts=1

## 2026-12-12 — CHORE-002 — opened: deploy to the Oracle server
The human asked to deploy PaperPilot on the shared Oracle server under a webtriggers.online subdomain, with a deploy script like the other apps. Plan: Docker Compose stack from GitHub `main` in `/production/paperpilot`, server-side override for production settings (frontend only on 127.0.0.1:3030; Redis host port 6381 is already Idea Atlas's), host nginx + certbot, `deploy paperpilot`. No repo code changes.
Tags: item=CHORE-002 event=opened size=M

## 2026-12-12 — BUG-003 fixed: the Activity organization picker finds any organization
Reproduced in `Admin.test.tsx` (typing a name never reached the API; red, then green). The `<select>` filled from `limit=100` is replaced by a combobox (`OrganizationPicker`) that searches names on the server, 8 at a time, with arrow keys, Enter, Escape, a clear button and "N more. Type more of the name.". The chosen organization stays in the address.
Tags: item=BUG-003 V1:pass attempts=4

## 2026-12-12 — CHORE-002 T1, T3 done: PaperPilot runs on the Oracle server
`/production/paperpilot/deploy.sh` (root) pulls `main` into `/production/paperpilot/app`, writes the override `compose.prod.yaml` (frontend only on 127.0.0.1:3030, no other host ports, `PAPERPILOT_COOKIE_SECURE=true`, origin `https://paperpilot.webtriggers.online`), builds with `--pull` while the old containers serve, then `up -d --wait`. Secrets in `/etc/paperpilot/compose.env` (root 600, generated once, Gemini key empty). First run on ARM64: build fine, all 7 services healthy, `/api/v1/health/ready` 200 through host nginx. `deploy paperpilot [branch]` and `deploy status` added (`/usr/local/bin/deploy.bak-20261212` kept); Mac shortcut `~/server-deploy/deploy-paperpilot.sh`; server DEPLOY.md / SERVER-PATHS.md updated. At the human's request a second super admin (the human's own address) was created with the seed's `PAPERPILOT_SEED_ADMIN_*` variables; sign-in checked, 200. T2 (HTTPS) waits for the DNS A record `paperpilot` → 140.238.167.251. Deployed code is GitHub `main` e9bb50e; local `main` is 8 commits ahead, not pushed.
Tags: item=CHORE-002 task=T1,T3 V1:n/a-server-only

## 2026-12-12 — CHORE-002 T2 done: HTTPS live
DNS A record added by the human. `certbot --nginx -d paperpilot.webtriggers.online --redirect` issued the certificate (auto-renews). From outside: `/` 200, `/admin` 200, `/api/v1/health/ready` 200, http → 301 https.
Tags: item=CHORE-002 task=T2

## 2026-12-12 — FEAT-002 T8 done: cursor paging, capped counts, status indexes, invoice search
Invoices (client and admin) and activity page by `before=<last id>`; only the first page is counted, up to 10,000. Migration 0004 adds pg_trgm, `search_text` (file name plus every value read, back-filled) and the status indexes; applied to the running database, and `EXPLAIN` shows the status filter and the search using their indexes. Search matches every word anywhere; dates need a time zone. ADR-0017. The list response shape changed, so the frontend moves in FEAT-003 T11.
Tags: item=FEAT-002 task=T8 V1:pass attempts=3 decision=ADR-0017

## 2026-12-12 — FEAT-003 T11 done: invoice search and date range; lists page by cursor
Client and admin invoice lists get a search box (every word, any value read or the file name) and an upload-date range in the user's own days; the client list keeps them in the address. Invoices and activity use `useCursorPaged` ("20 of 10,000+ shown" when the count stops). The mock API and the API contract follow the new shape. Checked on the real stack: "kaveri 0912" finds the three sample invoices and not the handwritten note; the Activity picker finds Northwind by "north"; no console errors, no page overflow.
Tags: item=FEAT-003 task=T11 V1:pass attempts=3

## 2026-12-12 — FEAT-002 T9 done: every read is priced; admin usage endpoint
Prices per million tokens in settings (defaults US$1.50 / $7.50, the higher of the disagreeing published figures for gemini-3.6-flash); each invoice keeps its cost and the prices it was read at (migration 0005, earlier reads back-filled). Failed reads that were billed count. `GET /admin/usage?days=` gives totals, per read, per page, by model, organization and day. On the running stack: 4 reads, US$0.063 in all, about 1 cent per one-page invoice since ADR-0016 (2.8 cents before). ADR-0018.
Tags: item=FEAT-002 task=T9 V1:pass attempts=4 decision=ADR-0018

## 2026-12-12 — FEAT-002 T9 follow-up: commit f4b12ee went in with verify failing
The loop check refused ADR-0018 (a quick check without a source URL); the commit command piped verify into grep, so it committed anyway. Sources added; full verify passes (100 backend, 58 frontend). Lesson L-004.
Tags: item=FEAT-002 task=T9 V1:pass attempts=5 lesson=L-004

## 2026-12-12 — Triage: sign-in page redesign added as FEAT-003 T13
From the human's screenshot of /login: looks plain, the button contrast is weak in both modes, and it must work on phones; asked for a more creative entrance, e.g. the plane coming in from the right once.
Tags: event=triage item=FEAT-003 task=T13

## 2026-12-12 — FEAT-003 T12 done: cost for admins and a Usage page
Admin invoice lists have a Cost column (in the first cell on phones); the admin invoice page shows the cost, the cost per page and the prices it was read at. New Usage page (nav, `/admin/usage?days=7|30|90`): total spent, per invoice, per page, tokens, failed reads' cost, cost per day chart (pointer and arrow keys, table for screen readers), by organization. Checked in headless Chrome at 1440x900 and 390x844: no overflow, no console errors; real figures US$0.0634 for 4 reads.
Tags: item=FEAT-003 task=T12 V1:pass attempts=3

## 2026-12-12 — FEAT-003 T13 done: sign-in page entrance, contrast and phone layout
As the human asked mid-task: the invoice folds itself into a plane in the sky, leaves to the right, flies back in from the right edge over the form (its shadow passes over it), loops and settles; a dashed route follows it and fades. Shown once per visit, not on a colour change; with reduced motion the plane just rests. The picture spans the page for the flight; the small planes are clipped to the sky. Sky has a faint chart grid; headline words rise in. Sign-in button: scheme's deepest shade by day, 10.0:1 text and 12.3:1 against the page (was 5.5:1); dark 8.9:1. Phone: mode switch at the corner, headline sized to the width (no overflow at 360, 390, 768, 1280x680); button in view on all. Checked frame by frame in headless Chrome, light and dark; no console errors.
Tags: item=FEAT-003 task=T13 V1:pass attempts=6

## 2026-12-12 — Session handoff
Paging and search reworked (ADR-0017), BUG-003/004/005 fixed, every read priced with a Usage page (ADR-0018), sign-in page redesigned. Verify passes at 2af65bb. Next: check AI prices against Google's list, then accuracy on real invoices.
Tags: event=handoff

## 2026-12-12 — Triage: input states added as FEAT-003 T14
Human: "in inputs, can you add placeholders and disabled states and everything that is required as a frontend". Found: placeholders only on search boxes; no disabled, read-only or focus styles; errors by colour alone; input borders a fixed hex (breaks L-002); fields editable while a form sends.
Tags: event=triage item=FEAT-003 task=T14

## 2026-12-12 — FEAT-003 T14 done: every input has its states
One field look (`ui/field-class.ts`, colour roles only, replacing the fixed `#64748f` in five places): slate border, ink on hover and focus, rose with an inset ring and an icon when wrong, grey and not-allowed when disabled, ground when read-only; lists get their own arrow. Example placeholders on sign-in, add user, new organization, prompt and required-field keys ("e.g." where an example could pass for a value). Email boxes do not autocapitalise or spellcheck. Sign-in, add user and new organization lock their fields while sending. Disabled buttons look disabled. Design system shows the states. Tests: Field states, sign-in lock and unlock. Screenshots light and dark, no console errors. Slip: `npx prettier` downloaded a tool the project lacks and reformatted three files; restored and redone (L-005).
Tags: item=FEAT-003 task=T14 V1:pass attempts=4 lesson=L-005

## 2026-12-12 — Triage: confirmations before removal, soft delete only (FEAT-003 T15, BUG-006)
Human: "if anything is deleted or removing anything, give a confirmation box before that ... we are only going to delete soft delete". Survey: no DELETE endpoint and no hard delete exist; disabling a user and suspending an organization already ask and are soft. Not asked yet: removing a filled-in required field, closing Add user / New organization with typed input. Found BUG-006: a retry wipes the earlier read's tokens and cost. Rule recorded as ADR-0019 with an automated check.
Tags: event=triage item=FEAT-003 task=T15 bug=BUG-006

## 2026-12-12 — BUG-006 fixed: a retry keeps what the earlier read cost; ADR-0019 soft delete only
Failing test first: a billed read that found nothing, retried and read, showed only the second read's 100/42 tokens. Now `restart()` keeps model, tokens and cost and `record()` adds each read to them; test passes. ADR-0019: nothing is deleted for good and anything removed or final asks first; `tests/test_soft_delete.py` fails on any DELETE endpoint or hard delete (checked against five examples). It found one file removal, the cleanup of an upload that failed before its invoice was saved, listed there as the one exception. Verify 103 backend, 68 frontend.
Tags: item=BUG-006 V1:pass attempts=3 decision=ADR-0019

## 2026-12-12 — FEAT-003 T15 done: questions before anything removed or lost
Asks now before: removing a required field that has a name ("Remove IRN?", "Keep it" focused; empty rows go at once), closing New organization or Add user after typing ("Discard this organization?", "Keep editing"), and taking an old prompt version over unsaved edits ("Replace your changes with version 1?"). Already asking: disable user, suspend organization, leave unsaved prompt. Questions now sit above an open form (own backdrop, navy edge). Tests for each; screenshots light and dark, desktop and phone, focus on the safe answer, no console errors. Running stack rebuilt (BUG-006 live).
Tags: item=FEAT-003 task=T15 V1:pass attempts=3 decision=ADR-0019

## 2026-12-12 — Triage: cheaper reads, target about US$0.005 a page (FEAT-002 T10)
Human: per page cost is over $0.01, wants about $0.005 (₹1–2 a page or less), thinking low, a much shorter answer with the JSON built in code; asked for several agents to find the best approach. Measured on the latest read (1 page): 944 input tokens ($0.0014), 1,199 output ($0.0090): about 350 thinking, 300 keys/labels/confidence, 250 values, 250 line items. Output is 87% of the cost. The price itself is unsure (ADR-0018: $1.50/$7.50 used; some sources say $0.75/$3.75, which would already be $0.0052). Three research agents started: prices and cost features, compact answer format, other levers.
Tags: event=triage item=FEAT-002 task=T10

## 2026-12-12 — FEAT-002 T10: cost study done, decision pending with the human
Three agents (prices, compact format, other levers) and live runs on the sample invoice and a synthetic scan; results in loop/work/FEAT-002-invoice-extraction/cost-study.md. Real price today is $0.75/$3.75 (so $0.0052 a page), doubling 2027-01-01. Thinking is already 0 tokens at "low". Compact format: output 1,216 → 830 with 59/59. 3.1 Flash-Lite with it: about $0.0015 a page, same accuracy on both test files. Free tier allows 20 Flash reads a day (hit during the study). No product code changed yet: model switch and the loss of per-field confidence numbers go to the human first.
Tags: item=FEAT-002 task=T10 event=study

## 2026-12-12 — FEAT-002 T10 done: cheap first read, short coded answer, checks in code (ADR-0020)
Human said "yes" to the recommendation. The model now answers `code<TAB>value` (codes for usual fields and columns, `?` + reason only when doubtful); our code builds keys, labels and JSON. gemini-3.1-flash-lite (thinking minimal) reads first; GSTIN check characters, totals and line sums are checked in code; a failed, doubted or unusable reading goes to gemini-3.6-flash. Stored fields gain `check`; old results keep their confidence number. Portal shows "Clear" / "Check this". Live, app code: valid-GSTIN sample one read, US$0.00154 a page (₹0.14), 3 s, all values; fake-GSTIN sample and scan flagged by the GSTIN check (Flash re-read refused: free-tier quota of 20 a day used up, first reading kept and marked). Settings added to compose.yaml and .env.example (GEMINI_FIRST_MODEL...); the human's .env needs nothing. "JSON repair" (human's question): not needed, the model writes no JSON.
Tags: item=FEAT-002 task=T10 event=task-done adr=ADR-0020

## 2026-12-12 — Triage: adding users after creating an organization; admins add admins (FEAT-001 T5, FEAT-003 T16)
Human asked how to add users to a new organization, several per organization, and for admins to create other admins. Several users per organization already work (organization page → Users → Add user, repeatable); a new organization now opens on that tab. Admins have no endpoint or page yet: FEAT-001 T5 (backend, role super_admin, no schema change) and FEAT-003 T16 (Admins page). Size S each.
Tags: event=triage item=FEAT-001 task=T5 also=FEAT-003/T16

## 2026-12-12 — FEAT-001 T5 done: admins add, disable and enable admins
GET/POST /api/v1/admin/admins, PATCH /api/v1/admin/admins/{id}. Admins are users with role super_admin (no schema change). Nobody disables themselves; active admins are locked while one is disabled, so at least one always remains; disabling ends their sessions; admin.created/disabled/enabled are audited. 2 new tests (126 backend).
Tags: item=FEAT-001 task=T5 event=task-done

## 2026-12-12 — FEAT-003 T16 done: Admins page; a new organization opens on its Users tab
Admin nav gains "Admins" (/admin/admins): list, add, disable after asking, enable; your own row says "(you)" and has no Disable. The organization user table and the admin table are one component. Creating an organization now opens it on Users with "Add user" ready (users can be added one after another, as before). Mock API answers the admin endpoints. Live: running app lists admins and refuses disabling yourself (409). Not looked at in a browser.
Tags: item=FEAT-003 task=T16 event=task-done

## 2026-12-12 — FEAT-004 — opened: Gmail connectors
Human: an organization connects several Gmail accounts; PDF attachments are pulled and sent to the extraction queue, processed one by one by the workers; security matters; build start to end with 4–5 agents and test properly with security review. Built inside the backend as a module plus a worker (recommended and accepted). Size L: OAuth tokens (secrets), stored data, migration, possibly dependencies, new ADR.
Tags: event=triage item=FEAT-004 size=L priority=P1

## 2026-12-12 — FEAT-004 spec drafted; critic, planner and research started together
spec.md: 15 ACs (connect with Google sign-in, read-only scope, PKCE + single-use state; several connectors per organization, one organization per address; AES-256-GCM tokens; options since/filter/active; pause, resume, soft disconnect with revoke; check every 2 minutes, no overlap, no duplicate imports, 50 messages a check; same intake/extraction queues; admin Mailboxes tab; "from email" on invoices; fake Google in tests). spec-critic, planner and a stack-researcher (Google OAuth/Gmail facts for ADR-0021) run in parallel.
Tags: item=FEAT-004 event=spec

## 2026-12-12 — FEAT-004: spec revised after spec-critic; ADR-0021 accepted (confidence: Medium, depth: Deep research)
spec-critic VERDICT needs-work, 8 findings, all folded in: dedup key and seen table in the same transaction, row lease, oldest-first 50 a check, SHA-256 duplicates skipped, 500 a day and since ≤ 30 days (cost), callback error codes and scope check, key versioning, transition table, backoff, audit without sender/subject, escaped subject. Research (Google docs): gmail.readonly is the narrowest scope that reads attachments and is restricted (External apps need verification + yearly CASA; Internal Workspace apps exempt; Testing mode: 100 users, 7-day tokens). ADR-0021: built in, scheduler + leased checks on mail.check, PKCE, AES-256-GCM tokens, no Google libraries.
Tags: item=FEAT-004 event=spec-revised adr=ADR-0021 critic=needs-work-folded

## 2026-12-12 — FEAT-004 plan ready (planner), callback changed by orchestrator; awaiting human approval
planner: plan.md + tasks.md, waves T1 → T2 ‖ T3 ‖ T4 → T5 (orchestrator). Planner found the admin cookie is SameSite=Strict, so Google's redirect arrives without a session; it proposed a meta-refresh bounce page. Orchestrator chose instead a portal landing page (/admin/mailboxes/return) that POSTs {state, code} same-origin: no state change on GET, cookie unchanged. Spec AC2 and ADR-0021 updated. Also: AdminNotClient (403 for clients) on mailbox routes only; organization row lock for exact daily limit and duplicates. Human sign-off needed: requests + cryptography as direct deps (already pinned), test_soft_delete allow-list gains the importer, migration 0006 (additive).
Tags: item=FEAT-004 event=plan

## 2026-12-12 — FEAT-004 approved by the human; implementation started
Human typed `approve FEAT-004` (plan fa998232915a). Covers requests + cryptography as direct deps, migration 0006 (additive), mail-scheduler and worker-mail services, importer in the soft-delete allow-list. Status planned → in-progress; .active = FEAT-004. T1 (foundation) next, then T2 ‖ T3 ‖ T4 as implementers in worktrees.
Tags: item=FEAT-004 event=approved

## 2026-12-12 — FEAT-004: disk full stopped T4; build cache cleared, T4 restarted
T4's worktree install failed with ENOSPC (284 MB free). Cleared Docker build cache (4 GB, rebuildable; no images, volumes or data), removed the empty T4 worktree: 4.5 GB free. Worktrees branch from 50b4176 (session start), not main: implementers now fast-forward to main first and link node_modules/.venv from the main checkout instead of installing. T4 files: gain three test files (implementer's finding).
Tags: item=FEAT-004 task=T4 event=blocked-env

## 2026-12-12 — FEAT-004 T4 done (implementer, worktree): Mailboxes tab, Gmail landing page, Email on invoices
Merged c7b437f (fast-forward). 18 frontend files: Mailboxes tab (list, connect, options with the 422 rules, pause/resume, disconnect after asking with "Keep connected" focused, not-configured state), return toasts, /admin/mailboxes/return landing page (no-referrer, strips code, posts once, follows only /admin paths), Email marker, sender/subject as text. Implementer full verify PASS; main quick frontend PASS after merge. Surprises: mailboxReturn.ts vs MailboxReturn.tsx clash on a case-insensitive disk (explicit extensions used); invoice `source` fields optional until the shared fixture is updated (T5); a node_modules symlink was nearly committed (trailing-slash ignore rule).
Tags: item=FEAT-004 task=T4 V1:pass attempts=1

## 2026-12-12 — FEAT-004 T1 done (implementer, worktree): foundation
Merged 7fad027: settings (mail fields; key errors carry fixed text only — pydantic's ValidationError kept the raw key, so decode_key raises a non-ValueError), migration 0006 (hand-written, additive), Mailbox/SeenMessage, invoice mailbox/email/sha256 columns, TokenBox (AES-256-GCM, AAD mailbox id, key_version, previous key), Google client over requests with fixed-text errors, shared invoices/intake.py (upload unchanged, old tests unmodified), FakeGoogle. requests/cryptography direct deps, pins and hashes unchanged. 208 backend tests (82 new). Main full verify after merging T1+T4: exit=0, VERIFY: PASS steps=9. Disk now 10 GB free.
Tags: item=FEAT-004 task=T1 V1:pass attempts=1

## 2026-12-12 — FEAT-004 T2 done (implementer, worktree): mailbox admin API and Google sign-in
Merged cf59570: list/connect/callback (POST from the landing page, fixed codes)/PATCH/disconnect, AdminNotClient, invoice source/sender/subject, 60 new tests incl. sentinel token absent from responses, audit and logs. Implementer full verify PASS; main quick backend PASS after merge. Surprises: client cookie is path-scoped to /api/v1/client, so browsers get 401 (403 only when a client cookie is forced): AC6 reworded to "refused: 401 from a browser, 403 otherwise". New connector ID taken before insert (token check constraint). Failed profile read revokes the grant.
Tags: item=FEAT-004 task=T2 V1:pass attempts=1

## 2026-12-12 — FEAT-004 T3 done (implementer, worktree): importer, scheduler, mail worker
Merged de5a617: importer (lease CAS, refresh/reseal, needs_reconnect, backoff, 50 oldest unseen, organization row lock FOR NO KEY UPDATE, sha256 duplicates, daily limit by DB clock, files removed when a message's transaction fails, one audit per check), app/mail_scheduler.py (UPDATE … SKIP LOCKED, 10 s due slack), mail.check queue + mailboxes.check task (logs exception type only), compose mail-scheduler (no Google secrets, per plan) and worker-mail, narrow soft-delete allow-list entry. Implementer mutation-checked crash cleanup, lease CAS and ordering. Main full verify after merging T1–T4: exit=0, VERIFY: PASS steps=9, backend 303 passed, frontend 100 passed.
Tags: item=FEAT-004 task=T3 V1:pass attempts=1

## 2026-12-12 — FEAT-004 T5 done: contract, set-up steps, live checks
api-contract.md gains the Gmail connectors section; STACK.md gains the Google Cloud set-up (Internal vs External, Testing 7-day expiry, redirect URI, key generation and rotation) and `--scale worker-mail`. Live (docker compose up -d --build --wait, exit 0): mail-scheduler "started, every 120 s", worker-mail ready with mailboxes.check; list → 200 {"configured":false}; connect → 503 "Email import is not configured."; /admin/mailboxes/return → 200; restart of worker-mail, mail-scheduler and backend → /api/v1/health/ready 200 (L-001). Real Google not tried: no OAuth client yet (human's step). Status in-review.
Tags: item=FEAT-004 task=T5 V1:pass attempts=1

## 2026-12-12 — FEAT-004 V3 at 6e423a3: blocked by BUG-001; V2 acceptance-verifier approve
v3.sh last lines: `VERIFY: FAIL step=hooks` (shuffled pass), `VERIFY: PASS steps=9 mode=full shuffle=off`, `V3: FLAKY green in order, red when shuffled`. The red step is the hook self-tests, the known BUG-001 (VERIFY_SHUFFLE leaks into test_hooks.py's sample projects; fix needs the human's yes to change a protected check), not FEAT-004's tests. Item cannot close until BUG-001 is fixed. acceptance-verifier (live, no Google): AC2 landing/callback unknown state/401, AC4, AC6, AC7 404/422, AC14, AC15 verified live; the rest test-only via fake Google. TAGS: V2:approve cats=none.
Tags: item=FEAT-004 V3:flaky-bug-001 reviewer=acceptance-verifier V2:approve

## 2026-12-12 — FEAT-004 V2 security-reviewer: approve, 4 low findings
No critical/high/medium. Low: (1) a quote in the filter might widen Gmail's after: window — enforce the window in code too and reject unbalanced quotes; (2) revoking on scope/no_refresh/conflict can kill a working connector's grant for the same address; (3) a non-unique IntegrityError in the callback reaches the global handler with bound parameters (email, ciphertext) and leaves the token unrevoked; (4) no cap on PDF parts per message, and parts without a size are downloaded. All four to be fixed with the other reviewers' findings. Dependency sign-off: covered by the human's `approve FEAT-004` (plan names both).
TAGS: V2:approve cats=security
Tags: item=FEAT-004 reviewer=security-reviewer V2:approve

## 2026-12-12 — FEAT-004 V2 code-reviewer: request-changes
Own verify PASS (303 backend, 100 frontend). Medium: backoff `interval * 2**failed_checks` overflows timedelta after ~40 failed checks (OverflowError, lease stuck, status frozen) — cap the exponent, test failed_checks=60. Low: a running check's invalid_grant can undo a reconnect (match token too); hard kill between save and commit can orphan a file (ADR note); MAILBOX_SINCE_DAYS reaches worker-mail but not backend (move to the anchor); every check lists all matching messages (ADR revisit trigger).
TAGS: V2:request-changes cats=correctness,convention,simplicity
Tags: item=FEAT-004 reviewer=code-reviewer V2:request-changes

## 2026-12-12 — FEAT-004 V2 test-auditor: approve
All 15 ACs mapped to tests; three mutation probes (daily limit >=, longest wait 2 h, lease CAS) each went red. Minor: AC2 codes share one parametrized test; restart/health relies on V3 and the live run.
TAGS: V2:approve cats=none
Tags: item=FEAT-004 reviewer=test-auditor V2:approve

## 2026-12-12 — FEAT-004 V2 fixes: every reviewer finding addressed
code-reviewer: backoff exponent capped at 16 doublings (test: 60 failed checks → 1 h, lease released); a reconnect clears a running check's lease so its invalid_grant cannot undo the new connection (test); MAILBOX_SINCE_DAYS moved to the shared mail anchor so API and worker agree, limits listed in .env.example; ADR-0021 notes the hard-kill orphan file and a revisit trigger for listing cost. security-reviewer: date window also enforced in code per message, old PDFs never downloaded (test with Gmail ignoring after:); unbalanced quotes refused in the filter (422 test); conflict no longer revokes the shared Google grant (ADR note, test updated); a non-unique IntegrityError in the callback logs the type only, revokes and ends `google`; at most 20 PDFs per message and parts without a size skipped (test). Full verify exit=0, VERIFY: PASS steps=9.
Tags: item=FEAT-004 event=v2-fixes V1:pass attempts=2

## 2026-12-12 — FEAT-004 V3 at f8c9a76: FLAKY only from BUG-001; app layers pass shuffled
v3.sh last lines: `VERIFY: FAIL step=hooks`, `VERIFY: PASS steps=9 mode=full shuffle=off`, `V3: FLAKY green in order, red when shuffled`. The red step is the hook self-tests (BUG-001), which stops the shuffled run before the app tests, so they were run shuffled per layer: backend `VERIFY: PASS steps=4 mode=quick shuffle=on layer=backend` (307 passed), frontend `VERIFY: PASS steps=4 mode=quick shuffle=on layer=frontend` (100 passed). Running stack rebuilt with the fixes, health 200. FEAT-004 stays in-review until BUG-001 is fixed (needs the human's yes to change the protected hook test).
Tags: item=FEAT-004 V3:flaky-bug-001 sha=f8c9a76

## 2026-12-12 — FEAT-004 V2 code-reviewer re-review: approve; two follow-ups done
Re-review of f8c9a76: own verify PASS (307 backend, 100 frontend); every earlier finding confirmed fixed. New lows: the 20-per-message cap counted accepted PDFs, not downloads → now counts downloads; the non-unique IntegrityError path had no test → test added (google redirect, one revoke, no address or traceback in logs). Notes only: reconnect may overlap a running check (one check backs off once, files cleaned); after: second-truncation edge is harmless. Full verify exit=0, VERIFY: PASS steps=9 (308 backend, 100 frontend).
TAGS: V2:approve cats=correctness,missing-test
Tags: item=FEAT-004 reviewer=code-reviewer V2:approve V1:pass attempts=2

## 2026-12-12 — Session end: FEAT-004 built and reviewed, waiting on BUG-001 and Google credentials
FEAT-004 done T1–T5 by four implementer agents (T1, then T4 ‖ T2 ‖ T3) and the orchestrator; V2 by four reviewers (all approve after one fix round); V3 blocked by BUG-001. Disk filled during worktree installs; build cache cleared. Lessons L-006 (worktree base, linked deps) and L-007 (case-only file names) added. HANDOFF updated.
Tags: event=session-end item=FEAT-004 lesson=L-006 lesson=L-007

## 2026-12-12 — FEAT-004: Gmail set-up guide for the human
Human saw "Email import is not configured." (checked without reading values: client ID, secret and key empty; redirect has its default) and asked for one file with what is needed and the steps 0 to 10. Added important/gmail-email-import-setup.md: requirements, Internal vs External, Google Cloud steps, key, .env, restart, connect, test, troubleshooting, key rotation.
Tags: item=FEAT-004 event=docs

## 2026-12-12 — Human: PDFs will later be stored in S3
Human: "later we will use s3 to store the PDF files", to be included in the upcoming reliability work. Today PDFs are on a Docker volume (ADR-0009, FileStorage in app/core/storage.py). To be planned with the whole-app data-loss and audit review (two review agents running): a storage interface with a local and an S3 backend; needs a new ADR superseding ADR-0009 and the human's yes on the S3 client dependency.
Tags: event=note topic=s3-storage

## 2026-12-12 — Triage: whole-app reliability and audit review → FEAT-005, BUG-007 to BUG-010
Human asked whether the DLQ is maintained, whether data can be lost unknowingly, and whether everything is audited, for the whole app, and that PDFs move to S3 later. Two read-only review agents; findings in loop/work/FEAT-005-reliability-audit-storage/review.md. Bugs (wrong today): BUG-007 billed cost lost on temporary failure / duplicate delivery; BUG-008 invoices stuck without reason (hard time limit acks, crash-loop dead-letter, DB error while failing); BUG-009 ambiguous upload commit deletes a saved invoice's PDF; BUG-010 Gmail mail outside the window or behind a failing message silently skipped. FEAT-005 (size L): backups, reconciler + DLQ consumer, health and alerts, log rotation, audit gaps (data access, tamper-proof table, lockouts/sign-outs, IP/user agent, imports, filters/export, retention), S3 storage.
Tags: event=triage items=FEAT-005,BUG-007,BUG-008,BUG-009,BUG-010

## 2026-12-12 — BUG-007 reproduced
Four tests in apps/backend/tests/modules/test_invoices.py fail for the right reason: retried unusable answers `assert (100, 42) == (300, 126)`; until the dead-letter queue `assert (None, None) == (500, 210)`; busy careful model `assert 8.8e-05 == 0.000176`; duplicate delivery `assert (100, 42) == (200, 84)`. FakeGemini gained a `meanwhile` hook to run a second delivery while the first waits for its answer. Decision/lesson check: same family as BUG-005 and BUG-006 (spend kept on failure, ADR-0019 keeps spend); no ADR is wrong, the temporary path was never given the spend.
Tags: event=reproduced item=BUG-007

## 2026-12-12 — BUG-007 fixed, V1
Root cause: TemporaryError had no spent; outdated deliveries returned without recording. Fix in errors.py, extraction.py, processing.py (Processor.keep), worker.py. Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (312 backend, 100 frontend). Commit 603196b.
Tags: V1:pass attempts=1 item=BUG-007

## 2026-12-12 — BUG-008 reproduced
Three tests fail for the right reason: `task_acks_on_failure_or_timeout` is True (a hard-limit kill is acknowledged and lost); stuck checking/extracting invoices stay `('checking', None)` after the scheduler runs; a malformed job is not dead-lettered (`queue.dead == 0`). Decision check: ADR-0008 (queues) chose late acks and the delivery limit but not what happens to an invoice whose job is lost; fix adds a sweep, recorded as ADR-0022.
Tags: event=reproduced item=BUG-008

## 2026-12-12 — ADR-0022 accepted (confidence: Medium, depth: Quick check)
Stopped invoices are failed by a sweep in the scheduler loop; killed jobs are dead-lettered (task_acks_on_failure_or_timeout=False); limits 300/330 s; LOST_IN_WORK 35 min. For BUG-008.
Tags: event=adr adr=ADR-0022 item=BUG-008

## 2026-12-12 — BUG-008 fixed, V1
Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (315 backend, 100 frontend). Commit 586af9b.
Tags: V1:pass attempts=2 item=BUG-008

## 2026-12-12 — BUG-007 V2 round 1: code-reviewer request-changes, fixed
Reviewer: VERIFY: PASS steps=9 at 603196b; regression guard proven (4 tests red without the source fix: (100, 42) != (300, 126), (None, None) != (500, 210), 8.8e-05 != 0.000176, (100, 42) != (200, 84)). Findings: keep() error escapes the task (medium), late duplicate overwrites model (low), outdated-fail path untested (low). Two new tests red first ('extracting' == 'done'; 'gemini-4-hydrogen' == 'gemini-3.1-flash-lite'), then fixed. Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (318 backend, 100 frontend).
TAGS: V2:request-changes cats=error-handling,correctness,missing-test regression-guard:proven
Tags: V1:pass attempts=1 item=BUG-007

## 2026-12-12 — BUG-007 V2 round 2: approve
Reviewer verify: VERIFY: PASS steps=9 mode=full shuffle=off (318 backend, 100 frontend) at c2f3a0c. Regression guard proven: 'extracting' == 'done' and 'gemini-4-hydrogen' == 'gemini-3.1-flash-lite' without the source. One low: the temporary-error path names the model only when none is named; to be passed latest=True (follow-up commit).
TAGS: V2:approve cats=correctness regression-guard:proven
Tags: V2:approve item=BUG-007

## 2026-12-12 — BUG-009 reproduced
Three tests red for the right reason: upload whose commit raises after saving → file gone (`exists()` False); storage fsyncs the file but not the folder (`[False] == [False, True]`) and leaves `.part`; Gmail import whose session errors after commit → files `[]`. Decision check: ADR-0009 (files before the row) and ADR-0021 (remove files of a failed transaction) assumed a commit error means nothing was saved; that is not so for an error after COMMIT was sent.
Tags: event=reproduced item=BUG-009

## 2026-12-12 — BUG-009 fixed, V1
Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (321 backend, 100 frontend). Commit 4f13adf.
Tags: V1:pass attempts=3 item=BUG-009

## 2026-12-12 — BUG-009 V2: code-reviewer approve, security-reviewer approve
Code reviewer: VERIFY: PASS steps=9 mode=full shuffle=off (321 backend, 100 frontend); regression guard proven (3 tests red without the source). Lows: a fresh read may run before a just-sent COMMIT is visible (accepted, noted); no upload test that a file is deleted when nothing was saved (to add); skip the query when nothing was saved (to do). Security: no user-controlled path, logs carry types only, orphans never served, auth unchanged.
TAGS: V2:approve cats=correctness,missing-test,simplicity regression-guard:proven
TAGS: V2:approve cats=none
Tags: V2:approve item=BUG-009

## 2026-12-12 — BUG-008 V2 round 1: request-changes; redesigned (ADR-0023 supersedes ADR-0022)
Reviewer: VERIFY: PASS at c2f3a0c; regression guard proven for all three tests. HIGH: time sweep fails invoices waiting in a backlog. MEDIUM: a hard-limit kill is requeued up to the delivery limit, not dead-lettered at once. Redesign: the scheduler drains invoice.dead and fails only invoices whose dead-lettered job is still current; LOST_IN_WORK back to 20 min. New tests red first (sweep failed the waiting invoices; run_once had no dead_letters). Live: rebuilt stack, scheduler drained the one real dead letter (an old attempt of a done invoice): invoice.dead 0, nothing failed, ready 200. Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (323 backend, 100 frontend).
TAGS: V2:request-changes cats=correctness,adr-violation,weak-test regression-guard:proven
Tags: V1:pass attempts=4 item=BUG-008

## 2026-12-12 — ADR-0023 accepted (confidence: Medium, depth: Quick check)
The scheduler drains the dead-letter queue and fails the invoices of jobs RabbitMQ gave up on; supersedes ADR-0022.
Tags: event=adr adr=ADR-0023 item=BUG-008

## 2026-12-12 — BUG-007 round-2 low fixed, V1
keep(latest=True) from the worker's temporary path; new test red first ('gemini-4-hydrogen' == 'gemini-3.1-flash-lite'). Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (324 backend, 100 frontend).
Tags: V1:pass attempts=2 item=BUG-007

## 2026-12-12 — BUG-009 V2 lows addressed, V1
Upload test for a truly failed commit (no row, no file); importer skips the check when nothing was saved; the COMMIT-visibility window accepted and noted. Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (325 backend, 100 frontend).
Tags: V1:pass attempts=1 item=BUG-009

## 2026-12-12 — BUG-010 reproduced and fixed, V1
Red first for the right reasons: query after:<window> instead of after:<since>; mail missed 45 days ago `(0, 0) == (1, 0)`; cut-short listing imported 3 with no warning; a 404 message ended the check `(0, 0) == (1, 1)`. Two existing test cases that asserted the buggy behaviour were changed (the window clamp, a refused message failing the check). Fix in importer.py and gmail.py (Listing.complete). Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (328 backend, 100 frontend).
Tags: V1:pass attempts=2 item=BUG-010

## 2026-12-12 — BUG-008 V2 round 2: approve; follow-up reviews of BUG-007 (request-changes) and BUG-009 (approve)
BUG-008: reviewer VERIFY: PASS (325 backend, 100 frontend); regression guard proven (['failed', 'failed'] == ['checking', 'extracting'] without the fix). Lows: database outage and quorum delivery limit on invoice.dead; status vs step wording; no unit test of the message reader; pass accept=json. BUG-009 follow-up approved. BUG-007 follow-up: latest=True relabels the model when a late duplicate fails temporarily; needs the attempt and status check. Reviewer's first full run had one frontend timing failure (Admin.test.tsx:108, untouched file), passed on rerun: watch for recurrence.
TAGS: V2:approve cats=error-handling,correctness,missing-test,convention regression-guard:proven
TAGS: V2:approve cats=none
TAGS: V2:request-changes cats=correctness,missing-test
Tags: V2:approve item=BUG-008

## 2026-12-12 — BUG-007 follow-up review fixed, V1
keep(job, ...) names the model only for the current attempt still in progress; new test red first. Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (329 backend, 100 frontend).
Tags: V1:pass attempts=1 item=BUG-007

## 2026-12-12 — BUG-008 round-2 lows addressed, V1
Database asked before taking letters; step-specific waiting statuses; protocol-2 reader test; accept json only. Two tests red first (['read'] == []; a dead check failed an extracting invoice). Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (332 backend, 100 frontend).
Tags: V1:pass attempts=1 item=BUG-008

## 2026-12-12 — BUG-007 and BUG-008 follow-ups: approve
Reviewer: VERIFY: PASS steps=9 mode=full shuffle=off (332 backend, 100 frontend); regression guards proven (BUG-007 model relabel; BUG-008 'failed' == 'extracting' and ['read'] == []). Remaining lows on BUG-008 (a duplicate check letter while extract is queued; the accept=json path untested) are optional and noted.
TAGS: V2:approve cats=none
TAGS: V2:approve cats=correctness,weak-test
Tags: V2:approve item=BUG-007
Tags: V2:approve item=BUG-008

## 2026-12-12 — BUG-010 V2 round 1: code-reviewer request-changes, security-reviewer approve; fixed
Code reviewer: VERIFY: PASS (332 backend); regression guard proven (5 tests red without the fix). HIGH: unbounded listing without the window; HIGH: plain refusals (quota/policy 403) skipped per message. MEDIUM: attachment errors drop sibling PDFs; an unreadable body blocks newer mail. Security: approve, same 403 low. Fixed: cutoff slides with the newest seen mail (no migration); only 404 skips a message; per-attachment 404/unreadable skips that PDF only. Four tests red first. Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (338 backend, 100 frontend).
TAGS: V2:request-changes cats=correctness,adr-violation,error-handling,missing-test,convention regression-guard:proven
TAGS: V2:approve cats=security
Tags: V1:pass attempts=3 item=BUG-010

## 2026-12-12 — BUG-010 V2 round 2: request-changes; fixed
Reviewer: VERIFY: PASS steps=9 mode=full (338 backend, 100 frontend); regression guard proven (4 tests red without the round-1 fix). MEDIUM: a seen message dated in the future stalls the connector silently. Fixed by capping the newest seen date at now (test red first); added the unreadable-attachment test; documented the late-matching limit. Full verify: VERIFY: PASS steps=9 mode=full shuffle=off (342 backend, 100 frontend).
TAGS: V2:request-changes cats=correctness,missing-test regression-guard:proven
Tags: V1:pass attempts=1 item=BUG-010

## 2026-12-12 — BUG-010 V2 round 3: approve
Reviewer: VERIFY: PASS steps=9 mode=full shuffle=off (342 backend, 100 frontend); regression guard proven (future-date test red without the cap: after:2109853087 vs after:1796480287). Nit fixed: the guide says "already checked" (the cutoff uses every seen message). V3 on efcea42: VERIFY: FAIL step=hooks / VERIFY: PASS steps=9 mode=full shuffle=off / V3: FLAKY — BUG-001 only; cannot close until BUG-001 is fixed.
TAGS: V2:approve cats=convention regression-guard:proven
Tags: V2:approve item=BUG-010

## 2026-12-12 — BUG-001 fixed (human agreed: "yes")
Reproduced: VERIFY_SHUFFLE=1 test_hooks.py → HOOKS: FAIL failures=3 (test projects expected shuffle=off). Cause: sh() passed the outer VERIFY_SHUFFLE to the test projects. Fix: sh() drops VERIFY_SHUFFLE unless a test sets it. Shuffled and unshuffled: HOOKS: PASS failures=0. Full verify: VERIFY: PASS steps=9 mode=full shuffle=off.
Tags: V1:pass attempts=1 item=BUG-001

## 2026-12-12 — FEAT-005 split into FEAT-005..FEAT-009 (human: "yes")
The spec critic found FEAT-005 too large: six subsystems, 21 ACs, seven ADRs, a dependency and migrations. The human agreed to split it. FEAT-005 keeps backups, restore and log rotation. FEAT-006 covers stuck-invoice recovery, Needs attention and worker health. FEAT-007 is the audit trail. FEAT-008 is Gmail skip reasons. FEAT-009 is S3 storage. The review findings stay in FEAT-005's review.md. The earlier `approve FEAT-005` was recorded against the empty template and authorizes nothing.
Tags: size=M item=FEAT-005
Tags: size=M item=FEAT-006
Tags: size=L item=FEAT-007
Tags: size=S item=FEAT-008
Tags: size=L item=FEAT-009

## 2026-12-12 — BUG-001 V2: approve
Reviewer: VERIFY: PASS steps=9 mode=full shuffle=off (342 backend, 100 frontend); shuffled hooks HOOKS: PASS failures=0. Regression guard proven: the pre-fix file under VERIFY_SHUFFLE=1 gives HOOKS: FAIL failures=3 (the three reported tests). Nit fixed in report.md. V3 on 9dda9b9: V3: PASS sha=9dda9b9 counts=0 test,100 passed,15 passed,342 passed.
TAGS: V2:approve cats=convention regression-guard:proven
Tags: V2:approve item=BUG-001

## 2026-12-12 — BUG-001 closed: done
The hook tests no longer inherit the outer verify_shuffle. V2 approved (see earlier entries; regression guard proven). V3 on HEAD:
VERIFY: PASS steps=9 mode=full shuffle=off
VERIFY: PASS steps=9 mode=full shuffle=on
V3: PASS sha=4ced713 counts=0 test,100 passed,15 passed,342 passed
Tags: V2:approve V3:pass sha=4ced713 regression-guard:proven

## 2026-12-12 — BUG-007 closed: done
Every billed read is counted, through retries, duplicates and the dead-letter queue. V2 approved (see earlier entries; regression guard proven). V3 on HEAD:
VERIFY: PASS steps=9 mode=full shuffle=off
VERIFY: PASS steps=9 mode=full shuffle=on
V3: PASS sha=4ced713 counts=0 test,100 passed,15 passed,342 passed
Tags: V2:approve V3:pass sha=4ced713 regression-guard:proven

## 2026-12-12 — BUG-008 closed: done
Dead-lettered jobs fail their invoice with a reason; killed jobs are requeued. V2 approved (see earlier entries; regression guard proven). V3 on HEAD:
VERIFY: PASS steps=9 mode=full shuffle=off
VERIFY: PASS steps=9 mode=full shuffle=on
V3: PASS sha=4ced713 counts=0 test,100 passed,15 passed,342 passed
Tags: V2:approve V3:pass sha=4ced713 regression-guard:proven

## 2026-12-12 — BUG-009 closed: done
An upload or import whose commit fails after saving keeps its file. V2 approved (see earlier entries; regression guard proven). V3 on HEAD:
VERIFY: PASS steps=9 mode=full shuffle=off
VERIFY: PASS steps=9 mode=full shuffle=on
V3: PASS sha=4ced713 counts=0 test,100 passed,15 passed,342 passed
Tags: V2:approve V3:pass sha=4ced713 regression-guard:proven

## 2026-12-12 — BUG-010 closed: done
Gmail mail is never skipped silently; the cutoff slides with seen mail. V2 approved (see earlier entries; regression guard proven). V3 on HEAD:
VERIFY: PASS steps=9 mode=full shuffle=off
VERIFY: PASS steps=9 mode=full shuffle=on
V3: PASS sha=4ced713 counts=0 test,100 passed,15 passed,342 passed
Tags: V2:approve V3:pass sha=4ced713 regression-guard:proven

## 2026-12-12 — FEAT-005 planned (awaiting the human's approve)
Planner wrote plan.md, tasks.md (T1-T6 in 4 waves; T2, T4 and T5 in parallel) and the ADR-0024 draft (nightly pg_dump on a volume; Confidence Medium, Judgment call; amends ADR-0019 for backup pruning). No new dependency and no migration. Open decisions Q1-Q4 are put to the human with the plan.
Tags: item=FEAT-005

## 2026-12-12 — FEAT-005 plan approved; ADR-0024 accepted
The human typed `approve FEAT-005` (plan 1030e1871d79). Status: planned. ADR-0024 (nightly pg_dump backups on a volume; amends ADR-0019 for backup pruning) accepted (confidence: Medium, depth: Judgment call). Active item: FEAT-005.
Tags: item=FEAT-005 adr=0024

## 2026-12-12 — FEAT-005 T1 done: backup layer, image, harness, nightly backup
apps/backup/ (lib.sh, backup.sh, healthcheck.sh, Dockerfile on postgres:18-alpine), pytest harness against compose.test.yaml, and verify.sh steps backup-syntax/lint/format/test (the human allowed the scripts/ edit). 9 tests cover backup content, manifest, 0700/0600, dump and file failures (one line, nothing left, earlier backups untouched), the lock, config refusal and the 26 h healthcheck. Full verify: VERIFY: PASS steps=13 mode=full shuffle=off (342 backend, 9 backup, 100 frontend).
Tags: V1:pass attempts=1 item=FEAT-005

## 2026-12-12 — FEAT-010 opened
Invoice review: click a value on the PDF for an edit popup, click a field to highlight it on the PDF, edit on the right panel, draw a box to add a field. Result stored as JSONB {metadata, prediction, moderated}: prediction is the full AI result and never changes; moderated is a full copy that edits change (is_editable / is_edited per field). Metadata: PDF name, total pages and more. Extraction writes the page of every value. Size L: cross-layer, changes the stored result format (migration) and the answer format of ADR-0016/ADR-0020. Overlaps FEAT-007 (before/after of edits).
Tags: item=FEAT-010 size=L

## 2026-12-12 — FEAT-010 spec drafted; spec-critic folded in
Spec draft with AC1-AC20 and Q1-Q9. spec-critic (needs-work) found: retry can't touch a done invoice (AC20 says retry is unchanged; Q4 asks about a re-read), no exports exist (AC12 names the real readers), line-item shape `{page, values}`, concurrency through `version` + row lock (AC7), PATCH limits (AC8), search rebuilt from moderated (AC10), `apply_edit` changes for FEAT-007 (AC11), migration detection, batches and downgrade (AC13), text-match and box-word rules (AC14, AC18). Awaiting the human's answers before spec approval.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 human answers folded in; BUG-011 opened
The human answered: Q1 anything editable (cells, rows, columns, fields); Q2 client users and admins, with an audit (edit history table now, AC11); Q3 make scans work, research a library (local OCR, AC21; stack-researcher running); Q4 yes to "Read again" on done invoices (AC20; Q4b open on whether edits are kept); Q5 all editable; Q6 "most of values you miss" → split out as BUG-011. New rule from the human: minimise LLM cost, do in code whatever code can do. So pages come from matching in code (AC3), not from the model, and Q7 is dropped. Still open: Q4b, Q8, Q9 (each has a proposed default).
Tags: item=FEAT-010

## 2026-12-12 — BUG-011 opened
Extraction misses most printed values beyond the required fields (the human). Our parser keeps every line, so the loss is most likely in the first model's answer (flash-lite, minimal thinking) or in escalation checks that never notice missing extras. Needs sample invoices and a recorded raw answer to reproduce. Fix must keep LLM cost down (the human's rule).
Tags: item=BUG-011 size=M

## 2026-12-12 — FEAT-010 OCR research back
stack-researcher recommends a code-first hybrid: pypdf detects pages with no text, then OCRmyPDF 17.15.1 with Tesseract 5 OCRs only those pages, adding an invisible text layer, and our code finds each value's page and box. Zero extra LLM tokens. Confidence Medium (thin benchmarks; measure on the human's samples). Gemini box_2d rejected as a fallback (tokens, image-only input). Folded into AC21 and Q10 (dependency approval) and Q11 (languages).
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 specced
The human replied "do it" to the open questions: Q4b keep edits by key on Read again, Q8 old AI value stays searchable, Q9 downgrade may lose edits, Q10 yes to the OCRmyPDF + Tesseract dependency. Q11: English only (no language named). Sample invoices for BUG-011 are not given yet, so FEAT-010 OCR tests use generated fixture PDFs. Status: specced. Next: planner.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 plan approved; ADR-0025 and ADR-0026 accepted
The human typed `approve FEAT-010` (plan f71d3245843f). An earlier record of the same plan at 21:19 was made by the hook from the planner's report, which contained the words "approve FEAT-010", not by the human. It was flagged to the human, who then typed the approval. The human approved the plan as written, so the planner's notes stand: the client sees the Read again cost, editors' names are shown to clients, a value on several pages gets page null, AI row edits are replaced on Read again (kept in history), limits of 1,000 lines and 100 columns, and done requires a result instead of done equalling has-result. ADR-0025 (stored result v3, versioned PATCH, edit history; amends ADR-0016; Medium, Judgment call) and ADR-0026 (pages and OCR in code, OCRmyPDF + Tesseract; Medium, Quick check) accepted. Status: planned. Active item: FEAT-010 (FEAT-005 stays in-progress).
Tags: item=FEAT-010 adr=0025 adr=0026

## 2026-12-12 — FEAT-010 wave 1 started
Status: in-progress. Implementers spawned in worktrees: T1 (backend foundation: v3 stored shape, readers of both shapes, edit history table, migration 0007, ocrmypdf dependency) and T2 (frontend v3 types, findValue helpers, edit hook, mock API, v3 readers).
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T2 done: frontend v3 contract, matching helpers, edit hook, mock API
Implementer merged at 402a5ef (fast-forward). Verify on main after the merge: VERIFY: PASS steps=13 mode=full shuffle=off. Deviations: `Invoice.cost_usd` optional (shared fixture `src/test/app.tsx` owned by no task); `visible()` adds a stored row `index` for row ops; only 409 shows a toast. Lesson candidate: shared test fixtures belong to no task, so a new required field on a shared type forces an optional field or an edit outside the task's files.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 T5 and T6 started early
T5 (PDF highlights, popup editor, add-field drawing) and T6 (right-panel field and line-item editing) depend only on T2, which is done, so they were spawned as implementers in worktrees while T1 still runs. Their files are disjoint from T1's and from each other's. The human asked for the click popup.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T6 done: right-panel field and line-item editing
Implementer commit 1715e66, merged into main. Verify on main after the merge: VERIFY: PASS steps=13 mode=full shuffle=off. Deviations: FieldList takes `prediction` for the "Edited" tooltip; `onSave` returns a Promise (T7 passes `mutateAsync`); the layout check at 1280x680 moves to T7 (nothing renders the new props yet). Lesson candidate: a Radix DropdownMenu item that opens a Dialog loses focus return; open the dialog from `onCloseAutoFocus`.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 T5 done: PDF highlights, popup editor, add-field drawing
Implementer commit 03e8c13, merged (merge commit message given the FEAT-010 ID). Full verify after the merge is running. Deviations: ScanTable takes `fields` (oxlint only-export-components keeps the box rule inside Highlights.tsx); FieldEditor works out its own box; new theme roles `--color-highlight` and `--color-highlight-edge`, the same in both modes because the paper stays white; screenshots move to T7. Lesson candidates: a .tsx component file cannot export helpers (oxlint); the `react/refs` rule forbids `ref.current =` during render.
Tags: item=FEAT-010
Verify on main after the T5 merge (on top of T6): VERIFY: PASS steps=13 mode=full shuffle=off.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 T1 done: backend foundation
Implementer commit ff35951, merged into main (merge commit named with FEAT-010). Verify on main after the merge: VERIFY: PASS steps=13 mode=full shuffle=off. Covered: the v3 stored shape and `read_stored` for both shapes, `merge_reread`, `search_text`, the `invoice_edits` table, the relaxed done constraint, `restart()` keeping the result, text-copy storage, and migration 0007 (tested on 1,203 rows, idempotent, with downgrade). Added `ocrmypdf>=17.15,<18` (approved, Q10); the re-lock only adds lines, and the lock was installed into the shared .venv. Deviations: the worker still writes the old shape until T3 (the API converts it); `Located` lives in stored.py.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 T7 done; live look on the mock
T7 (implementer commit 19718af) merged; full verify after the merge is running. Live on the mock dev server from the main checkout at 1440 wide: highlight boxes show, clicking the Invoice number box opens the popup, Save updates the right panel with the "Edited" mark, and History shows "INV-10482 → INV-10482-A, Priya Raman, just now". Finding for T9/V2: dates are not found on the page when the AI writes them in another format ("2026-11-28" against the printed "28 November 2026"), so date fields show "Not found on the page". The matcher needs date (and probably amount) normalisation, in both findValue.ts and pages.py. Other T7 notes for T9: the heading time after Read again counts from created_at ("read in 19 minutes"); the api-contract should say the admin read-again answer lacks admin fields.
Tags: item=FEAT-010
Verify on main after the T7 merge: VERIFY: PASS steps=13 mode=full shuffle=off.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 T3 done: page finding and OCR in the workers
Implementer commit 5d58c16, merged into main. Verify on main after the merge: VERIFY: PASS steps=13 mode=full shuffle=off. The worker writes v3 through fresh_result/merge_reread; pages come from pypdf text and an OCR text copy (<id>.ocr.pdf) made only for scanned pages; OCR failure leaves pages null. Measured: tesseract 5.5.0, 2.5 s for one scanned page including container start, OCR image +238 MB (ADR-0026 within limits). Deviations: Dockerfile stages runtime/ocr/app so apt stays cached; Processor ocr optional; the real-OCR test runs in every backend run (needs a built image; first build needs network), to be weighed in V2. Not done yet: the real stack with the ocr worker (L-001), which goes to T9.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 T4 done: edit API, edit history, Read again endpoints
Implementer commit f078fa1, merged into main. Verify on main after the merge: VERIFY: PASS steps=13 mode=full shuffle=off. PATCH result (lock, version 409, 422 with fixed texts, history rows and audit in the same transaction), GET edits (cursor), POST read-again (202) on both portals; 47 unit and 21 API tests, including two concurrent PATCHes. Deviations: page and box changes get their own history rows; a renamed label counts as edited; add_row is stricter than the mock; 422 texts add a reason. For T9: the read-again history row holds the whole prediction in `before`, so the History tab must not print it raw. Lesson candidates: a test that holds a row lock needs try/finally or the TRUNCATE at teardown hangs the suite; pydantic discriminator and dict-key errors echo input.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 T9 part 1: docs
api-contract.md (FEAT-003) has the v3 result types, EditOp, InvoiceEdit, PATCH result, GET edits, POST read-again, cost_usd on the client and the OCR copy behind /file. STACK.md has the OCR line (OCRmyPDF 17.15 + Tesseract 5.5, worker-intake only, the <id>.ocr.pdf copy, PAPERPILOT_OCR_LANGUAGES and PAPERPILOT_OCR_TIMEOUT_SECONDS). The registry row was already in-progress but uncommitted. Live checks wait for the human (migration on local data, real Gemini read).
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T8 done: Read again end to end
Implementer commit 044a457, merged into main as 76fca1e. Verify on main after the merge: VERIFY: PASS steps=13 mode=full shuffle=off (backend 456, backup 9, frontend 181). Two tests: merge into a new read (edits, user field, column, row kept; AI rows and unedited fields from the new read; version +1; cost and tokens of both reads; PATCH 409 while queued and while reading), and a failed re-read keeping the result, then Try again merging. File changed outside the task: apps/backend/app/modules/invoices/stored.py, a fix the test proved. merge_reread copied user-column values by position over all old rows, so a user row above the AI rows gave its value to the first new AI row. It now copies only from the old AI rows (plan note 9). Lesson candidate: test_stored had no case with a user row before AI rows.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 plan changed: dates in their printed forms (AC22, T10)
The human typed `approve FEAT-010` in answer to "A (add date matching to FEAT-010) or B (follow-up)". The hook recorded it against the plan as it then read (f71d3245843f), which did not yet hold the change, so it is read as choosing A. Added AC22 to spec.md, a "Change after the first approval" section to plan.md (value variants for dates in pages.py and findValue.ts, shared vectors, no dependency, no ADR: it refines ADR-0026 matching) and T10 to tasks.md (sequential, before T9). Changing plan.md voids the earlier approval, so the human must approve again before T10 touches apps/. Live checks (migration 0007 on the local DB, one real Gemini read) are still unanswered.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 crash found by the human; T11 added to the plan
The human reported that clicking a field in the right panel shows "This page could not be shown". Reproduced on the mock at 1440 wide: the first click works, and the second click throws `TypeError: destroy is not a function` in <Highlights>. Cause: Highlights.tsx:39 has an expression-body useEffect that returns scrollIntoView's Promise (current Chrome) as the clean-up. Missed by V1 because happy-dom's scrollIntoView returns undefined. Added T11 (failing test with a Promise-returning stub, then a block-body effect) to tasks.md and plan.md together with T10. The plan awaits the human's approval again.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 changed plan approved (T10, T11)
The human typed `approve FEAT-010` (plan 6fd9aaf7a1aa), which covers AC22/T10 (dates in their printed forms) and T11 (the crash on a second field click). Status stays in-progress. Next: T11 (failing test first), then T10, then T9.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 plan change: focus on a chosen field (AC23, T12)
The human asked that choosing a field finds its box and scrolls to that part of the PDF, for digital and scanned PDFs alike. At the fit zoom the page is about 180 px wide, so the existing scrollIntoView does nothing visible. Added AC23 and T12: zoom to step 2 at least and centre the box, smoothly unless reduced motion is set. Scans work through the OCR text copy (ADR-0026); no dependency. This changes plan.md, so the approval of 6fd9aaf7a1aa is void and the human must approve again before T12 (and any further apps/ edit). T11 test and fix are already written under the earlier approval; its full verify is running.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T11 done: no crash on a second field click
The test in Highlights.test.tsx stubs scrollIntoView to return a Promise. It failed before the fix (the second selection threw AggregateError, from React's destroy-is-not-a-function) and passes after it: a block-body effect in Highlights.tsx. Written under the approval of plan 6fd9aaf7a1aa, before T12 changed the plan. Searched src/ for other expression-body effects: Plane.tsx and PaperScene.tsx:92 return clean-up functions (fine); PaperScene.tsx:130 returns invalidate() (void today, older code outside FEAT-010, left as is). Verify: VERIFY: PASS steps=13 mode=full shuffle=off (frontend 182). Lesson candidate: an effect never uses an expression body; a lint rule could enforce it.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 plan with T12 approved
The human typed `approve FEAT-010` (plan 1d4ce8cb94af): AC22/T10, AC23/T12, T11. Next: T12, then T10, then T9.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T12 built: choosing a field zooms to its box and centres it
ScanTable has a `focus` prop and `useZoom().focus(box, paper)`: zoom to step 2 at least, then after layout scrollTo the box centre (smooth unless reduced motion). InvoicePage sends the same box the highlights use. Tests: 3 in ScanTable.test.tsx (zoom and centre with computed offsets, refocus, no box, reduced motion) and AC23 checks added to the AC16 page test. Live on the mock: choosing VAT gave 200% and the VAT box in view, with no console errors. Found live: "Total due: GBP 19,350.00" is not found on the page, because currency codes (GBP, INR, USD, Rs) are not stripped. AC22 wrongly said amounts need nothing new. Put to the human as a change to T10 before T10 starts. Full verify is running.
Tags: item=FEAT-010
Verify after T12: VERIFY: PASS steps=13 mode=full shuffle=off (frontend 185).
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 plan change: open the popup on a field choice (AC24, T13); currency codes in T10
The human: "on click scroll and open pop-up". Added AC24 and T13: after the focus of T12, the edit popup opens at the field's box (or its row when there is no box), once the scroll settles (scrollend or 500 ms). The row's Edit button keeps in-place editing. Also corrected AC22 and T10: amounts with a currency code or sign (GBP, INR, USD, EUR, Rs, Rs., ₹, $, €, £) match without it, from the live finding on "Total due: GBP 19,350.00". This changes plan.md, so the approval of 1d4ce8cb94af is void until the human approves again.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 plan with T13 approved
The human typed `approve FEAT-010` (plan 0fb825657ba0). Next: T13, then T10 (dates and currency codes), then T9.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T13 built: choosing a field opens its popup after the scroll
Highlights boxes carry data-field-key; ScanTable calls onFocused when the scroll ends (scrollend) or after 500 ms; InvoicePage.select(key, row) focuses, then opens FieldEditor at the box (or at the row when there is no box or no page); FieldList passes the row, and Edit still edits in place. Departure from the plan: FieldEditor.tsx (not in T13's files; the plan said it stays as it is) got an optional `returnFocus`, because with the box as anchor its focus return went to the box, not the row. Tests: the AC16/AC23/AC24 page test (popup after the settle, Escape back to the row, no-page field at the row, Enter), the Edit-in-place test, the FieldList onSelect row test, and the ScanTable settle test (scrollend once, 500 ms fallback). Live on the mock: choosing Net total gave 200%, the box in view and the popup beside it, with no console errors. Full verify is running.
Tags: item=FEAT-010
Verify after T13: VERIFY: PASS steps=13 mode=full shuffle=off.
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 T10 done: dates and priced amounts found on the page
pages.py value_variants and findValue.ts valueVariants give the same needles, in the same order, for the date forms of AC22, and for an amount without its currency code or sign. Their output was compared by script for 7 values and is identical. The currency is stripped only when a number is left: the first version turned "Kaveri Traders" into "kaveritrade", which a test caught. findBox now extends a box over a ".00" that follows the match. The existing test "places a match inside one run" pinned the box without ".00" and was updated on purpose. Tests: shared AC22 vectors in both suites, a digital PDF with dates and "GBP" located by page, and boxes for "28 Nov 2026" and "GBP 19,350.00". Live on the mock: Invoice date, Due date and Total due are now highlighted. Verify: VERIFY: PASS steps=13 mode=full shuffle=off (frontend 199).
Tags: V1:pass attempts=2 item=FEAT-010

## 2026-12-12 — FEAT-010 plan change: a larger PDF (AC25, T14)
The human, with a screenshot: the PDF is too small (about 260 px wide at 1440x900) and values were not highlighted. Highlights are fixed by T10. Added AC25 and T14: PDF column 3fr/2fr on a done invoice, page fitted to the width with vertical scroll, and a compact progress track ("Read in N seconds" plus Details). Targets: page at least 600 px wide at 1440x900 and 480 px at 1280x680. This changes plan.md; the approval of 0fb825657ba0 is void until the human approves again.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 plan with T14 approved
The human typed `approve FEAT-010` (plan c17f03311ec3). Next: T14, then T9.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T14 done: a larger PDF on a finished invoice
A done invoice uses a 3fr/2fr grid. ScanTable fitTo="width" fits the page to 96% of the column width and scrolls it vertically at 100%; a chosen field zooms to 150% (step 1) instead of 200%, because the page is already large. StageTrack compact shows "Read in N seconds" plus a Details toggle (aria-expanded/controls). The panel padding drops from sm:p-7 to sm:p-4 on a done invoice; the plan does not name it, and it is needed to reach the 600 px target (589 px before). Tests: StageTrack compact and while-reading, ScanTable width fit and 150% focus, admin 480/720 px and Details, page 150%. Two existing tests pinned the old sizes (430/645 px and 200%) and were updated on purpose. Live on the mock: page 611 px wide at 1440 and 520 px at 1280, no sideways overflow, light and dark checked, choosing Supplier gives 150% with the box in view and the popup beside it, no console errors. Screenshots: screenshot-1797098268338-11, -12, -13, -14. Verify: VERIFY: PASS steps=13 mode=full shuffle=off (frontend 202).
Tags: V1:pass attempts=2 item=FEAT-010

## 2026-12-12 — FEAT-010 T9: the human said yes to migration 0007 on the local DB and one real Gemini read
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 plan change: the whole page and one row of tools (AC25 changed, T15)
The human, with a screenshot of the page cut off at 100%: "show PDF full and make tools in bottom in line". The fit-to-width part of T14 is replaced: the fit shows the whole page, as large as width and height allow, and Add field, zoom, open and "Read in N seconds · Details" share one row. This changes plan.md; the approval of c17f03311ec3 is void until the human approves again.
T9 live so far (yes given): migration 0007 applied (alembic 0007), all services healthy, /health/ready 200, tesseract 5.5.0 in worker-intake. Real OCR on a generated scanned invoice: page 1 was scanned, the text layer was made in 4.0 s, and no page was scanned afterwards. Creating a separate test client account was refused by the auto-mode check, so the real Gemini read waits for the human to sign in.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 plan with T15 approved
The human typed `approve FEAT-010` (plan f8350184d9f6). Real OCR output located all 6 checked values on page 1 (invoice number, both dates, net total, "GBP 16,362.00", supplier).
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T15 done: the whole page and one row of tools
ScanTable: the fit is the whole page, min(width x 0.96, height / ratio), and fitTo is removed. A chosen field zooms to 200% again. On a done invoice, Add field, zoom, open and the compact read line ("Read in N seconds" plus a Details chevron) share one wrapping row; the full track opens under it (basis-full) or stays in its own place while the invoice is read. Two departures from the plan, both to fit the row and the screen: Details became an icon button (aria-label and title "Details"), because the 542 px row at 1280 had 178 px left for about 203 px; and the client PDF panel minimum went from 36rem to 30rem. Live on the mock (this Chrome window is 1280x537 and would not resize): page 271x383 shown whole, every tool at one top (512), no sideways overflow, no console errors. Screenshots: screenshot-1797099077402-17, screenshot-1797099091545-19. Verify: VERIFY: PASS steps=13 mode=full shuffle=off (frontend 202).
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-12 — FEAT-010 plan change: line-item cells linked to the PDF (AC26, T16)
The human: "Line items not scroll and pop-up open". Line-item cells only edited in place. Added AC26 and T16: choosing a cell turns to the row page, zooms to 200%, centres the value found on the row line (findInRow, in the browser), highlights it, then opens a popup that saves with set_cell. Frontend only, using the existing edit ops. This changes plan.md; the approval of f8350184d9f6 is void until the human approves again.
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 plan with T16 approved
The human typed `approve FEAT-010` (plan 485797911d29).
Tags: item=FEAT-010

## 2026-12-12 — FEAT-010 T16 done: line-item cells linked to the PDF
findValue.findInRow finds a cell on the line of the row's first printed other value, and falls back to the first match on the page. LineItems.onChoose: a chosen cell calls it instead of opening the in-place editor. Review.chooseCell turns to the row page, finds the box, sets focus (200%), and opens a FieldEditor cell popup after the settle (or at once at the cell with no box). The popup saves set_cell by the stored row; Escape returns the focus to the cell; a box click on the chosen cell opens it again. One departure from the plan: Highlights is unchanged (no `extra` prop). The chosen cell is passed to it as one more value, with key `cell:<row>:<column>` and its found box, which gives the same outline and data-field-key, so Highlights.tsx and its test are untouched. Tests: findInRow (row line, skipping values that are not printed, fallback, null), LineItems onChoose with the stored row and an empty cell, FieldEditor cell mode (title, page, set_cell, empty means null, not found), InvoicePage (the decoy "45" above the row is passed over, 200%, popup after the settle, Escape back to the cell, set_cell row 1 past a removed row, and a value not on the page opening at once at 100%). Live on the mock: choosing Qty line 2 gave 200%, the row's "45" outlined, and the popup "Qty, line 2 / Page 1", with no console errors (screenshot-1797099718285-21). Verify: VERIFY: PASS steps=13 mode=full shuffle=off (frontend 209).
Tags: V1:pass attempts=1 item=FEAT-010

## 2026-12-13 — FEAT-011 — opened: table from a drawn area
The human, with a screenshot of a box drawn over the line-item table in the "Add a field" popup: the popup should offer a table option. Choosing it opens the selected area in a modal, the area is split into columns, and Create adds a new table on the right panel with every value editable. The human chose "A new table" (its own table beside Line items, a `tables` list in `moderated`) over filling Line items. This changes the stored result's format (additive, no migration), so the plan is the human's decision gate. Separate from FEAT-010 so that item can close.
Tags: item=FEAT-011 size=L type=FEAT

## 2026-12-13 — FEAT-011 specced and planned, waiting for approval
Spec AC1-AC14, after the spec-critic (VERDICT: needs-work) findings were folded in: limits named (20 tables counting removed, 30 columns, 500 rows, 5,000 cells, 2 MB body cap with 413), keys made by the client and checked by the server (422, never 409), the ops and history paths listed, the split cases as tables of fixtures, the join rule with examples, the line clamps, focus rules, `merge_reread` keeps tables, ADR-0027 (amends ADR-0025, Medium, judgment call). Plan and tasks T1-T6 written by the orchestrator, not the planner subagent: the plan reuses FEAT-010 code it had just written (LineItems, chooseCell, findInRow), so a planner would have re-read the same files. T1 and T2 can run in parallel.
Tags: item=FEAT-011

## 2026-12-13 — FEAT-011 plan approved, in progress
The human typed `approve FEAT-011` (plan 161c4ffbfaf1). ADR-0027 accepted. loop/.active is FEAT-011; FEAT-010 stays in-progress with only T9 (live Gemini read, V2, V3) left. Wave 1: T1 (server) and T2 (split) as implementer subagents in worktrees.
Tags: item=FEAT-011

## 2026-12-13 — FEAT-011 L-004 hit: two loop commits made while check_loop failed
`python3 scripts/check_loop.py | tail -1 && git commit` committed 3133c9b and 2270abc while LOOP: FAIL (ADR-0027 lacked the checked Depth line, then a Revisit trigger section). The pipe's status was tail's. Fixed in 0e039a0; check_loop now runs to a file with `echo exit=$?` first. Both commits touched loop/ only. Second hit of L-004: a candidate for the retrospective to automate (a commit-msg or pre-commit check_loop run).
Tags: item=FEAT-011 lesson=L-004

## 2026-12-13 — FEAT-011 wave 1 started: T1 (server) and T2 (split) as implementer subagents in worktrees
Tags: item=FEAT-011

## 2026-12-13 — FEAT-011 T3 and T5 done: made tables on the right panel, linked to the PDF
Done together in one commit (cff3f41), since both change InvoicePage and the cell popup: a table cell on the page goes through chooseCell, and without T5 it would have saved into Line items. Types: ModeratedTable, `Moderated.tables?`, the op union with an optional `table` and add_table/remove_table/rename of table. review: `visible().tables`, `sheetOf`, `cellKey`, `tableTab`. LineItems takes `table` and `name`, and adds `table` to every op it sends. TableTab: the page note, Rename table, Remove table (asks first). One tab per live table after Line items; a removed table's tab falls back to Fields. History words for every `tables.` path, removed tables still named. chooseCell: the page from the table, and only runs whose centre is inside the table box (`inside`, now shared with wordsInBox). The test with a one-column table and "45" printed outside the area went red with the filter off and green with it on. Mock server: table ops and Read again keeping tables. Tests: TableTab (5), history, review helpers, FieldEditor table cell, page tab and set_cell with the table, page AC9 area, admin rename through the admin route. Verify: VERIFY: PASS steps=13 (frontend 220).
Tags: V1:pass attempts=1 item=FEAT-011 tasks=T3,T5

## 2026-12-13 — FEAT-011 T2 merged: the split in the browser
Implementer report: branch worktree-agent-a3345cf8efe9ea42b, commit 034b725, 28 tests in splitTable.test.ts. Exports: wordsIn, rowsOf, suggestLines, cellsOf, joinWrapped, columnNames, placeLine, moveLine, nextTableName; fixtures tableDigital, tableScanned, tableBox. Departures: no pageWidth argument (lines are page fractions already), and `toTable` became `columnNames`. Join reading pinned in a test: a row takes at most one wrapped line; the heading row never joins or is joined; an empty row is never joined. Verify after the merge: VERIFY: PASS steps=13 (frontend 248).
Tags: V1:pass attempts=1 item=FEAT-011 tasks=T2

## 2026-12-13 — FEAT-011 T4 done: the table modal from a drawn area
The "Add a field" popup of a drawn box has "Make a table". With no text in the box it is aria-disabled and says "No text in this area"; the keyboard popup (no box) has none. TableMaker, on the shared Dialog (wide, discards):
- Name ("Table N", the lowest free number among live tables), "First row is the headings" and "Join wrapped lines" (both on).
- The picture is PdfCrop: a second react-pdf Page, cut to the box by CSS, at `pictureWidth`: at most 1,600 px, a third of the window high, and never so wide that the whole page passes 4,096 device pixels.
- Column lines are sliders: drag, arrows by 0.5% of the box, Delete, and a remove button. A click adds a line.
- The preview has a "Leave out row N" button per row, plus "Show all rows".
- Limits are checked before sending. Create sends one add_table, with keys from keyFromLabel that skip every stored table key.
After Create, the new tab opens and takes the focus once the answer is on the page; Cancel returns the focus to Add field. Closing after a change asks first; the Dialog gained `changed` and `returnFocus` for this.
Found live and fixed:
- (1) **Sideways overflow.** The `sr-only` heading in the table scroller was positioned against an element outside the scroller, so `main` scrolled sideways: 1534 px of content in 1200 on Line items, before this feature too. The scroller is now `relative`; it is 1200/1200 on every tab.
- (2) **Hidden tabs.** With a table tab, History and JSON were hidden behind a sideways tab scroll. Tabs now wrap.
- (3) **Picture size.** The picture was too tall and Create fell below the fold. The picture height is now capped, the Create row is sticky, and the preview is at most 24dvh.
Small shared changes: Button keeps a caller's aria-disabled; the pdf.js worker and options moved to pdfOptions.ts; Tabs triggers carry data-tab; Add field carries data-add-field.
Live on the mock at 1440x812: the digital invoice table split into 4 columns, a heading row and 4 rows, all correct. Adding and removing a line, leaving out row 4, and renaming worked. Create made "Freight charges (3)" with the focus on its tab. Choosing Quantity line 2 zoomed to 200%, outlined the row's "45" and opened "Quantity, line 2 / Page 1". Screenshot screenshot-1797147619133-22.
Tests: TableMaker (10), FieldEditor Make a table (3), the page flow (draw, Make a table, Create, tab selected and focused), and pictureWidth.
Verify: VERIFY: PASS steps=13 mode=full shuffle=off (frontend 263).
Tags: V1:pass attempts=3 item=FEAT-011 tasks=T4

## 2026-12-13 — FEAT-011 T1 merged (server tables)
- Implementer branch worktree-agent-a838fd4e4ec9b8059 (2606517) merged into main; full verify after the merge: VERIFY: PASS steps=13 (backend 532, backup 9, frontend 263).
- Server: `ModeratedTable`, `moderated.tables` (an empty list is left out of the JSON, as `removed` is), `add_table` / `remove_table` / `rename of table`, optional `table` on cell, row and column ops, limits 20/30/500/5000, history paths `tables.<key>...`, search text, Read again keeps tables, 413 over 2 MB on both PATCH routes through a route class (FastAPI parses the body before dependencies run).
- Contract checked against the frontend `add_table` op and `rename {of:'table'}`: they match.
- ADR-0027 Consequences corrected: an empty tables list is left out rather than always sent.
- Lesson candidates from the implementer: FastAPI parses the body before dependencies; adding a defaulted key changes the stored JSON shape that exact-shape tests compare.
Tags: V1:pass attempts=1 task=T1

## 2026-12-22 — BUG-012 — opened
- What: CI always fails: a hook test needs the git-ignored loop/.active
- Evidence: codebase review; the human said "fix all"
- By: agent
- Tags: size=S

## 2026-12-22 — BUG-013 — opened
- What: A failed Read again hides the reviewed result and refuses edits
- Evidence: codebase review; the human said "fix all"
- By: agent
- Tags: size=M

## 2026-12-22 — BUG-014 — opened
- What: Invoice lists load every invoice's full result
- Evidence: codebase review; the human said "fix all"
- By: agent
- Tags: size=S

## 2026-12-22 — FEAT-012 — opened
- What: Password change and reset, and sign-in limits that cannot lock an admin out
- Evidence: codebase review; the human said "fix all"; needs an approved plan before code
- By: agent
- Tags: size=L

## 2026-12-22 — FEAT-013 — opened
- What: Daily limit on paid reads, and a warning for duplicate uploads
- Evidence: codebase review; the human said "fix all"; needs an approved plan before code
- By: agent
- Tags: size=L

## 2026-12-22 — BUG-012, BUG-013, BUG-014 — fixed, each from a failing test
- What: BUG-012 the hook tests judge the allowed commands in a project of their own with an active item. BUG-013 a failed Read again keeps the earlier result shown and editable, with the reason and Try again; the page count stays; the dialog says corrected line items are replaced. BUG-014 the lists defer `result` and `search_text`.
- Evidence: red first: hook tests in a fresh clone (1 failure), test_read_again (2), frontend BUG-013 and AC20 (3), test_lists_do_not_read_the_results (1). All green after the fixes.
- Decisions: none; BUG-013 leaves the status `failed`, because a restored `done` with a warning needs a new column and a migration (the human's call)
- By: agent

## 2026-12-22 — FEAT-005 — T2 to T6 done
- What: pruning, restore and its drill, the daily loop, the pre-migrate backup, Compose wiring with log limits, docs. The approved plan (1030e1871d79) was followed.
- Evidence: 43 backup tests. Live in the scratch project `paperpilot-drill`: first start skipped the pre-migrate backup and made a nightly one, `backup` healthy in 6 s; the next starts each made a `premigrate-*`; every container has driver local, 10m x 5.
- Decisions: departures: `flock -w` does not exist in BusyBox, so the wait is `timeout 3600 flock`; the healthcheck has `start_interval` 5 s, or `up --wait` would take 5 minutes; the restore also refuses files the manifest does not name.
- By: agent

## 2026-12-22 — FEAT-006, FEAT-012, FEAT-013 — specs drafted and criticized
- What: three specs written; the spec-critic found 13 blocking problems and all were folded in. The main ones: re-sending by age could pay twice (now only unconfirmed jobs), no way back for a forgotten admin password (operator command), mail could use up the members' reads (own share), uploads compared with Gmail imports in both directions.
- Decisions: build order FEAT-013, FEAT-006, FEAT-012; open questions wait for the human
- By: agent

## 2026-12-22 — FEAT-006, FEAT-012, FEAT-013 — correction
- What: the entry above says 13 blocking problems; the spec-critic listed 16 (5, 5 and 6)
- By: agent

## 2026-12-22 — BUG-012, BUG-013, BUG-014, FEAT-005 — first V3 run failed
- What: V3 at c7e6589 failed in backend-test: 1 failed, 535 passed. test_invoice_edits.py still expected "being read again" for a failed invoice that was never read; BUG-013 answers "no result to edit". The test's expectation was changed, because the old message was untrue. Missed because only three backend test files were run after the fix.
- Decisions: V3 runs again after the reviews, at the final commit
- By: agent
- Tags: V3:fail sha=c7e6589

## 2026-12-22 — BUG-012, BUG-013, BUG-014 — V2 code review
- What: BUG-012 and BUG-014 approved; BUG-013 request-changes. Fixed: the banner says what trying again replaces, the admin reads who can try again, a test saves an edit on a failed invoice, ADR-0028 amends ADR-0025. The outdated edit test was already corrected in bb1dd27.
- Evidence: all three guards proven red without their fix. Correction: "All green after the fixes" in the earlier entry was wrong; the whole backend suite had not been run.
- Decisions: ADR-0028 (High, judgment call); lesson L-008
- By: code-reviewer, agent
- Tags: V2:request-changes cats=correctness,weak-test,adr-violation,missing-test,convention regression-guard:proven lesson=L-008

## 2026-12-22 — FEAT-005 — V2 code review: request-changes, fixed
- What: H1 a backup without usable checksums counted as good and older ones were pruned: every backup now passes the restore's own check and a sync before it gets its name. H2 a later-dated folder made a run prune its own backup: it now prunes nothing and fails. H3 tests for a failed dump, the commands and the defaults. M1 a stop signal ends the tool and removes the unfinished folder, grace period 30 s. M2 a restore that fails midway says INCOMPLETE. M3 the runbook warns against `down -v` and names the two volumes. M4 leading zeros are refused. M5 tests for a stop during the copy and a damaged copy. L1, L2, L3 fixed.
- Evidence: 14 of the new or changed checks failed before the fixes; after them 55 backup tests and test_soft_delete (3) pass. Live in `paperpilot-drill`: backup healthy, and `docker stop` ends it at once.
- Decisions: not done: L4 (a kill during pruning leaves a partial folder; restore refuses it), L5 (follows AC9), L6 (the schema has no sequences). Removing `.tmp-*` folders left by a hard kill widens the ADR-0024 exception: asked the human. Departures from the plan: the manifest has no format, kind or created; no umask, the folders are 0700.
- By: code-reviewer, agent
- Tags: V2:request-changes cats=correctness,missing-test,weak-test,error-handling

## 2026-12-22 — BUG-012, BUG-013, BUG-014 — V2 approved
- What: BUG-013 approved on the second review, all six findings resolved (36 vitest and 35 pytest tests of the affected files run by the reviewer). BUG-012 and BUG-014 were approved in the first. The security review of BUG-013 and V3 are still open.
- By: code-reviewer
- Tags: V2:approve cats=convention regression-guard:proven

## 2026-12-22 — FEAT-005, BUG-013 — security review: approved, two low findings fixed
- What: no finding above low; BUG-013 has none. Fixed: a link among the invoices fails the backup instead of being followed or skipped; a restore refuses links and names a backup never has. STACK.md says copies elsewhere must be encrypted and only trusted ones restored.
- Evidence: the new tests failed without the fix (a link to the process environment was copied; both altered backups were restored) and pass with it.
- Decisions: LOW 4 not done: one unexpected entry stops the nightly backup, which is planned and turns the healthcheck red
- By: security-reviewer, agent
- Tags: V2:approve cats=security

## 2026-12-22 — FEAT-005 — V2 re-review: request-changes, fixed
- What: N1 a huge BACKUP_KEEP overflowed and pruned every nightly backup (caused by the M4 fix): the setting is 1 to 9999 and the newest is never removed by the loop itself. N2 a stop during the checksums left the unfinished copy: that step stops like the others and frees the lock. Also: the trap is set before the temp folder is made, a too long hour is refused, STACK.md has the command that puts a backup on a new server.
- Evidence: 4 checks failed before the fixes; after them 60 backup tests and test_soft_delete (3) pass. The runbook was followed in a second scratch project: copy, restore, start, healthy, second restore refused.
- Decisions: the scratch projects `paperpilot-drill` and `paperpilot-drill2` are stopped; their volumes stay until the human agrees to remove them
- By: code-reviewer, agent
- Tags: V2:request-changes cats=correctness,error-handling

## 2026-12-22 — BUG-012 — done
- What: closed; V2 approved, V3 passed on HEAD. Note: CI on GitHub is confirmed only after a push
- Evidence: VERIFY: PASS steps=13 mode=full shuffle=off / VERIFY: PASS steps=13 mode=full shuffle=on / V3: PASS sha=3e4b7dc counts=0 test,266 passed,28 passed,536 passed,60 passed
- By: agent
- Tags: V2:approve V3:pass sha=3e4b7dc

## 2026-12-22 — BUG-013 — done
- What: closed; V2 approved, V3 passed on HEAD. Note: lesson L-008, ADR-0028
- Evidence: VERIFY: PASS steps=13 mode=full shuffle=off / VERIFY: PASS steps=13 mode=full shuffle=on / V3: PASS sha=3e4b7dc counts=0 test,266 passed,28 passed,536 passed,60 passed
- By: agent
- Tags: V2:approve V3:pass sha=3e4b7dc

## 2026-12-22 — BUG-014 — done
- What: closed; V2 approved, V3 passed on HEAD. Note: none
- Evidence: VERIFY: PASS steps=13 mode=full shuffle=off / VERIFY: PASS steps=13 mode=full shuffle=on / V3: PASS sha=3e4b7dc counts=0 test,266 passed,28 passed,536 passed,60 passed
- By: agent
- Tags: V2:approve V3:pass sha=3e4b7dc

## 2026-12-22 — BUG-015 — opened
- What: the approval hook recorded a subagent's review verdict as the human's approval of FEAT-005. The entry of 2026-12-22 13:11 in APPROVALS.md is not the human's; the valid approval is that of 2026-12-12 for the same plan. Nothing was done because of it.
- Decisions: the fix changes a protected hook, so it waits for the human's yes
- By: agent
- Tags: size=S

## 2026-12-22 — FEAT-005 — V2 code review approved, two low findings fixed
- What: approved at 3e4b7dc. Fixed after it: a stop waits only for the step itself, not for its leftovers; .env.example names the range of BACKUP_KEEP. V3 at 3e4b7dc is void for this item, so it runs again.
- Evidence: the new test failed for schedule.sh before the fix (91 s) and passes with it. For premigrate.sh it passed before too: the reviewer's slow stop was not reproduced there.
- Decisions: the test-auditor, due for an item of this size, runs now beside V3
- By: code-reviewer, agent
- Tags: V2:approve cats=error-handling,convention

## 2026-12-22 — FEAT-005 — V2 test audit: request-changes, fixed
- What: tests added or tightened for the compose targets, database and users (AC1, AC5, AC7), the time to the next backup (AC1), the 30 days of pre-migrate backups (AC7), the lock a running backup holds and the pre-migrate wait (AC9), every table seeded in the drill (AC6), the .env settings, a hidden file in the invoice folder, an unsafe folder for the pre-migrate pruning, and an end to every wait loop. No script changed.
- Evidence: 63 backup tests pass. Ten breaks, the auditor's among them, were made one at a time: each turned its test red.
- By: test-auditor, agent
- Tags: V2:request-changes cats=missing-test,weak-test

## 2026-12-22 — FEAT-005 — V2 test re-audit: approved
- What: all findings closed at c645980, three more breaks caught. One low note kept for later: a wait in the AC9 test has no limit of its own; if the lock broke it would fail only after 600 s, never pass falsely.
- By: test-auditor
- Tags: V2:approve cats=weak-test

## 2026-12-22 — FEAT-005 — done
- What: closed; AC1 to AC10 each have a test that fails without it (test audit). Reviews by code-reviewer, security-reviewer and test-auditor all approve.
- Evidence: VERIFY: PASS steps=13 mode=full shuffle=off / VERIFY: PASS steps=13 mode=full shuffle=on / the V3 line at c645980
- Decisions: open for the human: removing `.tmp-*` folders left by a hard kill; copies off the machine belong to CHORE-002
- By: agent
- Tags: V2:approve V3:pass sha=c645980

## 2026-12-22 — FEAT-006, FEAT-012, FEAT-013, BUG-015, BUG-016 — the human answered "yes to all"
- What: all proposed answers to the open questions of the three specs are accepted (this is no plan approval); the hook change of BUG-015, the removal of unfinished backup folders (BUG-016, opened now), the removal of the scratch volumes (done) and the push are allowed.
- Decisions: ADR-0029. The push failed with 403: neither GitHub account on this machine can write to the repository.
- By: human, agent
- Tags: size=S

## 2026-12-22 — BUG-015, BUG-016 — fixed, each from a failing test
- What: BUG-015 only a line that is exactly `approve FEAT-NNN` in a prompt without an agent's, a session's, a task's or pasted text is recorded. BUG-016 a run that holds the lock removes unfinished folders of killed runs.
- Evidence: red first: 11 hook checks, and test_a_run_removes_what_a_killed_one_left (2). Green after: hook tests, 19 affected backup tests, test_soft_delete (3).
- Decisions: 8f9fdf8 was committed while one hook check was red (the hint for a near miss was tested on an item that is not waiting); the commit after it corrects the check. The command did not stop on the red result: a hit of L-004.
- By: agent
- Tags: lesson=L-004

## 2026-12-22 — BUG-015, BUG-016 — V2 code review: request-changes, fixed
- What: BUG-015 ignores system reminders too, says why an approval beside foreign text was not recorded, gives the hint for a named item in any open status, accepts backticks and Windows line ends. BUG-016 a test proves the pre-migrate run cleans up only once it holds the lock; a removal that fails is logged.
- Evidence: both guards proven red by the reviewer. The new checks failed before the fixes; with the two lines of premigrate.sh swapped the lock test fails. V3 at 8232883 passed but is void after these changes.
- By: code-reviewer, agent
- Tags: V2:request-changes cats=correctness,weak-test,error-handling,security,convention regression-guard:proven

## 2026-12-22 — BUG-017 — opened
- What: the review of BUG-015 found that the Bash guard lets an agent forge an approval. Older than BUG-015. Changing the guard is a hook change: asked the human.
- By: code-reviewer, agent
- Tags: size=S
