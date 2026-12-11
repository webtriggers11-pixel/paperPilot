"""Shared helpers for loop hooks. Stdlib only — hooks must work before bootstrap."""
import functools
import hashlib
import json
import os
import re
import subprocess
import sys

ID_RE = re.compile(r"^(FEAT|BUG|CHORE)-\d{3}$")


def read_input():
    """Hook payload, normalized so malformed input can't crash a hook (a crash = fail-open)."""
    try:
        data = json.load(sys.stdin)
    except Exception:
        data = {}
    if not isinstance(data, dict):
        data = {}
    ti = data.get("tool_input")
    ti = dict(ti) if isinstance(ti, dict) else {}
    for key in ("command", "file_path", "notebook_path"):
        if key in ti and not isinstance(ti[key], str):
            ti[key] = "" if ti[key] is None else str(ti[key])
    data["tool_input"] = ti
    if not isinstance(data.get("cwd"), str):
        data["cwd"] = None
    return data


def framework_root(start):
    """Nearest ancestor of `start` containing loop/framework.md (works inside worktrees)."""
    p = os.path.abspath(start)
    if not os.path.isdir(p):
        p = os.path.dirname(p)
    return _framework_root_dir(p)


@functools.lru_cache(maxsize=256)
def _framework_root_dir(p):
    while True:
        if os.path.isfile(os.path.join(p, "loop", "framework.md")):
            return p
        parent = os.path.dirname(p)
        if parent == p:
            return None
        p = parent


TOP_DIRS = ("apps", "loop", "scripts", ".claude", ".github")
# Machinery the agent must not change silently (CLAUDE.md: "ask the human before weakening a hook / check").
MACHINERY = (".claude/hooks/", ".claude/settings.json", "scripts/", ".github/workflows/", "claude.md")


def locate(path, cwd=None):
    """(framework root, path relative to it with `/` separators) or (None, None).

    Symlinks are resolved and the top-level folder's case is normalized, so
    `APPS/x` (case-insensitive disks) and a symlink into apps/ are still apps/.
    """
    path = os.path.realpath(os.path.join(cwd or os.getcwd(), os.path.expanduser(path)))
    root = framework_root(path)
    if not root:
        return None, None
    parts = os.path.relpath(path, root).split(os.sep)
    canon = parts[0].lower()
    if parts[0] != canon and canon in TOP_DIRS:
        try:
            if os.path.samefile(os.path.join(root, parts[0]), os.path.join(root, canon)):
                parts[0] = canon
        except OSError:
            pass
    return root, "/".join(parts)


def in_apps(rel):
    return rel == "apps" or (rel.startswith("apps/") and rel != "apps/README.md")


def is_machinery(rel):
    low = rel.lower()
    return any(low == m or (m.endswith("/") and low.startswith(m)) for m in MACHINERY)


def plan_hash(path):
    """Short hash of a plan.md, ignoring its own `**Approved by:**` line (written after approval). None if unreadable."""
    try:
        with open(path) as f:
            body = [l.rstrip() for l in f.read().splitlines() if "**Approved by:**" not in l]
    except OSError:
        return None
    return hashlib.sha256("\n".join(body).strip().encode()).hexdigest()[:12]


def approvals(state_root):
    """{(ID, plan hash)} recorded by record_approval.py from what the human typed."""
    out = set()
    try:
        with open(os.path.join(state_root, "loop", "APPROVALS.md")) as f:
            for line in f:
                m = re.match(r"^- ((?:FEAT|BUG|CHORE)-\d{3}) · plan ([0-9a-f]{12})\b", line)
                if m:
                    out.add((m.group(1), m.group(2)))
    except OSError:
        pass
    return out


def expect_red_valid(state_root):
    """loop/.expect-red only silences V1 while a BUG is actually being reproduced."""
    item = active_id(state_root)
    return bool(item and item.startswith("BUG-")
                and registry_rows(state_root).get(item, {}).get("status") in ("triaged", "reproduced"))


@functools.lru_cache(maxsize=32)
def main_root(root):
    """The primary checkout. Worktrees share loop/.active and REGISTRY with it."""
    try:
        def rev_parse(*args):
            return subprocess.run(["git", "rev-parse", *args], cwd=root,
                                  capture_output=True, text=True, timeout=5).stdout.strip()
        common = rev_parse("--path-format=absolute", "--git-common-dir")
        top = rev_parse("--show-toplevel")
        if common and top:
            # Same offset inside the main checkout (handles the framework living in a monorepo subdir).
            # realpath: git reports /private/var/... where the hook may see /var/... (macOS symlinks).
            offset = os.path.relpath(os.path.realpath(root), os.path.realpath(top))
            candidate = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(common)), offset))
            if os.path.isfile(os.path.join(candidate, "loop", "framework.md")):
                return candidate
    except Exception:
        pass
    return root


def bootstrapped(root):
    try:
        with open(os.path.join(root, "STACK.md")) as f:
            return "{{" not in f.read()
    except OSError:
        return False


def registry_rows(root):
    """{ID: {"status": ..., "folder": ...}} from loop/REGISTRY.md (example rows skipped)."""
    rows = {}
    try:
        with open(os.path.join(root, "loop", "REGISTRY.md")) as f:
            lines = f.read().splitlines()
    except OSError:
        return rows
    for line in lines:
        if not line.startswith("|"):
            continue
        cells = [c.strip().strip("`") for c in line.strip().strip("|").split("|")]
        if cells and ID_RE.match(cells[0]):
            rows[cells[0]] = {
                "title": cells[1] if len(cells) > 1 else "",
                "status": cells[2] if len(cells) > 2 else "",
                "folder": cells[6] if len(cells) > 6 else "",
            }
    return rows


def active_id(root):
    try:
        with open(os.path.join(root, "loop", ".active")) as f:
            return f.read().strip().split()[0]
    except (OSError, IndexError):
        return None


def block(msg):
    """Exit 2: Claude Code blocks the action and shows `msg` to the agent."""
    print(msg, file=sys.stderr)
    sys.exit(2)
