#!/usr/bin/env python3
"""Loop linter — verifies the PROCESS state, the way tests verify the product.

Called by scripts/verify.sh (first step) and by CI. Stdlib only.
Usage: python3 scripts/check_loop.py [--base <git-ref>]
  --base REF   also check committed history since REF (CI: the PR base branch)

Checks: registry rows (IDs, statuses, folders, close dates), work folders,
V2/V3 evidence in the LOG for every done item,
loop/.active, ADR required fields, LESSONS.md format, LOG.md append-only (git),
placeholders after bootstrap, that verify.sh tests every apps/ layer, and that
agent/skill frontmatter is loadable.
Errors fail the run; warnings print but pass.
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ID_RE = re.compile(r"^(FEAT|BUG|CHORE)-\d{3}$")
STATUSES = {
    "FEAT": ["triaged", "specced", "planned", "in-progress", "in-review", "done"],
    "BUG": ["triaged", "reproduced", "in-progress", "in-review", "done"],
    "CHORE": ["triaged", "planned", "in-progress", "in-review", "done"],
}
TERMINAL = {"wontfix", "duplicate"}
DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
PLACEHOLDER_RE = re.compile(r"\{\{[A-Z][A-Z0-9_]*")
# Items closed on/after this date must show V2 + V3 evidence in LOG.md (older history is grandfathered).
EVIDENCE_SINCE = "2026-12-03"
TEST_STEP_RE = re.compile(r"^\s*(?:full_only\s*&&\s*)?step\s+\S*(?:test|spec|unit|e2e|integration)\S*\s", re.I)

errors, warnings = [], []


def p(*parts):
    return os.path.join(ROOT, *parts)


def read(*parts):
    try:
        with open(p(*parts)) as f:
            return f.read()
    except OSError:
        return None


def git(*args):
    try:
        r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, timeout=20)
        return r.stdout if r.returncode == 0 else None
    except Exception:
        return None


def check_registry():
    text = read("loop", "REGISTRY.md")
    if text is None:
        errors.append("loop/REGISTRY.md missing")
        return {}
    rows = {}
    for n, line in enumerate(text.splitlines(), 1):
        if not line.startswith("|"):
            continue
        cells = [c.strip().strip("`") for c in line.strip().strip("|").split("|")]
        first = cells[0]
        if not first or first.startswith(("ID", "-", "_")):
            continue
        if not ID_RE.match(first):
            errors.append(f"REGISTRY.md:{n}: bad ID '{first}' (want FEAT-NNN / BUG-NNN / CHORE-NNN)")
            continue
        if len(cells) < 8:
            errors.append(f"REGISTRY.md:{n}: {first} has {len(cells)} columns, need 8")
            continue
        if first in rows:
            errors.append(f"REGISTRY.md:{n}: duplicate ID {first}")
        kind, status, closed, folder = first.split("-")[0], cells[2], cells[5], cells[6].strip("/")
        if status not in STATUSES[kind] and status not in TERMINAL:
            errors.append(f"REGISTRY.md:{n}: {first} status '{status}' not in {STATUSES[kind] + sorted(TERMINAL)}")
        if status in {"done"} | TERMINAL and not DATE_RE.search(closed):
            errors.append(f"REGISTRY.md:{n}: {first} is {status} but has no Closed date")
        if not folder or not os.path.isdir(p(folder)):
            errors.append(f"REGISTRY.md:{n}: {first} folder '{folder}' does not exist")
        elif not os.path.basename(folder).startswith(first + "-"):
            errors.append(f"REGISTRY.md:{n}: {first} folder '{folder}' is not named {first}-<slug>")
        rows[first] = {"status": status, "folder": folder, "closed": closed}
    return rows


def check_done_evidence(rows):
    """Invariant 2, "no unproven done": a done item needs a V2 approval and a V3 pass in the LOG."""
    log = read("loop", "LOG.md") or ""
    entries = re.split(r"^## ", log, flags=re.M)[1:]
    for item, r in rows.items():
        closed = DATE_RE.search(r["closed"])
        if r["status"] != "done" or not closed or closed.group(0) < EVIDENCE_SINCE:
            continue
        mine = "\n".join(e for e in entries if re.search(rf"\b{item}\b", e.split("\n", 1)[0]))
        if item.startswith("FEAT-") and not re.search(rf"^- {item} · plan [0-9a-f]{{12}}\b", read("loop", "APPROVALS.md") or "", re.M):
            errors.append(f"{item} is done but loop/APPROVALS.md has no human approval of its plan "
                          f"(the human types `approve {item}`; a hook records it)")
        missing = [tag for tag in ("V2:approve", "V3:pass") if tag not in mine]
        if missing:
            errors.append(f"{item} is done but loop/LOG.md has no `{'` / `'.join(missing)}` tag in an entry headed "
                          f"with {item} — no unproven done (run the missing checkpoint and log its Tags)")
        elif item.startswith("BUG-") and "regression-guard:proven" not in mine:
            warnings.append(f"{item} is done without `regression-guard:proven` in the LOG — say why in report.md")


def check_work_folders(rows):
    work = p("loop", "work")
    if not os.path.isdir(work):
        return
    known = {r["folder"].rstrip("/") for r in rows.values()}
    for name in sorted(os.listdir(work)):
        if name.startswith("."):
            continue
        if f"loop/work/{name}" not in known:
            errors.append(f"loop/work/{name} has no REGISTRY.md row (untracked work)")
    for item, r in rows.items():
        tasks = read(r["folder"], "tasks.md")
        if r["status"] == "done" and tasks and re.search(r"^\s*- \[ \]", tasks, re.M):
            errors.append(f"{item} is done but {r['folder']}/tasks.md has unchecked boxes")


def check_active(rows):
    text = read("loop", ".active")
    if text is None:
        return
    item = (text.split() or [""])[0]
    if item not in rows:
        errors.append(f"loop/.active points to '{item}', which is not in REGISTRY.md")
    elif rows[item]["status"] in {"done"} | TERMINAL:
        warnings.append(f"loop/.active points to {item}, which is already {rows[item]['status']} — clear it")


def check_expect_red(rows):
    if not os.path.exists(p("loop", ".expect-red")):
        return
    item = ((read("loop", ".active") or "").split() or [""])[0]
    if not (item.startswith("BUG-") and rows.get(item, {}).get("status") in ("triaged", "reproduced")):
        warnings.append("loop/.expect-red exists but no BUG is mid-reproduction — post-edit verify is silently OFF; "
                        "rm loop/.expect-red")


def check_adrs():
    d = p("loop", "decisions")
    seen = {}
    for name in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        m = re.match(r"^(\d{4})-.+\.md$", name)
        if not m or m.group(1) == "0000":
            continue
        if m.group(1) in seen:
            errors.append(f"ADR number {m.group(1)} used twice: {seen[m.group(1)]}, {name}")
        seen[m.group(1)] = name
        text = read("loop", "decisions", name)
        where = f"loop/decisions/{name}"
        status = re.search(r"\*\*Status:\*\*\s*(Proposed|Accepted|Superseded by ADR-\d{4})", text)
        if not status:
            errors.append(f"{where}: Status must be Proposed | Accepted | Superseded by ADR-NNNN")
        level = re.search(r"\*\*Level:\*\*\s*(High|Medium|Low)\b", text)
        depth = re.search(r"\*\*Depth:\*\*\s*(Deep research|Quick check|Judgment call)\b", text)
        if not level:
            errors.append(f"{where}: missing Confidence **Level:** High | Medium | Low")
        if not depth:
            errors.append(f"{where}: missing Research depth **Depth:** Deep research | Quick check | Judgment call")
        if (level and level.group(1) == "Low") or (depth and depth.group(1) == "Judgment call"):
            trig = re.search(r"^## Revisit trigger\s*\n(.*?)(?=^## |\Z)", text, re.S | re.M)
            body = trig.group(1).strip() if trig else ""
            if not body or body.startswith("<"):
                errors.append(f"{where}: Low confidence / Judgment call requires a concrete Revisit trigger")
        if depth and depth.group(1) in ("Deep research", "Quick check") and not re.search(r"https?://", text):
            errors.append(f"{where}: '{depth.group(1)}' must cite at least one source URL")


def check_lessons():
    text = read("loop", "LESSONS.md")
    if text is None:
        warnings.append("loop/LESSONS.md missing — the loop cannot learn")
        return
    ids = set()
    for m in re.finditer(r"^## (L-\d{3}) — .+?\n(.*?)(?=^## |\Z)", text, re.S | re.M):
        lid, body = m.group(1), m.group(2)
        if lid in ids:
            errors.append(f"LESSONS.md: duplicate {lid}")
        ids.add(lid)
        st = re.search(r"^- \*\*Status:\*\* (active|promoted|retired)\b", body, re.M)
        if not st:
            errors.append(f"LESSONS.md {lid}: Status must be active | promoted | retired")
        for field in ("Trigger", "Rule", "Source", "Hits"):
            if not re.search(rf"^- \*\*{field}:\*\* \S", body, re.M):
                errors.append(f"LESSONS.md {lid}: missing **{field}:**")
        hits = re.search(r"^- \*\*Hits:\*\* (\d+)", body, re.M)
        if st and st.group(1) == "active" and hits and int(hits.group(1)) >= 2:
            warnings.append(f"LESSONS.md {lid} hit {hits.group(1)}x — promote it to a hook/lint/test (retrospective)")


def check_frontmatter():
    """Agents/skills with broken frontmatter silently fail to load — catch it here."""
    files = []
    for d, pattern in ((p(".claude", "agents"), None), (p(".claude", "skills"), "SKILL.md")):
        if not os.path.isdir(d):
            continue
        for name in sorted(os.listdir(d)):
            f = os.path.join(d, name, pattern) if pattern else os.path.join(d, name)
            if (pattern and os.path.isfile(f)) or (not pattern and name.endswith(".md")):
                files.append(f)
    for f in files:
        where = os.path.relpath(f, ROOT)
        m = re.match(r"^---\n(.*?)\n---\n", open(f).read(), re.S)
        if not m:
            errors.append(f"{where}: missing --- frontmatter ---")
            continue
        keys = {}
        for line in m.group(1).splitlines():
            km = re.match(r"^([A-Za-z_-]+):\s*(.*)$", line)
            if km:
                keys[km.group(1)] = km.group(2)
        for k in ("name", "description"):
            if not keys.get(k):
                errors.append(f"{where}: frontmatter needs a non-empty '{k}'")
        for k, v in keys.items():
            if v and v[0] not in "\"'|>" and (": " in v or " #" in v):
                errors.append(f"{where}: unquoted '{k}' contains ': ' or ' #' — invalid YAML; the file won't load. Quote it or reword.")


def check_log_append_only(base):
    if git("rev-parse", "--is-inside-work-tree") is None:
        return
    diffs = []
    if git("ls-files", "--error-unmatch", "loop/LOG.md") is not None:
        diffs.append(("uncommitted", git("diff", "HEAD", "--unified=0", "--", "loop/LOG.md") or ""))
    if base:
        diffs.append((f"since {base}", git("diff", f"{base}...HEAD", "--unified=0", "--", "loop/LOG.md") or ""))
    for label, diff in diffs:
        lines = diff.splitlines()
        removed = [l for l in lines if l.startswith("-") and not l.startswith("---")]
        added = {l[1:] for l in lines if l.startswith("+") and not l.startswith("+++")}
        if "\\ No newline at end of file" in lines:
            # Appending to a file without a final newline re-emits its last line; that's not an edit.
            removed = [l for l in removed if l[1:] not in added]
        if removed:
            errors.append(f"loop/LOG.md is append-only but {len(removed)} line(s) were removed/edited ({label}): "
                          f"{removed[0][:80]!r}")


def check_bootstrap():
    stack = read("STACK.md") or ""
    if "{{" in stack:
        return False
    for f in ("CLAUDE.md", "scripts/verify.sh"):
        t = read(f) or ""
        # Real placeholders look like {{UPPER_CASE...}}; CLAUDE.md's own "{{...}}" instruction text is not one.
        if f == "CLAUDE.md" and PLACEHOLDER_RE.search(t):
            errors.append("CLAUDE.md still has {{placeholders}} after bootstrap")
    # Only executable lines count — the commented examples mention apps/backend too.
    verify = "\n".join(l for l in (read("scripts", "verify.sh") or "").splitlines() if not l.lstrip().startswith("#"))
    steps = [l for l in verify.splitlines()
             if re.match(r"^\s*(full_only\s*&&\s*)?step\s+\S+", l) and not re.match(r"^\s*(full_only\s*&&\s*)?step\s+(loop|hooks)\b", l)]
    if not steps:
        errors.append("scripts/verify.sh runs no stack steps — every apps/ layer needs a real test suite (invariant 3)")
    apps = p("apps")
    for layer in sorted(os.listdir(apps)) if os.path.isdir(apps) else []:
        if not os.path.isdir(p("apps", layer)) or layer.startswith("."):
            continue
        ref = re.compile(rf"apps/{re.escape(layer)}(?![\w-])")  # apps/web must not be satisfied by apps/web-admin
        if not any(ref.search(l) for l in steps):
            errors.append(f"apps/{layer} is not referenced by scripts/verify.sh — its tests never run (invariant 3)")
        elif not any(ref.search(l) and TEST_STEP_RE.match(l) for l in steps):
            errors.append(f"apps/{layer} has no TEST step in scripts/verify.sh (name it `{layer}-test`) — "
                          "lint or a build is not a test (invariant 3)")
    return True


def main():
    base = None
    if "--base" in sys.argv:
        i = sys.argv.index("--base")
        base = sys.argv[i + 1] if i + 1 < len(sys.argv) else None
    rows = check_registry()
    check_work_folders(rows)
    check_done_evidence(rows)
    check_active(rows)
    check_expect_red(rows)
    check_adrs()
    check_lessons()
    check_frontmatter()
    check_log_append_only(base)
    booted = check_bootstrap()
    for w in warnings:
        print(f"  warn: {w}")
    for e in errors:
        print(f"  FAIL: {e}")
    state = "" if booted else " (pre-bootstrap)"
    print(f"LOOP: {'FAIL' if errors else 'PASS'} items={len(rows)} errors={len(errors)} warnings={len(warnings)}{state}")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
