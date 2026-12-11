#!/usr/bin/env python3
"""SessionStart: inject where-we-are context so resuming needs no prompt.

Prints (stdout -> added to the agent's context): bootstrap status, the active
item, open registry items, HANDOFF.md's next safe action, and active lessons.
Also stamps loop/.session-start for the Stop-hook handoff reminder.
"""
import os
import re
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from _common import (active_id, bootstrapped, expect_red_valid, framework_root, main_root, read_input,  # noqa: E402
                     registry_rows)

CLOSED = {"done", "wontfix", "duplicate"}

MAX_LESSONS = 15


def section(text, heading):
    m = re.search(rf"^## {re.escape(heading)}\s*\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    return m.group(1).strip() if m else ""


def main():
    data = read_input()
    root = framework_root(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd())
    if not root:
        return
    root = main_root(root)
    try:
        with open(os.path.join(root, "loop", ".session-start"), "w") as f:
            f.write(str(time.time()))
        for stale in (".handoff-reminded",):
            p = os.path.join(root, "loop", stale)
            if os.path.exists(p):
                os.remove(p)
    except OSError:
        pass

    out = ["[loop] Session context (auto-injected by .claude/hooks/session_start.py)"]
    if not bootstrapped(root):
        out.append("- STACK.md still has {{placeholders}}: run the bootstrap skill before anything else.")
    else:
        try:  # core.hooksPath is per-clone: a fresh clone silently has no commit-msg check
            r = subprocess.run(["git", "config", "--get", "core.hooksPath"], cwd=root, capture_output=True,
                               text=True, timeout=5)
            inside = subprocess.run(["git", "rev-parse", "--git-dir"], cwd=root, capture_output=True, timeout=5)
            if inside.returncode == 0 and r.stdout.strip() != "scripts/git-hooks":
                out.append("- WARNING: the commit-msg hook is NOT installed in this clone — run "
                           "`git config core.hooksPath scripts/git-hooks`.")
        except Exception:
            pass

    rows = registry_rows(root)
    act = active_id(root)
    if os.path.exists(os.path.join(root, "loop", ".expect-red")):
        out.append("- WARNING: loop/.expect-red exists — the post-edit verify hook is OFF while you reproduce the "
                   "active bug; `rm loop/.expect-red` as soon as the fix is green." if expect_red_valid(root) else
                   "- WARNING: stale loop/.expect-red (no BUG is mid-reproduction) — it is ignored; `rm loop/.expect-red`.")
    if act:
        out.append(f"- Active item (loop/.active): {act} — {rows.get(act, {}).get('status', 'NOT IN REGISTRY')}")
    open_items = [f"{i} [{r['status']}] {r['title']}" for i, r in rows.items() if r["status"] not in CLOSED]
    if open_items:
        out.append("- Open items: " + "; ".join(open_items[:10]) + (" ..." if len(open_items) > 10 else ""))

    try:
        with open(os.path.join(root, "loop", "HANDOFF.md")) as f:
            handoff = f.read()
        nxt = section(handoff, "Next safe action")
        if nxt:
            out.append("- HANDOFF next safe action: " + " ".join(nxt.split())[:400])
        blockers = section(handoff, "Blockers")
        if blockers and blockers.strip("—- \n"):
            out.append("- HANDOFF blockers: " + " ".join(blockers.split())[:300])
    except OSError:
        pass

    try:
        with open(os.path.join(root, "loop", "LESSONS.md")) as f:
            text = f.read()
        lessons = []
        for m in re.finditer(r"^## (L-\d{3}) — (.+?)\n(.*?)(?=^## |\Z)", text, re.S | re.M):
            if re.search(r"^- \*\*Status:\*\* active", m.group(3), re.M):
                rule = re.search(r"^- \*\*Rule:\*\* (.+)$", m.group(3), re.M)
                lessons.append(f"  {m.group(1)}: {rule.group(1) if rule else m.group(2)}")
        if lessons:
            out.append("- Active lessons (loop/LESSONS.md) — obey these:")
            out.extend(lessons[:MAX_LESSONS])
    except OSError:
        pass

    print("\n".join(out))


if __name__ == "__main__":
    main()
