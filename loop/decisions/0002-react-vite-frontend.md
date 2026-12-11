# ADR-0002: The frontend is React with TypeScript and Vite

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** CHORE-001

## Confidence

**Level:** High
**Basis:** The human chose it; versions and tools follow the official Vite template, and the build and tests pass.

## Research depth

**Depth:** Quick check

**Sources:**
- https://www.npmjs.com/package/create-vite (read 2026-12-11) — the react-ts template uses TypeScript 7 and oxlint
- https://vitest.dev/config/sequence (read 2026-12-11) — `--sequence.shuffle` for the shuffled run

## Context and problem

PaperPilot needs a web app for signed-in users working through invoices.

## Options considered

1. **React + Vite, built to static files** — simple to host; no server rendering
2. **Next.js** — rejected: server rendering adds a second server and the app sits behind a login
3. **ESLint instead of oxlint** — rejected: typescript-eslint 8.75 supports TypeScript below 6.1 only

## Decision

Use React 19, TypeScript 7 and Vite 8, linted with oxlint and tested with Vitest, Testing Library and happy-dom.

## Consequences

Static hosting and fast builds. happy-dom is used because jsdom 31 needs Node 24.15 or newer; it is not a real browser, so layout is not tested.

## Revisit trigger

Public pages need search indexing, or a test fails because of a happy-dom gap.
