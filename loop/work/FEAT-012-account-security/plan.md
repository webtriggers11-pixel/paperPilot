# Plan FEAT-012 — Password change and reset, and sign-in limits that cannot lock an admin out

**Derived from:** spec.md · **Approved by:** <who> on <date>

## Technical approach

Everything short-lived stays in Redis beside the sessions (ADR-0007). No migration, no new
dependency, no new secret. Built after FEAT-006 and FEAT-013.

### 1. The visitor's address (AC9): `auth/address.py`

`async def visitor_address(request) -> str`, called only by sign-in. Two settings:

- `PAPERPILOT_PROXY_HOST`: the only machine whose `X-Forwarded-For` is believed. `frontend` in
  `compose.yaml`; unset by default, and then the header is never read.
- `PAPERPILOT_PROXY_COUNT` (default 1, at least 1): how many proxies add to the header. 1 locally,
  2 in production. In `compose.yaml` as `${PROXY_COUNT:-1}`, on `backend` only.

Steps:

1. `peer = request.client.host`, the real connection. The Dockerfile's uvicorn command gets
   `--no-proxy-headers`, so uvicorn never replaces it with a header's value.
2. Look up `PROXY_HOST` with the event loop's `getaddrinfo` (Docker's own DNS), so a replaced
   container is followed. If the peer is not one of those addresses, or the lookup fails: use the peer.
3. Otherwise join all `X-Forwarded-For` lines, split on commas and take the `PROXY_COUNT`-th entry
   **from the right**. Too few entries, or not an IP address: use the peer.
4. IPv4 is used whole, IPv4-mapped IPv6 becomes IPv4, other IPv6 becomes its /64.

| Request | Header at the backend | Address used |
|---|---|---|
| Production, honest | `visitor, docker-gateway` | `visitor` (2nd from right) |
| Production, forged | `forged, visitor, docker-gateway` | `visitor`; the forged part is never reached |
| Local, port 3100, forged or not | `[forged,] docker-gateway` | the gateway: all local browsers share one address |
| Directly to the backend port 8100, forged | `forged` | the peer (Docker's gateway); it is not `frontend`, so the header is ignored |

The container's `nginx.conf` already appends the address it sees, so it does not change. Port 8100
stays published for the docs and the Vite dev server; production does not publish it.

### 2. The limits (AC7, AC8): `auth/limits.py`

`E` is the SHA-256 of the lower-case email, `B` the SHA-256 of the browser's token. All windows are
15 minutes, start at the first counted try and are not extended by later ones.

| Key | Limit | After a correct sign-in |
|---|---|---|
| `sign-in:{E}:from:{address}` | 5 | deleted |
| `sign-in-address:{address}` | 30 failed | this try is taken back, the rest stays |
| `sign-in:{E}:all` | 50 failed | this try is taken back, the rest stays |
| `sign-in:{E}:browser:{B}` (known browser) | 5 | deleted |

Order of one sign-in:

1. Is this browser known for this email? If so, only its own key applies; otherwise the first three.
2. One Lua script checks **all** keys that apply, then either counts the try in all of them or, when
   any is full, in **none**. So a blocked try never uses up another limit: one address hammering one
   email adds at most 5 to that email's 50. It answers 429 with `Retry-After` = the longest wait
   among the full ones, before the database is read, so it is the same for an unknown email.
3. Only then the user is read and the password checked. Counting first keeps parallel guesses inside
   the limits, as today. Wrong: 401, the count stays. Correct: the last column above. Taking back is a
   second small script that skips an expired key, so none is recreated without an expiry.

A known browser that used its 5 tries gets 429; it does not fall back to the other limits. Its
failures count nowhere else. If the server fails during a try (500), the try stays counted.

### 3. Known browsers (AC8): also `auth/limits.py`

- Cookie `paperpilot_browser`: a random 32-byte token, HttpOnly, SameSite=strict, Secure like the
  session cookie, path `/api/v1`, 90 days. Set only after a correct sign-in or an own password change.
  A well-formed token already there is reused, so several people can be known in one browser.
- Redis sorted set `known-browsers:{E}`: `B` scored by the last sign-in time. Known means a score
  under 90 days old. Each sign-in removes older entries and renews the key's 90-day expiry.
- The cookie says nothing without this entry, and is only good for the email it signed in as.
- Signing out touches neither. Password change: delete the set, then add the current browser.
  Reset by an admin or operator: delete the set.

### 4. Saving a new password (AC1–AC6): `auth/account.py`

One function for all three ways, called with the audit event already added to the transaction:

1. Hash the new password, then lock the user row and read it again. On an own change, if the stored
   hash is no longer the one that was checked (a reset came in between), answer 401 and change nothing.
2. Save the hash; `is_active` is not touched.
3. End the sessions, commit, end the sessions again. Before the commit, so nothing changes when Redis
   is down; after it, to catch a sign-in with the old password during the commit. For that,
   `sessions.start` takes a start time read *before* sign-in reads the user.
4. Forget known browsers. For a reset, also delete the person's counters (`sign-in:{E}:*`, found with
   SCAN). An own change does not clear counters.

**The current session stays (AC3).** `sessions.end_all` gets an optional `spare` (the session's token
hash) and stores `"<time> <hash>"` in the existing cutoff key. `was_ended` ends every session started
up to that time except the spared one. The session itself is not rewritten and its token does not
change, so requests already under way in that browser cannot fail. A later cutoff (disabled, reset)
replaces the value and ends the spared one too. Old values without a hash still work.

