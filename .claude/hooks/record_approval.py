#!/usr/bin/env python3
"""UserPromptSubmit: record a plan approval that only the HUMAN can give.

`**Approved by:**` in plan.md is a line the agent writes, so on its own it
proves nothing. This hook records only a line the human typed that is exactly
`approve FEAT-NNN` (any case). Prompts that carry a message of an agent, another session or a
background task, or pasted text, record nothing: they arrive through the same event (BUG-015).
A record goes to loop/APPROVALS.md together with the hash of the plan as it is right now.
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

COMMAND = re.compile(r"^[ \t]*`?approve[ \t]+(FEAT-\d{3})[ \t]*`?\.?[ \t]*\r?$", re.I | re.M)
# What the harness puts around text the human did not type.
NOT_TYPED = re.compile(r"<(agent-message|task-notification|cross-session-message|teammate-message|system-reminder|pasted_content)\b|"
                       r"\[SYSTEM NOTIFICATION|^Another Claude session sent a message", re.I | re.M)
MENTION = re.compile(r"\b(approv\w*|lgtm)\b", re.I)


def main():
    data = read_input()
    prompt = data.get("prompt")
    if not isinstance(prompt, str):
        return
    if NOT_TYPED.search(prompt):
        if COMMAND.search(prompt):
            print("[loop] No plan approval was recorded: this message holds text the human did not type. "
                  "A human approves by sending `approve FEAT-NNN` as a message of its own.")
        return
    ids = sorted({m.upper() for m in COMMAND.findall(prompt)})
    if not ids and not MENTION.search(prompt):
        return
    root = framework_root(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd())
    if not root:
        return
    root = main_root(root)
    rows = registry_rows(root)
    if not ids:
        named = {m.upper() for m in re.findall(r"\bFEAT-\d{3}\b", prompt, re.I)}
        waiting = [i for i in sorted(named) if i in rows and rows[i]["status"] != "done"] or [i for i, r in rows.items() if i.startswith("FEAT-") and r["status"] in ("triaged", "specced")]
        if waiting:
            print("[loop] No plan approval was recorded. A plan is approved only by the human typing e.g. "
                  f"`approve {waiting[0]}` on a line of its own. (Spec approval needs no record.)")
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
