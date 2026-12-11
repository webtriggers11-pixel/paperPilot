# ADR-0001: Record architecture decisions

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** general

## Confidence

**Level:** High
**Basis:** established industry practice (Nygard ADRs, 2011) and the loop's own need for durable memory between stateless agent sessions.

## Research depth

**Depth:** Quick check

**Sources:**
- https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions (2011-11-15) — original ADR format

## Context and problem

Agent sessions are stateless; chat transcripts are lost. Without a durable
record of *why* choices were made, every session re-litigates settled decisions.

## Decision

Every architecturally significant decision — including micro-decisions like
naming, folder layout, test strategy, dependency policy — becomes one file in
`loop/decisions/NNNN-title.md` using the 0000-template. ADRs are immutable once
Accepted; a change of mind creates a superseding ADR.

## Options considered

1. **ADR files in `loop/decisions/`** — durable, diffable, readable by agents / ~5 min per decision.
2. **Decisions only in chat or commit messages** — rejected: lost between sessions; agents re-litigate.

## Consequences

Agents read `loop/decisions/` at session start and stop proposing rejected
approaches; humans get an audit trail. Costs ~5 minutes per decision.

## Revisit trigger

If retrospectives show ADRs are written but never read (no ADR cited in plans/reviews for a month), simplify the format.
