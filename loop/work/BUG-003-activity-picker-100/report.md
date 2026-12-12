# BUG-003 — the Activity organization picker stops at 100

**Severity:** P2 · **Opened:** 2026-12-12 · **Size:** S

## What happens
The Activity page fills its organization list with one request, `/admin/organizations?limit=100`.
The 101st organization and every one after it cannot be chosen, and nothing says so.

## Fix
Pick the organization by typing part of its name: the list is searched on the server, 20 at a time.
The failing test: typing a name sends `search=` to the API and shows the match.
