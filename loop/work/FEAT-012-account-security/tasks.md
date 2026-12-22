# Tasks FEAT-012 — Password change and reset, and sign-in limits that cannot lock an admin out

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-012): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Per-task fields (the planner fills them; the orchestrator uses them to fan out):
- `files:` every path the task will create or modify (globs allowed)
- `parallel:` `yes` only if NO dependency on an unfinished task AND its `files:`
  overlap no other `parallel: yes` task in the same wave. Parallel tasks run as
  implementer subagents in separate git worktrees; when in doubt, `no`.
- `covers:` which acceptance criteria (AC1, AC2...) this task's tests prove

Waves: **wave 1:** T1 ‖ T5 ‖ T6 · **wave 2:** T2 · **wave 3:** T3 · **wave 4:** T4 · **wave 5:** T7 (orchestrator)

Start after FEAT-006 and FEAT-013 are closed. On approval the orchestrator first files the plan's two
ADR drafts under the next free numbers. Worktrees follow L-006. Below, `be/` is `apps/backend/` and
`fe/` is `apps/frontend/src/`. Section numbers refer to plan.md.

- [ ] T1: The visitor's address (section 1).
  - `visitor_address(request)`; settings `proxy_host` (empty means unset) and `proxy_count` (≥ 1), put on
    `app.state`; `--no-proxy-headers` in the Dockerfile; both variables on `backend` in `compose.yaml`;
    `PROXY_COUNT` in `.env.example` with one line on when it is 2.
  - `conftest.py`: `client` and each `new_browser` get their own random address; `new_browser` takes an
    optional `address`.
  - Tests (`test_address.py`):
    - from the proxy, count 1 and 2: the right entry; with one or more forged entries in front, and with
      the forged part in a second header line, the same answer;
    - from another peer (the direct port), with no proxy host set, or when the lookup fails: the header is
      ignored and the peer is used;
    - too few entries or no IP address in the chosen one: the peer;
    - two IPv6 addresses in one /64 are equal, in two /64s they differ; `::ffff:1.2.3.4` equals `1.2.3.4`;
    - `nginx.conf` still sets `X-Forwarded-For $proxy_add_x_forwarded_for`, `compose.yaml` names
      `frontend` as the proxy, and the Dockerfile has `--no-proxy-headers`.
  - depends: none · files: `be/app/modules/auth/address.py`, `be/app/core/config.py`, `be/app/main.py`,
    `be/Dockerfile`, `compose.yaml`, `.env.example`, `be/tests/conftest.py`,
    `be/tests/modules/test_address.py` · parallel: yes · covers: AC9

- [ ] T5: "Change password" in the account menu (section 6), against the contract in plan.md.
  - Tests (`ChangePassword.test.tsx`):
    - in the client and the admin portal: menu item → dialog with three fields → posts exactly
      `current_password` and `new_password` to that portal's address, then a success message and still
      signed in;
    - two different new passwords: a message on the second one and nothing is sent;
    - a 422 on `current_password` or `new_password` shows at that field and keeps the dialog open;
    - a 401 leads to the sign-in page with "Your session has ended";
    - closing after typing asks first; focus returns to the account button.
  - depends: none · files: `fe/portal/ChangePassword.tsx`, `fe/portal/ChangePassword.test.tsx`,
    `fe/portal/UserMenu.tsx` · parallel: yes · covers: AC1, AC2 (screens)

- [ ] T6: "New password" in the user lists (section 6), against the contract in plan.md.
  - Tests (`SetPassword.test.tsx`):
    - for a member and for another admin: the dialog's title names the person, nothing is sent before it is
      confirmed, then `your_password` and `new_password` go to the right address and a message names the
      person;
    - your own row has no such button; a disabled person has one and stays "Disabled";
    - a 422 on either field shows at that field.
  - depends: none · files: `fe/admin/SetPassword.tsx`, `fe/admin/SetPassword.test.tsx`,
    `fe/admin/UserTable.tsx` · parallel: yes · covers: AC4 (screens)

