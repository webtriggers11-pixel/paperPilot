# ADR-0007: Sign-in uses server-side sessions in Redis

**Status:** Proposed
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** FEAT-001

## Confidence

**Level:** High
**Basis:** A long-established pattern that fits one web app on one origin.

## Research depth

**Depth:** Judgment call

## Context and problem

Disabling a user or organization must end access at once, and the browser must not expose the token to scripts.

## Options considered

1. **Random token in an HttpOnly cookie, session in Redis** — can be ended at once; one Redis read per request
2. **JWT** — rejected: stays valid until it expires unless a block list is added
3. **Token in browser storage** — rejected: readable by any injected script

## Decision

Keep sessions in Redis for 12 hours and store only a hash of the token.

## Consequences

Losing Redis data signs everyone out. Passwords use Argon2.

## Revisit trigger

An outside system or mobile app needs API access.
