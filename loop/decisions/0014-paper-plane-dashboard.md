# ADR-0014: The portals become a flat dashboard with one signature move, the folding plane

**Status:** Accepted
**Date:** 2026-12-12 · **Deciders:** human asked for a unique, structured dashboard, agent chose the direction · **Work item:** FEAT-003

## Confidence

**Level:** Medium
**Basis:** Checked in Chrome at desktop and phone sizes. Not yet seen by real users.

## Research depth

**Depth:** Quick check

**Sources:**
- https://github.com/emilkowalski/skills (read 2026-12-12) — easing, durations, one entrance per container, no stagger on everyday lists
- https://github.com/pbakaus/impeccable (read 2026-12-12) — a theme lends type, colour, density and one signature move; standard controls stay
- https://github.com/vercel-labs/web-interface-guidelines (read 2026-12-12) — reduced motion, no `transition: all`
- https://registry.npmjs.org/@fontsource/b612/latest (read 2026-12-12) — B612, OFL licence

## Context and problem

The human found the dark, glowing design generic and asked for something unique that reads as a structured dashboard.

## Options considered

1. **A flat paper-and-sky dashboard**: left menu, panels in a grid, an invoice that folds into a paper plane while it uploads
2. **The dark glowing design with more effects** — rejected: more of the generic look
3. **Every screen dressed as an airport (tickets, strips, boards)** — rejected: costume instead of a working tool

## Decision

Flat colour (mint for clients, violet for admins), square corners, B612 for text and Anybody for headings. The folding plane is the one signature move; a split-flap board shows the totals. NumberFlow is removed, ADR-0013 otherwise stands.

## Consequences

Two font packages added; text on the coloured menu uses darker greys so it keeps its contrast.

## Revisit trigger

Users find the plane distracting, or a brand guide arrives.
