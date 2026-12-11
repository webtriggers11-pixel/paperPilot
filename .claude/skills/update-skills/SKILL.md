---
name: update-skills
description: Refresh stack skills and agents against current internet best practices. Use when the user says "update skills", after a major framework upgrade, or if STACK.md's research date is more than ~3 months old.
---

# Update skills from the internet

1. Read `STACK.md` for the stack and last research date.
2. WebSearch each stack piece: "<framework> <new major version> migration",
   "<framework> best practices <current year>", breaking changes, deprecations.
3. Check plugin marketplaces for new/updated <framework> skills worth
   installing instead of maintaining our own.
4. Diff findings against `.claude/skills/*-conventions/` and the STACK SECTION
   of CLAUDE.md. Propose changes to the human BEFORE applying — show what
   changed and the source URL for each claim.
5. On approval: update skills, STACK.md research date, and write an ADR if any
   convention materially changed.
