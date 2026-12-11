# ADR-0004: PostgreSQL stores data, Redis caches and RabbitMQ carries jobs

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** CHORE-001

## Confidence

**Level:** Medium
**Basis:** The human chose all three. Connections and recovery after an outage were tested locally; queue behaviour was not researched yet.

## Research depth

**Depth:** Quick check

**Sources:**
- https://www.postgresql.org/support/versioning/ (read 2026-12-11) — 18 is supported until November 2030
- https://hub.docker.com/_/rabbitmq (read 2026-12-11) — current 4.4 image

## Context and problem

Invoices need a relational store that separates customers, short-lived shared state, and background jobs that survive a crash.

## Options considered

1. **PostgreSQL 18 + Redis 8 + RabbitMQ 4** — each tool fits its job; three services to run
2. **PostgreSQL 19** — rejected for now: released 2026-11-19, three weeks before this decision
3. **Redis for queues too** — rejected: the human wants RabbitMQ with dead-letter queues

## Decision

Use PostgreSQL 18, Redis 8.8 and RabbitMQ 4.4. Redis never holds the only copy of business data.

## Consequences

The API starts even when a service is down and reports it on `/api/v1/health/ready`. Retry and dead-letter rules get their own ADR with the first feature that queues work.

## Revisit trigger

The first queued feature is planned (choose queue type, retries and dead-lettering), or PostgreSQL 19 has had two minor releases.
