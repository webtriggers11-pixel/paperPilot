# ADR-0011: The interface uses TanStack Query, Motion, Tailwind, Radix and selected Magic UI effects

**Status:** Proposed
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** FEAT-003

## Confidence

**Level:** Medium
**Basis:** The human asked for TanStack Query and modern animated libraries; versions were checked on npm, the combination is not tried yet.

## Research depth

**Depth:** Judgment call

## Context and problem

The app needs a distinctive animated look, accessible controls and live server data.

## Options considered

1. **Radix behaviour with our own styling, Motion and a few copied effects** — distinctive and accessible; more design work
2. **A full component kit such as MUI or unchanged shadcn/ui** — rejected: the default look the human does not want
3. **GSAP for animation** — rejected: Motion fits React state and layout changes better

## Decision

Use these libraries and style everything with our own design tokens.

## Consequences

Copied effects are our code to maintain. Heavy parts are loaded only where needed.

## Revisit trigger

The client bundle passes 300 kB gzipped without the PDF viewer, or animation drops frames on an ordinary laptop.
