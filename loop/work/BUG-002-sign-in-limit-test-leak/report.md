# BUG-002 — auth tests fail after more than five test runs in 15 minutes

**Severity:** P2 (tests only; the product is right) · **Opened:** 2026-12-12 · **Size:** S

## What happens

`test_every_failed_sign_in_gets_the_same_answer` and `test_sign_ins_are_audited_without_passwords`
fail with a `429` / a missing `sign_in.failed` event once `verify.sh` has run more than five times
within 15 minutes, which the post-edit hook easily does.

## Cause

Both tests sign in with fixed emails (`nobody@example.com`, `typed-my-password-here`). Sign-in
attempts are counted per email in the shared test Redis for 15 minutes (ATTEMPTS = 5), so the count
carries over from earlier runs. `conftest.py` already gives every made account a new email for this
reason; these two literals were missed.

## Reproduction

Run `bash scripts/verify.sh --quick --layer backend` six times within 15 minutes: the sixth run fails
these two tests. (Seen 2026-12-12 during FEAT-002 T5.)

## Fix

Give the two tests a new unknown email on every run. The tests themselves are the failing tests;
they go green with the fix while the counters from earlier runs are still in Redis.
