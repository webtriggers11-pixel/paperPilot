# ADR-0013: three.js for the paper scene, NumberFlow for rolling numbers, own chart

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human asked for animation libraries, agent chose them · **Work item:** FEAT-003

## Confidence

**Level:** Medium
**Basis:** Built and checked in real Chrome on desktop and phone sizes. Not tried on slow phones, Safari or Firefox.

## Research depth

**Depth:** Quick check

**Sources:**
- https://registry.npmjs.org/three/latest (read 2026-12-11) — current version
- https://registry.npmjs.org/@react-three/fiber/latest (read 2026-12-11) — supported React versions
- https://registry.npmjs.org/@number-flow/react/latest (read 2026-12-11) — supported React versions

`npm audit` found no vulnerabilities.

## Context and problem

The human found the portals not attractive enough and asked for modern animation with libraries.

## Options considered

1. **three.js with React Three Fiber** — real depth, light and bending paper; a large download
2. **CSS 3D transforms** — rejected: the first version used them, and the sheets looked flat
3. **A chart library** — rejected: one small column chart does not justify another dependency

## Decision

Draw the sheets with three.js, loaded as a separate file after the page. Roll numbers with NumberFlow. Build the 14-day chart from plain elements, with a table for screen readers.

## Consequences

The scene stops when it is off the screen, is one still picture with reduced motion, and is replaced by the flat sheets where WebGL is missing. Version 9 of React Three Fiber logs a deprecation warning for `THREE.Clock` and does not allow React 19.4 yet.

## Revisit trigger

Users report slow or hot devices, or the scene's file grows past 300 KB compressed.
