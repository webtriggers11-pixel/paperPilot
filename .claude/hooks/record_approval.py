#!/usr/bin/env python3
"""UserPromptSubmit: record a plan approval that only the HUMAN can give.

`**Approved by:**` in plan.md is a line the agent writes, so on its own it
proves nothing. This hook fires on what the human types: a sentence that plainly says
"approve" (approved / lgtm) and names a FEAT id — not a question, a negation, or
an "if" — appends a record to
loop/APPROVALS.md together with the hash of the plan as it is right now.
gate_apps_edit.py requires a record whose hash matches the current plan.md, so:

- the agent cannot approve its own plan (every tool write to APPROVALS.md is blocked);
- an approval given before the plan was written (e.g. "approve" for the spec)
  or before it was rewritten does not carry over — the changed plan needs a new one.

Stdout is added to the agent's context, so it knows the approval landed (or why not).
"""
import os
import re
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from _common import framework_root, main_root, plan_hash, read_input, registry_rows  # noqa: E402

APPROVE = re.compile(r"\b(approve|approved|approving|lgtm)\b", re.I)
# A sentence that negates, conditions, or asks is not an approval ("haven't approved", "if I approve", "approve?").
HEDGE = re.compile(r"\b(not|no|never|without|before|until|unless|if|whether|when|should|would|could|can|cannot|"
                   r"\w+n['’]?t)\b", re.I)
PLAN_ID = re.compile(r"\bFEAT-\d{3}\b", re.I)


def approving_sentences(prompt):
    """The sentences of the prompt that plainly approve something."""
    out = []
    for sentence in re.findall(r"[^.!?\n]+[.!?]?", prompt):
        if APPROVE.search(sentence) and not sentence.rstrip().endswith("?") and not HEDGE.search(sentence):
            out.append(sentence)
    return out


def main():
    data = read_input()
    prompt = data.get("prompt")
    if not isinstance(prompt, str):
        return
    said = approving_sentences(prompt)
    if not said:
        return
    ids = sorted({m.upper() for s in said for m in PLAN_ID.findall(s)})  # the ID must be in the approving sentence
    root = framework_root(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd())
    if not root:
        return
    root = main_root(root)
    rows = registry_rows(root)
    if not ids:
        waiting = [i for i, r in rows.items() if i.startswith("FEAT-") and r["status"] in ("triaged", "specced")]
        if waiting:
            print("[loop] No plan approval was recorded: the message names no item. A plan is approved only by the "
                  f"human typing e.g. `approve {waiting[0]}`. (Spec approval needs no record.)")
        return
    try:
        who = subprocess.run(["git", "config", "user.name"], cwd=root, capture_output=True, text=True,
                             timeout=5).stdout.strip() or "human"
    except Exception:
        who = "human"
    out = []
    for item in ids:
        row = rows.get(item)
        digest = plan_hash(os.path.join(root, row["folder"].strip("/"), "plan.md")) if row and row["folder"] else None
        if not digest:
            out.append(f"[loop] {item}: nothing to approve yet — no registry row or no plan.md.")
            continue
        path = os.path.join(root, "loop", "APPROVALS.md")
        new = not os.path.exists(path)
        with open(path, "a") as f:
            if new:
                f.write("# APPROVALS — written only by .claude/hooks/record_approval.py when the human types an approval\n\n")
            f.write(f"- {item} · plan {digest} · {time.strftime('%Y-%m-%d %H:%M')} · {who}\n")
        out.append(f"[loop] Recorded the human's approval of {item}'s plan.md as it is now (plan {digest}). Write "
                   f"`**Approved by:** {who} on {time.strftime('%Y-%m-%d')}` in plan.md and move the item to `planned`. "
                   "Changing plan.md afterwards voids this approval.")
    print("\n".join(out))


if __name__ == "__main__":
    main()
