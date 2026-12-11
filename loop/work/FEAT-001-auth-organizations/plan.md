# Plan FEAT-001 — Sign-in, organizations and prompts (backend)

**Derived from:** spec.md · **Approved by:** Nishant Shedage on 2026-12-11

## Technical approach

New modules under `app/modules/` (ADR-0003): `auth`, `organizations` (with users
and prompts) and `audit`. SQLAlchemy models with Alembic migrations.

- **Sessions (ADR-0007):** a random token in an HttpOnly, SameSite=Strict cookie; Redis stores only its SHA-256 hash, for 12 hours. Admin and client portals use separate cookies limited to their own API path. The user and organization are re-read from PostgreSQL on each request, so disabling works at once.
- **Cross-site requests:** state-changing requests whose `Origin` is not this site are refused, in addition to SameSite.
- **Sign-in limit:** a Redis counter per email. An unknown email still runs a password hash, so timing does not reveal accounts.
- **Separation:** client endpoints take the organization from the session, never from the request.
- **Setup:** a one-time `migrate` container runs `alembic upgrade head` and the seed command before the API starts. Seed passwords come from `.env`.
- **Tests:** against a real PostgreSQL and Redis from Compose in a separate test database; CI gets both as service containers.

New packages: `alembic`, `argon2-cffi`, `email-validator`.

## Data model / contracts

| Table | Columns |
|---|---|
| `organizations` | id, name (unique, case-insensitive), country, status `active`/`suspended`, created_at |
| `users` | id, organization_id (empty only for super admins), email (unique, case-insensitive), full_name, password_hash, role `super_admin`/`member`, is_active, created_at |
| `prompts` | id, organization_id, version (unique per organization), body, created_by, created_at |
| `audit_events` | id, at, actor_id, organization_id, action, target_id, request_id, details |

All paths start with `/api/v1`. Lists return `{items, total}` with `limit` and `offset`.

| Endpoint | Purpose |
|---|---|
| `POST /admin/auth/login`, `POST /admin/auth/logout`, `GET /admin/auth/me` | super admin session |
| `POST /client/auth/login`, `POST /client/auth/logout`, `GET /client/auth/me` | client session; `me` includes the organization |
| `GET, POST /admin/organizations` · `GET, PATCH /admin/organizations/{id}` | onboard and manage |
| `GET, POST /admin/organizations/{id}/users` · `PATCH /admin/users/{id}` | users |
| `GET, POST /admin/organizations/{id}/prompts` | versions, newest first; POST saves a new one |
| `GET /admin/audit-events` | audit log, newest first |

## New decisions required

- ADR-0007: server-side sessions in Redis (High, judgment call)

## Risks

- Separation relies on every query filtering by organization. Tests check each client endpoint with a second organization. PostgreSQL row-level security can be added later as a second barrier.
- If Redis loses its data, everyone must sign in again. No business data is lost.
- The cookie is marked `Secure` except on localhost, so production needs HTTPS.
