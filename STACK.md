# STACK.md — the stack contract

> Filled by the `bootstrap` skill. This file is the single place where the
> stack is defined; everything else in the repo is stack-agnostic.

## Stack

- **Frontend:** React 19.3, TypeScript 7.0, Vite 8.4 (Node 24; served by nginx in Docker)
- **Backend:** FastAPI 0.167 on Python 3.13, Uvicorn 0.56
- **Database:** PostgreSQL 18 through SQLAlchemy 2.1 (async) and psycopg 3
- **Cache:** Redis 8.8 · **Queues:** RabbitMQ 4.4 through Celery 5.7 (workers) and aio-pika (health check)
- **AI:** Google Gemini (`gemini-4-hydrogen`) through google-genai 3.9; key is `GEMINI_API_KEY` in `.env`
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

## Layout

- `compose.yaml` — all services; `.env` holds the local passwords (never committed)
- `apps/backend/app/core/` — shared by every module: config, connections, error format, request IDs
- `apps/backend/app/modules/<name>/` — one folder per module, its `router.py` included in `app/main.py`
- `apps/backend/app/worker.py` — the background workers; queues are in `app/core/queue.py`
- `apps/backend/migrations/` — database changes, applied by the `migrate` container
- `apps/backend/tests/` — mirrors `app/`; uses the throwaway PostgreSQL and Redis from `compose.test.yaml`, which the tests start themselves
- `apps/frontend/src/` — tests sit next to the file they test; `api/client.ts` is the only place that calls `fetch`

## Researched on

2026-12-11 — re-run the `update-skills` skill periodically to refresh
stack skills against current best practices.
