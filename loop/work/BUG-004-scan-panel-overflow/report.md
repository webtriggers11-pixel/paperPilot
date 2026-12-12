# BUG-004 — the scan panel overlaps and spills out on shorter windows

**Severity:** P2 · **Opened:** 2026-12-12 · **Size:** S · reported with a screenshot (admin invoice page, 1210x756)

## What happens
- "Open the PDF" sits on top of the dotted progress track.
- The stage labels ("Received 345 minutes") hang below the panel.
- Long waits read "345 minutes" instead of hours.

## Cause
The panel has a fixed height on wide screens. The controls row has `min-h-11`, which replaces the
automatic minimum height of a flex item, so when it wraps onto two lines it is squeezed to one line
and its second line lands on the track. The preview keeps a 24rem minimum, so the panel's contents
are taller than the panel. `duration()` knows only seconds and minutes.

## Fix
Controls and track never shrink; the preview gives up height instead; controls are icon buttons on one
line; durations go up to hours and days. Failing test: `duration()` for 345 minutes says "6 hours".
