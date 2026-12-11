---
name: write-adr
description: Record an architecture decision as an ADR with explicit confidence and research depth. Use whenever a technical choice is made (library, storage, naming, structure, test strategy) or the user says "record this decision".
---

# Write an ADR

1. Copy `loop/decisions/0000-template.md` to `loop/decisions/NNNN-short-kebab-title.md`
   (next number = highest existing + 1). Link the work item ID.
2. Fill EVERY section honestly — the confidence machinery is the point:
   - **Confidence** (High/Medium/Low) + the basis for it.
   - **Research depth**: Deep research (multiple dated sources, listed) /
     Quick check (one authoritative source, linked) / Judgment call (say so).
   - Low confidence or Judgment call → **Revisit trigger is mandatory** and
     consider delegating to the stack-researcher subagent to raise confidence
     before the human approves.
   - **Options considered** — minimum two; a decision with no alternatives
     considered is a Judgment call by definition.
3. Never edit an Accepted ADR. Reverse = new ADR, old one marked
   `Superseded by ADR-NNNN`.
4. If it contradicts CLAUDE.md or STACK.md, update them in the same commit.
5. Append a LOG.md entry: `ADR-NNNN accepted (confidence: X, depth: Y)`.
6. Run `python3 scripts/check_loop.py` — it fails on a missing Level/Depth,
   a Low/Judgment-call ADR without a concrete Revisit trigger, or a
   researched ADR with no source URL.
