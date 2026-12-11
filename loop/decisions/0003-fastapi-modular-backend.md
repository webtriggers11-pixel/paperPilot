# ADR-0003: The backend is one FastAPI application split into modules

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** CHORE-001

## Confidence

**Level:** High
**Basis:** The human chose FastAPI and asked to build module by module; the layout follows the framework documentation.

## Research depth

**Depth:** Quick check

**Sources:**
- https://fastapi.tiangolo.com/tutorial/bigger-applications/ (read 2026-12-11) — one APIRouter per area
- https://fastapi.tiangolo.com/async/ (read 2026-12-11) — plain `def` endpoints run in a thread pool

## Context and problem

Invoice reading needs Python document and AI libraries, and features will arrive one module at a time.

## Options considered

1. **FastAPI, one application, `app/modules/<name>/`** — simple to run; module boundaries rely on discipline
2. **NestJS** — rejected: weaker OCR and document libraries
3. **One service per module** — rejected: deployment and data consistency cost with no need yet

## Decision

Build one FastAPI application on Python 3.13 with a folder per module and shared code in `app/core/`; lock dependencies with hashes using pip-tools.

## Consequences

One deployment and one database. Long work must go to a queue so requests stay fast.

## Revisit trigger

A module needs to scale or be released on its own.
