#!/usr/bin/env python3
"""Stop: remind the HUMAN (once per session) when work happened but no handoff did.

Non-blocking by design — Stop fires after every turn, and forcing a handoff
mid-task would be worse than forgetting one. Shows a systemMessage instead.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _common import framework_root, main_root, read_input  # noqa: E402


def mtime(p):
    try:
        return os.path.getmtime(p)
    except OSError:
        return 0


def main():
    data = read_input()
    if data.get("stop_hook_active"):
        return
    root = framework_root(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd())
    if not root:
        return
    loop = os.path.join(main_root(root), "loop")
    start = mtime(os.path.join(loop, ".session-start"))
    reminded = os.path.join(loop, ".handoff-reminded")
    if not start or os.path.exists(reminded):
        return
    worked = max(mtime(os.path.join(loop, "LOG.md")), mtime(os.path.join(loop, "REGISTRY.md"))) > start
    handed_off = mtime(os.path.join(loop, "HANDOFF.md")) > start
    if worked and not handed_off:
        open(reminded, "w").close()
        print(json.dumps({"systemMessage":
            "Loop: work was logged this session but loop/HANDOFF.md is unchanged — say \"wrap up\" before you leave."}))


if __name__ == "__main__":
    main()
