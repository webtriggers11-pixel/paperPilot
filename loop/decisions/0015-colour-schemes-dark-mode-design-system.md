# ADR-0015: Colour roles with three schemes in light and dark, documented as a living design system

**Status:** Accepted
**Date:** 2026-12-12 · **Deciders:** human asked for dark and light mode, smoother palettes and a reusable design system; agent chose the structure · **Work item:** FEAT-003

## Confidence

**Level:** High
**Basis:** Contrast measured for every text pair in all six combinations (lowest 4.85:1); every page checked at 1440x900, 1280x720 and 390x844 in light and dark; a test keeps the light and dark sets complete.

## Research depth

**Depth:** Quick check

**Sources:**
- https://www.figma.com/blog/illuminating-dark-mode/ (read 2026-12-12) — dark mode remaps colours rather than inverting them
- https://muz.li/blog/dark-mode-design-systems-a-complete-guide-to-patterns-tokens-and-hierarchy/ (read 2026-12-12) — raised surfaces are lighter in the dark; at least four surface levels
- https://eufemia.dnb.no/uilib/usage/customisation/theming/design-tokens/dark-mode (read 2026-12-12) — semantic tokens stay the same, only the colour scheme changes
- https://skills.sh/nickcrew/claude-ctx-plugin/design-system-architecture (read 2026-12-12) — tokens, component APIs and documentation as one system

## Context and problem

The human wanted light and dark mode, better colours, no unwanted scrolling and a design system to build future screens from.

## Options considered

1. **Role tokens in CSS, switched by `data-theme` and `data-mode` on `<html>`, plus a living page in the app and a DESIGN.md generated from the stylesheet**
2. **Tailwind `dark:` classes on every element** — rejected: doubles every class and misses any element someone forgets
3. **Storybook** — rejected: a new dependency and a second place that drifts from the real pages

## Decision

Option 1. Components use roles (`bg-white`, `text-slate`, `bg-accent`, ...). Schemes Harbour (default), Paper and Ember, each light and dark; "Device" follows the computer. Choices are kept in the browser. The design system lives at /admin/design-system with the real components, and in `apps/frontend/DESIGN.md`.

## Consequences

A new colour needs entries in `@theme`, the light block and the dark block; `src/ui/theme.test.ts` fails otherwise. Documents (the invoice scan) stay white in the dark.

## Revisit trigger

A brand guide arrives, or people ask for the choice to follow them across devices (then store it on the user).
