---
name: fastapi-conventions
description: Backend conventions for PaperPilot. Use when writing or reviewing anything in apps/backend - modules, endpoints, errors, configuration, connections or tests.
---

# Backend conventions (researched 2026-12-11)

- **Module:** `app/modules/<name>/` with a `router.py` (an `APIRouter` with its own prefix and tag), included in `app/main.py`. Add other files only when needed. Modules do not import each other's internals.
- **Types in, types out:** declare request and response models and return types; the OpenAPI document is generated from them.
- **Errors:** raise `HTTPException(status, detail)`. `app/core/problems.py` turns it into an RFC 9457 problem (ADR-0005).
- **Async:** `async def` only with async drivers. Blocking code goes in a plain `def` endpoint, which FastAPI runs in a thread pool (https://fastapi.tiangolo.com/async/).
- **Connections:** use the shared `Infrastructure` object. It is created in the app lifespan and connects lazily.
- **Configuration:** add a field to `Settings`, plus `compose.yaml` and `.env.example`.
- **Tests:** use the `client` fixture, which runs the lifespan (https://fastapi.tiangolo.com/advanced/testing-lifespan/). Warnings fail the run. Tests must pass in random order.
- **Test services:** tests use real PostgreSQL and Redis from `compose.test.yaml`, started by `tests/conftest.py`; Docker must run.
- **Caller:** only through `Admin` or `Member` from `app/modules/auth/access.py`. Client queries always filter by `member.organization.id`; another organization's record is a 404.
- **Audit:** every change calls `audit.log.record(...)` before the commit. No passwords, prompt text or invoice contents.
- **Dependencies:** ask the human, edit `pyproject.toml`, re-lock with the command in STACK.md. Never edit `requirements*.txt` by hand.
