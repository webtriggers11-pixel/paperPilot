#!/usr/bin/env python3
"""PreToolUse(Write|Edit|MultiEdit|NotebookEdit): no product code without an active, approved work item.

Mechanically enforces CLAUDE.md rules 1-2 (no untracked work; no code before an
approved plan / a reproduced bug). Only edits under apps/ are gated; loop/ state,
docs, and machinery are always editable. Before bootstrap, bootstrap scaffolds
apps/ freely (it registers itself as CHORE-001 once STACK.md is filled).

`gate_reason()` is also used by guard_bash.py, so Bash writes into apps/
(redirects, tee, sed -i, cp/mv, ...) face the same gate as the Write tool.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _common import (active_id, approvals, block, bootstrapped, in_apps, is_machinery, locate, main_root,  # noqa: E402
                     plan_hash, read_input, registry_rows)

ALLOWED = {
    "FEAT": {"planned", "in-progress", "in-review"},
    "BUG": {"triaged", "reproduced", "in-progress", "in-review"},  # triaged: writing the failing test
    "CHORE": {"planned", "in-progress", "in-review"},
}


def gate_reason(path, cwd=None):
    """None if writing `path` is allowed, else the reason it is blocked."""
    root, rel = locate(path, cwd)
    if not root or not in_apps(rel):
        return None

    state_root = main_root(root)
    if not bootstrapped(state_root):
        return None

    item = active_id(state_root)
    if not item:
        return (f"BLOCKED: editing {rel} with no active work item (loop/.active is missing).\n"
                "No untracked work: run the triage skill to get an ID, then write the ID into loop/.active "
                "(e.g. `echo FEAT-004 > loop/.active`) once the item is ready for code.")
    row = registry_rows(state_root).get(item)
    if not row:
        return f"BLOCKED: loop/.active says {item}, but it has no row in loop/REGISTRY.md. Triage it first."

    kind = item.split("-")[0]
    status = row["status"]
    if status not in ALLOWED[kind]:
        need = " or ".join(sorted(ALLOWED[kind]))
        return (f"BLOCKED: {item} is `{status}` in REGISTRY.md; product code needs status {need}.\n"
                + ("Features: spec approved -> planner -> plan approved by the human -> status `planned`."
                   if kind == "FEAT" else "Move the item forward through its flow first."))

    if kind == "FEAT":
        folder = row["folder"].strip("/")
        try:
            with open(os.path.join(state_root, folder, "plan.md")) as f:
                text = f.read()
            # Same line only, a name, and a real date: "**Approved by:** Vivek on 2026-10-04".
            m = re.search(r"\*\*Approved by:\*\*[ \t]*([^\n*·]+)", text)
            val = m.group(1).strip() if m else ""
            approved = bool(folder) and bool(re.match(r"^[^<\s][^<]*\bon\s+\d{4}-\d{2}-\d{2}\b", val))
        except OSError:
            approved = False
        if not approved:
            return (f"BLOCKED: {item} plan.md has no human approval (`**Approved by:** <who> on <YYYY-MM-DD>`).\n"
                    "No code before an approved plan — get the human's approval and record it in plan.md.")
        digest = plan_hash(os.path.join(state_root, folder, "plan.md"))
        recorded = approvals(state_root)
        if (item, digest) not in recorded:
            stale = any(i == item for i, _ in recorded)
            return (f"BLOCKED: {item} has no recorded human approval for the CURRENT plan.md"
                    + (" — the plan changed after it was approved" if stale else "") + ".\n"
                    f"Only the human can give it: show them the plan and ask them to reply `approve {item}` "
                    "(a hook records what they type in loop/APPROVALS.md; you cannot write that file).")
    return None


def approvals_reason(path, cwd=None):
    """loop/APPROVALS.md is written only by record_approval.py, from the human's own message."""
    root, rel = locate(path, cwd)
    if root and rel.lower() == "loop/approvals.md":
        return ("BLOCKED: loop/APPROVALS.md records what the HUMAN typed — no tool may write it. "
                "Ask the human to reply `approve <ID>`.")
    return None


def machinery_reason(path, cwd=None):
    """Why changing `path` needs the human's OK (hooks, settings, verify, CI, CLAUDE.md), else None.
    Off before bootstrap: bootstrap legitimately fills verify.sh, CI, and CLAUDE.md's stack section."""
    root, rel = locate(path, cwd)
    if not root or not is_machinery(rel) or not bootstrapped(main_root(root)):
        return None
    return (f"{rel} is loop machinery (hooks / settings / verify / CI / CLAUDE.md). CLAUDE.md: ask the human "
            "before changing the process or weakening a hook or check.")


def log_overwrite_reason(path, cwd=None):
    """loop/LOG.md is append-only: replacing the whole file is never an append."""
    root, rel = locate(path, cwd)
    if root and rel.lower() == "loop/log.md" and os.path.exists(os.path.join(root, "loop", "LOG.md")):
        return ("BLOCKED: loop/LOG.md is append-only — add the new entry at the bottom with the Edit tool "
                "(or `>>`), never rewrite the file.")
    return None


def verdict(path, cwd=None, tool=None):
    """(exit code, stdout, stderr) for one file edit — the whole hook minus I/O, so tests can call it in-process."""
    if not path:
        return 0, "", ""
    reason = gate_reason(path, cwd) or approvals_reason(path, cwd)
    if not reason and tool == "Write":
        reason = log_overwrite_reason(path, cwd)
    if reason:
        return 2, "", reason
    reason = machinery_reason(path, cwd)
    if reason:  # hand the decision to the human instead of blocking outright
        return 0, json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "ask",
                                                     "permissionDecisionReason": reason}}), ""
    return 0, "", ""


def main():
    data = read_input()
    path = data["tool_input"].get("file_path") or data["tool_input"].get("notebook_path")
    code, out, err = verdict(path, data["cwd"], data.get("tool_name"))
    if out:
        print(out)
    if code:
        block(err)


if __name__ == "__main__":
    main()
