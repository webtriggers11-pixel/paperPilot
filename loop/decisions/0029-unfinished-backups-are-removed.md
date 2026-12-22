# ADR-0029: The next backup removes unfinished ones

**Status:** Accepted
**Date:** 2026-12-22 · **Deciders:** human ("yes to all" to: may the backup service delete unfinished `.tmp-*` folders left by a hard kill or power cut) · **Work item:** BUG-016
**Amends:** ADR-0024 and, through it, ADR-0019 (one more listed exception).

## Confidence

**Level:** High
**Basis:** Only one backup runs at a time, under a lock, so a temporary folder found while holding it has no owner.

## Research depth

**Depth:** Judgment call

## Context and problem

A hard kill or a power cut leaves a run's temporary folder, up to a full copy of the data. Nothing removed it, and repeated ones could fill the disk.

## Options considered

1. **Remove them at the start of the next run, under the lock** — chosen
2. **Remove them by hand** — rejected: nobody looks until the disk is full

## Decision

After taking the lock, a nightly or pre-migrate run removes real folders directly in the backup folder named `.tmp-nightly-` or `.tmp-premigrate-` and six characters. Links and every other name are left alone. Each removal is one log line.

## Consequences

An unfinished copy cannot be inspected after the next run. It never was a usable backup.

## Revisit trigger

Backups may run at the same time, or anything else writes to the backup folder.