**Wrong own password (AC2, and the admin's own password in AC4).** Counted per session in
`password-tries:{token hash}` before the check; a correct one deletes it. Tries 1–4 answer 422 on that
field; the 5th deletes this session and answers 401, which the portal already turns into the sign-in
page with "Your session has ended". The 422 is raised as `RequestValidationError`, so
`core/problems.py` gives it the normal field-error form without echoing input.

### 5. Operator command (AC5): `app/set_password.py`

`docker compose exec backend python -m app.set_password <admin email>`. It asks twice with `getpass`,
refuses when there is no terminal, checks 12–200 characters and that the email is an admin's, and uses
the function in section 4. Exit 0 when done, 1 with one line otherwise. It says so if the admin is
disabled and stays disabled.

### 6. Screens

- `portal/ChangePassword.tsx`: a dialog opened from "Change password" in `UserMenu`, rendered outside
  the menu because the menu closes; focus returns to the account button. The two new entries are
  compared in the browser. Success: "Your password is changed. You are signed out everywhere else."
- `admin/SetPassword.tsx`: a "New password" button per person in `UserTable` (not on your own row)
  opens "Set a new password for Priya Raman?" with the effect in one sentence, the new password
  (readable, as in "Add user") and "Your own password".

### 7. The server's own nginx (production, before the deploy)

1. In the `paperpilot.webtriggers.online` site, the location that proxies to `127.0.0.1:3030` must have
   `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` (`$remote_addr` works too). I have not
   seen that file. Without the line nginx passes on whatever the visitor sent, and with a count of 2 a
   forged address would be believed. Then `nginx -t` and reload.
2. Add `PROXY_COUNT=2` to `/etc/paperpilot/compose.env`.
3. Deploy, then do the outside check in T7.

## Data model / contracts

No table changes. New endpoints, all 204 without a body:

| Endpoint | Body | Errors |
|---|---|---|
| `POST /api/v1/{admin,client}/auth/password` | `current_password`, `new_password` | 422 on `current_password` (wrong) or `new_password` (length, same as current); 401 at the 5th wrong one |
| `POST /api/v1/admin/users/{id}/password` | `your_password`, `new_password` | 404 not a member; 422 on `your_password`; 401 at the 5th |
| `POST /api/v1/admin/admins/{id}/password` | same | the same, plus 409 for yourself: "Change your own password from the account menu." |

- `NewPassword` (12–200 characters) moves to `auth/passwords.py`; `UserIn` uses it too.
- Activity log: `user.password_changed`, `admin.password_changed` (own), `user.password_set`,
  `admin.password_set` (reset; actor empty for the operator, request ID `operator-<random>`). Target is
  the person, details only their email; members also carry their organization.
- Unchanged: the sign-in endpoints' bodies, the 401 and 429 texts.

## New decisions required

Two ADR drafts. On approval the orchestrator files them under the next free numbers.

### Draft A: Sign-in limits and known browsers live in Redis, checked together before the password

- **Confidence:** Medium. The pattern is common; the numbers are the spec's and not measured.
- **Research depth:** Judgment call. No sources read.
- **Context:** the limit per email lets anyone lock an admin out, and one password tried on many emails
  is never slowed down.
- **Options:** 1. counters plus a per-person set of known browsers in Redis (chosen). 2. A signed
  "known" cookie without a server record: needs a secret and cannot be withdrawn. 3. A table: needs a
  migration for data that expires.
- **Decision:** sections 2 and 3, and the spared session of section 4 (extends ADR-0007).
- **Consequences:** losing Redis signs everyone out and forgets known browsers and counters. A new
  browser can be kept out for up to 15 minutes at a time while an email is attacked (accepted in the spec).
- **Revisit when:** a real admin is blocked in a known browser, an office is blocked by the shared
  address limit, or two-step sign-in is built.

### Draft B: The visitor's address is the Nth `X-Forwarded-For` entry from the right, believed only from the frontend container

- **Confidence:** Medium. It follows from how nginx appends to the header; that Docker shows port 8100
  callers as the gateway, and the server's nginx file, are still to be checked live (T7).
- **Research depth:** Quick check of the installed uvicorn (its proxy options) and this repository's
  nginx and compose files; no outside source.
- **Context:** two proxies in production, one locally, and a backend port published on localhost.
- **Options:** 1. frontend looked up by name plus a count (chosen). 2. uvicorn's
  `--forwarded-allow-ips` with Docker's address ranges: also trusts callers of port 8100, and when every
  entry is in range it takes the leftmost, which a visitor can write. 3. Fixed container addresses:
  can clash with other apps on the shared server. 4. A secret header between nginx and the backend:
  a new secret.
- **Decision:** section 1.
- **Consequences:** the count must match the real number of proxies. Too low: all visitors share one
  address. Too high: a header can be forged.
- **Revisit when:** a CDN, load balancer or another proxy is added, or the hosting changes.

## Risks

- **Wrong `PROXY_COUNT` in production.** Left at 1, everyone shares one address and 30 failed tries by
  anyone block all new browsers for up to 15 minutes. T7 checks it from outside.
- **Offices share an address.** 30 failed tries there block new browsers for everyone behind it. A
  reset clears the person's own counters, not this one, so a reset there may not work at once.
- **First days after the deploy:** no browser is known until its next sign-in or own password change.
- **Tests share one Redis.** All tests would soon use up the 30 per address; T1 gives every test
  browser its own address first.
- **ADR-0019's test** allows only lines with `redis.delete(`; use that form, not a pipeline's delete.
- **Merge:** FEAT-013 may also change `organizations/router.py`, `compose.yaml`, `config.py` and
  `.env.example`. Start only after it is closed.
