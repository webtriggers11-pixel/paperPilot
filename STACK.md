# STACK.md — the stack contract

> Filled by the `bootstrap` skill. This file is the single place where the
> stack is defined; everything else in the repo is stack-agnostic.

## Stack

- **Frontend:** React 19.3, TypeScript 7.0, Vite 8.4 (Node 24; served by nginx in Docker)
- **Backend:** FastAPI 0.167 on Python 3.13, Uvicorn 0.56
- **Database:** PostgreSQL 18 through SQLAlchemy 2.1 (async) and psycopg 3
- **Cache:** Redis 8.8 · **Queues:** RabbitMQ 4.4 through Celery 5.7 (workers) and aio-pika (health check)
- **AI:** Google Gemini (`gemini-4-hydrogen`) through google-genai 3.9; key is `GEMINI_API_KEY` in `.env`
- **OCR (FEAT-010, ADR-0026):** OCRmyPDF 17.15 with Tesseract 5.5 (English), only in `worker-intake` (Dockerfile stage `ocr`, about 240 MB more). Only pages without text are OCR'd; the copy with a text layer is saved as `<id>.ocr.pdf` beside the original on the invoice volume, and Gemini still reads the original. Settings: `PAPERPILOT_OCR_LANGUAGES` (default `eng`, e.g. `eng+hin` once the language pack is in the image), `PAPERPILOT_OCR_TIMEOUT_SECONDS` (default 240, 10–280)
- **Frontend libraries:** Tailwind CSS 4.3, Radix UI, Motion, TanStack Query, React Router 8, react-pdf, three.js with React Three Fiber (ADR-0013); fonts B612 and Anybody (ADR-0014)
- **Package manager:** npm (frontend); pip with hash-locked requirements from pip-tools (backend)
- **Test frameworks:** Vitest + Testing Library + happy-dom (frontend); pytest (backend)

## Commands

| Action        | Command                     |
|---------------|-----------------------------|
| Install       | `npm ci --prefix apps/frontend && python3.13 -m venv apps/backend/.venv && apps/backend/.venv/bin/pip install --require-hashes -r apps/backend/requirements-dev.txt` |
| Worktree setup | same as Install |
| First run     | `cp .env.example .env`, then set real values in it |
| Run everything | `docker compose up -d --build --wait` |
| First sign-ins | admin: `admin@paperpilot.test`, client: `demo@northwind.test`; passwords are `SEED_*` in `.env` |
| New migration | change the models, then in `apps/backend`: `.venv/bin/alembic revision --autogenerate --rev-id <next number> -m "<what>"` with `PAPERPILOT_*` set, and read the result |
| More workers  | `docker compose up -d --scale worker-extraction=3` (or `worker-intake`) |
| Apply a new Gemini key | `docker compose up -d worker-extraction` |
| More mail checks | `docker compose up -d --scale worker-mail=2` (keep one `mail-scheduler`) |
| Failed jobs   | queue `invoice.dead` in the RabbitMQ console |
| Stop          | `docker compose down` (add `-v` only to erase all data) |
| Dev server (frontend, live reload) | `npm --prefix apps/frontend run dev` (uses the API on port 8100) |
| Dev server with made-up data | `npm --prefix apps/frontend run dev:mock` (no backend needed) |
| Build         | `docker compose build`      |
| Verify (all)  | `bash scripts/verify.sh`    |
| Lint          | `npm --prefix apps/frontend run lint` · `apps/backend/.venv/bin/ruff check apps/backend` |
| Re-lock backend | in `apps/backend`: `.venv/bin/pip-compile --generate-hashes --strip-extras -o requirements.txt pyproject.toml`, then again with `--allow-unsafe --extra dev -o requirements-dev.txt` |
| Dependency audit | `npm audit --prefix apps/frontend` |

## Local ports (bound to 127.0.0.1)

| Service | Address |
|---|---|
| Client portal | http://localhost:3100 |
| Admin portal | http://localhost:3100/admin |
| API docs | http://localhost:8100/api/v1/docs |
| Frontend dev server | http://localhost:5180 |
| RabbitMQ console | http://localhost:15674 (user `paperpilot`, password in `.env`) |
| PostgreSQL / Redis / RabbitMQ | 5436 / 6381 / 5674 |

## Gmail connectors (FEAT-004, ADR-0021)

Off until all four values are set in `.env`. Until then the Mailboxes tab says "Email import is not
configured."

