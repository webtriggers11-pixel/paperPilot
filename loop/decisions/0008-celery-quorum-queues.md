# ADR-0008: Celery runs background jobs on RabbitMQ quorum queues with a dead-letter queue

**Status:** Proposed
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** FEAT-002

## Confidence

**Level:** Medium
**Basis:** The human chose Celery and dead-letter queues, and the Celery documentation describes this setup. Crash behaviour is still to be tested in FEAT-002.

## Research depth

**Depth:** Quick check

**Sources:**
- https://docs.celeryq.dev/en/stable/getting-started/backends-and-brokers/rabbitmq.html (read 2026-12-11) — quorum queues, delivery limit, dead-letter exchange, delayed delivery

## Context and problem

Invoice jobs take seconds to minutes and must survive worker crashes and outages.

## Options considered

1. **Celery with quorum queues** — retries and delays built in; its tasks are not async
2. **Own consumers on aio-pika** — rejected: retries, delays and worker management would have to be written
3. **FastAPI background tasks** — rejected: lost when the API restarts

## Decision

Use one quorum queue per worker type, late acknowledgement, confirmed publishing and a shared dead-letter queue.

## Consequences

A message can be delivered twice, so every task must be safe to repeat. Worker autoscaling does not work with quorum queues; containers are scaled instead.

## Revisit trigger

The FEAT-002 crash test fails, or jobs need multi-step workflows.
