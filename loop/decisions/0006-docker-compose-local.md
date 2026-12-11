# ADR-0006: Docker Compose runs the whole stack locally

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** CHORE-001

## Confidence

**Level:** Medium
**Basis:** The human asked for Docker; the full stack was built, started and tested locally. Production hosting has not been decided.

## Research depth

**Depth:** Judgment call

## Context and problem

Five services must start the same way on every machine, next to other projects that use the usual ports.

## Options considered

1. **One `compose.yaml` for all services** — one command; images are rebuilt after code changes
2. **Docker only for data services** — rejected: the human wants both applications in Docker

## Decision

Run all services from `compose.yaml` on their own localhost ports, as non-root application containers, with passwords in an uncommitted `.env`.

## Consequences

nginx serves the frontend and forwards `/api`, so the browser sees one origin. Live reload uses the Vite dev server.

## Revisit trigger

A production host is chosen, or rebuilding images slows daily work.
