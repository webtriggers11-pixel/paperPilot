#!/usr/bin/env python3
"""PostToolUse(Write|Edit|MultiEdit): V1 feedback after every product-code edit.

- Only edits under apps/ trigger it (editing LOG.md or a spec never runs tests).
- Skipped before bootstrap (verify.sh has nothing to run yet).
- Skipped while loop/.expect-red exists AND the active item is a BUG in `triaged`/`reproduced`
  (fix-bug step 2: the failing test is the point). A stray .expect-red is ignored.
- Runs `verify.sh --quick` — narrowed to `--layer <edited layer>` when verify.sh has steps named
  `<layer>-*` — and shows the tail of the output, so the agent sees WHAT failed.
"""
import os
import re
import subprocess
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _common import block, bootstrapped, expect_red_valid, in_apps, locate, main_root, read_input  # noqa: E402

TAIL = 40


def main():
    data = read_input()
    path = data.get("tool_input", {}).get("file_path") or data.get("tool_input", {}).get("notebook_path")
    if not path:
        return
    root, rel = locate(path, data.get("cwd"))
    if not root or not in_apps(rel):
        return
    if not bootstrapped(root):
        return
    state_root = main_root(root)
    # .expect-red only counts while a BUG is mid-reproduction; a stray one must not switch V1 off.
    if os.path.exists(os.path.join(state_root, "loop", ".expect-red")) and expect_red_valid(state_root):
        return

    # Speed: run only the edited layer's quick steps when verify.sh names them `<layer>-*`
    # (bootstrap's convention). Anything else falls back to the whole quick tier.
    cmd = ["bash", "scripts/verify.sh", "--quick"]
    layer = rel.split("/")[1] if rel.count("/") >= 2 else ""
    try:
        with open(os.path.join(root, "scripts", "verify.sh")) as f:
            text = f.read()
        if layer and "--layer" in text and re.search(rf"^\s*(?:full_only\s*&&\s*)?step\s+{re.escape(layer)}-", text, re.M):
            cmd += ["--layer", layer]
    except OSError:
        pass

    try:
        proc = subprocess.run(
            cmd, cwd=root,
            capture_output=True, text=True, timeout=540,
        )
    except subprocess.TimeoutExpired:
        block("verify.sh --quick timed out after 9 minutes — the quick tier must stay fast; check STACK steps.")
    if proc.returncode != 0:
        out = (proc.stdout + proc.stderr).strip().splitlines()
        block(
            "V1: `verify.sh --quick` is failing after this edit — failure is feedback, fix it before moving on.\n"
            + "\n".join(out[-TAIL:])
        )


if __name__ == "__main__":
    main()