- [ ] T2: Sign-in limits and known browsers (sections 2 and 3).
  - `limits.py` with the two scripts, `is_known`, `remember`, `forget_browsers` and `clear`; `_sign_in`
    uses them in place of `_count_attempt`.
  - Tests (`test_sign_in_limits.py`; arrange high counts by writing the Redis counters directly):
    - email and address: the 6th try is 429 with the right password; the same email from another address
      still works; success clears it;
    - address: 30 failed tries over many emails block the next email there, not another address; a
      success neither clears nor adds to the count;
    - email: 50 failed over many addresses block a new address; a success neither clears nor adds;
    - blocked tries add to no counter: 20 tries from one address leave that email's total at 5;
    - 429 has `Retry-After` between 1 and 900, and the same body for a known and an unknown email;
    - 10 parallel wrong tries: 5 answers 401 and 5 answers 429;
    - a known browser signs in while all three limits are full; its own 6th wrong try is 429, and its
      failures leave the other three counters alone;
    - it is still known after signing out, not known with a score 91 days old, not known for another
      person's email; two people can be known in one browser; a made-up cookie is not known;
    - the cookie is HttpOnly, SameSite=strict, Secure when set so, 90 days, and not set on a failure;
    - AC9 end to end: with the proxy trusted, changing a forged header does not avoid the limit;
    - existing tests in `test_auth.py` pass unmodified.
  - depends: T1 · files: `be/app/modules/auth/limits.py`, `be/app/modules/auth/router.py`,
    `be/tests/modules/test_sign_in_limits.py` · parallel: no · covers: AC7, AC8, AC9

- [ ] T3: Change your own password (section 4).
  - `NewPassword` in `passwords.py`; `sessions.end_all(..., spare=)`, `sessions.start(..., started_at=)`;
    `account.py` with the save function and the own-password check; the two endpoints.
  - Tests (`test_password_change.py`), for both portals where it applies:
    - 11 and 201 characters and the current password again are 422 on `new_password`; 12 and 200 work;
      afterwards only the new password signs in;
    - a wrong current one is 422 on `current_password` and changes nothing; the 5th is 401 and ends this
      session only; a correct one starts the count again;
    - two other browsers get 401 at their next request, the current one keeps its token and works; a
      session started afterwards works; disabling the person later ends the current one too;
    - a cutoff stored in the old form still ends sessions; a session whose start time is before the change
      but which is saved after it is ended;
    - a reset between the check and the save wins: 401 and the reset password stays;
    - other browsers are no longer known, the current one is, also when it was not before;
    - with Redis failing, the password is not changed;
    - activity log: action, actor and target; no old or new password in answers, log lines (`caplog`) or
      the activity log, also on 422.
  - depends: T2 · files: `be/app/modules/auth/account.py`, `be/app/modules/auth/passwords.py`,
    `be/app/modules/auth/sessions.py`, `be/app/modules/auth/router.py`,
    `be/app/modules/organizations/router.py` (`UserIn` only), `be/tests/modules/test_password_change.py` ·
    parallel: no · covers: AC1, AC2, AC3, AC6, AC8

- [ ] T4: Reset by an admin and by the operator (sections 4 and 5).
  - The two admin endpoints and `app/set_password.py`.
  - Tests (`test_password_reset.py`, `test_set_password.py`):
    - member and other admin: 204, all their sessions get 401, the new password works at once although
      their email limits were full, no browser of theirs is known; the acting admin stays signed in;
    - a disabled person stays disabled and cannot sign in with it;
    - own ID is 409; a member's ID at the admins address and the reverse are 404; a client or nobody signed
      in is 401; a new password of the wrong length is 422;
    - a wrong `your_password` is 422 and changes nothing; the 5th ends the acting admin's session, and the
      count is shared with T3's;
    - the command: sets an admin's password with the same effects; refuses a member, an unknown email, two
      different entries, a wrong length and no terminal, each with exit 1 and nothing changed; a password
      given as an argument is refused;
    - activity log: `*.password_set` with who (nobody for the command) and whom; no password in answers,
      log lines, the command's output or the activity log.
  - depends: T3 · files: `be/app/modules/organizations/router.py`, `be/app/set_password.py`,
    `be/app/modules/auth/account.py`, `be/tests/modules/test_password_reset.py`,
    `be/tests/test_set_password.py` · parallel: no · covers: AC4, AC5, AC6

- [ ] T7: Docs and live checks (the orchestrator).
  - `STACK.md`: the operator command, `PROXY_COUNT`, and the server steps of section 7.
  - Local stack: change and reset a password in both portals with the mouse and the keyboard, in light and
    dark and at 1280x680 (L-002, L-003); run the command in a real terminal; restart Redis and check
    `/api/v1/health/ready` and a sign-in (L-001).
  - Addresses, read from the `sign-in-address:*` keys in Redis: a forged header to port 8100 and to 3100
    gives Docker's gateway; with a temporary second nginx in front and a count of 2, a forged header
    gives the caller's address as that nginx saw it.
  - Production, only with the human's OK for the deploy: section 7 in its order, then a wrong sign-in from
    outside with a forged header; the key must hold the real public address.
  - Then `bash scripts/v3.sh`.
  - depends: T4, T5, T6 · files: `STACK.md` · parallel: no · covers: AC5, AC9 (live), AC1–AC8 confirmed
