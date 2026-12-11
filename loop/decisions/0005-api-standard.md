# ADR-0005: The API uses versioned paths, RFC 9457 errors and request IDs

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** CHORE-001

## Confidence

**Level:** High
**Basis:** RFC 9457 is a published standard, and the contract is covered by tests.

## Research depth

**Depth:** Quick check

**Sources:**
- https://www.rfc-editor.org/rfc/rfc9457 (2023-07) — problem details for HTTP APIs

## Context and problem

Every module needs the same rules for paths, errors and tracing, set before the first feature.

## Options considered

1. **`/api/v1` + RFC 9457 + `X-Request-ID`** — standard and tool-friendly; slightly longer error bodies
2. **FastAPI default errors** — rejected: the shape differs between error kinds and echoes rejected input

## Decision

All endpoints live under `/api/v1`, all errors are `application/problem+json` with a `request_id`, and every response has `X-Request-ID`.

## Consequences

Clients handle one error shape. Rejected input is never returned, because it may contain invoice data or secrets.

## Revisit trigger

An outside client needs a breaking change, which starts `/api/v2`.
