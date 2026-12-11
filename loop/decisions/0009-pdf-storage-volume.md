# ADR-0009: Uploaded PDFs are stored on a shared Docker volume

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** FEAT-002

## Confidence

**Level:** Medium
**Basis:** Enough for one machine; hosting has not been chosen.

## Research depth

**Depth:** Judgment call

## Context and problem

The API writes PDFs and the workers read them.

## Options considered

1. **Shared volume behind a small storage class** — nothing new to run; limited to one machine
2. **Object storage now** — rejected: another service before hosting is chosen
3. **PostgreSQL** — rejected: large backups and a heavier database

## Decision

Store files on a volume, named by invoice ID, with all access through one storage class.

## Consequences

Backups must include the volume. Moving to object storage means replacing one class and copying files.

## Revisit trigger

A production host is chosen or a second machine is needed.