1. Google Cloud console: create (or pick) a project and enable the **Gmail API**.
2. Google Auth Platform → Branding/Audience: user type **Internal** if every mailbox is in your
   Google Workspace (no Google review needed). Otherwise choose **External**. In Testing it allows up
   to 100 test users, whom you add by address, and Google ends each connection after 7 days
   ("needs sign-in again"). Publishing an External app with `gmail.readonly` needs Google's
   verification and a yearly security assessment.
3. Data access: add the scopes `openid`, `email` and `.../auth/gmail.readonly`.
4. Clients → Create client → **Web application**. Authorized redirect URI: exactly
   `http://localhost:3100/admin/mailboxes/return` (the public portal address once deployed).
5. In `.env`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (the same URI) and
   `MAILBOX_KEY`. To make the key:
   `python3 -c "import base64,os;print(base64.b64encode(os.urandom(32)).decode())"`. Keep it out of
   git, and back it up: without it every stored Google token is unreadable.
6. `docker compose up -d backend worker-mail mail-scheduler`.

Rotating the key: move the old value to `MAILBOX_KEY_PREVIOUS`, put a new one in `MAILBOX_KEY`,
and restart `backend` and `worker-mail`. Tokens are re-encrypted with the new key at their next
check. After every connector has been checked, remove `MAILBOX_KEY_PREVIOUS`.

## Backups (FEAT-005, ADR-0024)

- `backup` makes one backup a day at `BACKUP_HOUR` (UTC, default 2) and one at start when the last is
  over 24 hours old: the database and every PDF, in the `backups` volume. It keeps the newest
  `BACKUP_KEEP` (default 14). Without one for 26 hours, `docker compose ps` shows it unhealthy.
- `premigrate-backup` dumps the database before every migration and keeps those for 30 days. If it
  fails, `migrate` does not start. That dump is restored by hand with `pg_restore`.
- **Backups stay on this machine.** They do not survive losing it: copy the volume elsewhere too.
  Encrypt every copy and limit who can read it: it holds all invoices and password hashes. Restore
  only a copy you trust; the checksums find damage, not tampering.
- List them: `docker compose run --rm --entrypoint ls restore /backups`
- Restore, only into an empty stack (new `postgres-data` and `invoices` volumes):
  `docker compose up -d postgres`, then `bash scripts/restore.sh nightly-<stamp>`, then
  `docker compose up -d`. It checks every file first and refuses (exit 2) when anything is not empty
  or does not match.
  - A new server starts with empty volumes: put the backup in its `backups` volume first, from the
    folder that holds it:
    `docker compose run --rm --no-deps -u root -v "$PWD:/from:ro" --entrypoint sh backup -c 'cp -r /from/nightly-<stamp> /backups/ && chown -R postgres:postgres /backups'`
    (run it in the project's folder, or give the folder's full path instead of `$PWD`).
  - On a server that lost its data: **never `docker compose down -v`, it deletes the backups too.**
    Run `docker compose down`, then
    `docker volume rm paperpilot_postgres-data paperpilot_invoices`. This deletes what is left of
    the current data for good.
  - "INCOMPLETE" means part of the data is there: do not start the stack. Remove the same two
    volumes and restore again. If it stops without "restore: done", treat it the same way.
- A run killed hard (`kill -9`, power loss) can leave a `.tmp-*` folder in the volume. It is no
  backup and nothing removes it: `docker compose run --rm --entrypoint ls restore -A /backups`
- Container logs are limited to 5 files of 10 MB per container.

## Layout

- `compose.yaml` — all services; `.env` holds the local passwords (never committed)
- `apps/backend/app/core/` — shared by every module: config, connections, error format, request IDs
- `apps/backend/app/modules/<name>/` — one folder per module, its `router.py` included in `app/main.py`
- `apps/backend/app/worker.py` — the background workers; queues are in `app/core/queue.py`
- `apps/backend/app/mail_scheduler.py` — drains the dead-letter queue and fails the invoices of jobs RabbitMQ gave up on (ADR-0023), then sends a `mailboxes.check` job for each due Gmail connector (ADR-0021); keep it running even without Gmail
- `apps/backup/` — the backup and restore scripts, run on the PostgreSQL image
- `apps/backend/migrations/` — database changes, applied by the `migrate` container
- `apps/backend/tests/` — mirrors `app/`; uses the throwaway PostgreSQL and Redis from `compose.test.yaml`, which the tests start themselves
- `apps/frontend/src/` — tests sit next to the file they test; `api/client.ts` is the only place that calls `fetch`

## Researched on

2026-12-11 — re-run the `update-skills` skill periodically to refresh
stack skills against current best practices.
