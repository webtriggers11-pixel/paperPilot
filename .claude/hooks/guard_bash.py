#!/usr/bin/env python3
"""PreToolUse(Bash): block destructive commands, with a reason the agent can act on.

Parses the command into pipelines/segments and inspects what is actually
EXECUTED, so a dangerous phrase inside an echo, grep pattern, commit message, or
a heredoc written to a file is not blocked, while flag reorderings (rm -fr,
rm -r -f, git -C x push -f, ... --force at the end) and nested shells
(bash -lc, $(...), `...`, <(...), find -exec, heredocs fed to a shell) are.

Writes into apps/ from Bash (redirects, tee, sed -i, cp/mv/rm, cp -t, touch,
dd of=, >(tee ...), also after `cd`/`pushd apps/x &&`) go through the same gate
as the Write tool (gate_apps_edit.gate_reason). A gate block tells the agent to
triage — never to have the human run it.

Also gated: writes that replace append-only loop/LOG.md (blocked), and writes into
loop machinery — .claude/hooks, settings.json, scripts/, CI, CLAUDE.md — which
ask the human. `git commit --no-verify` and core.hooksPath overrides are blocked
(they skip the commit-msg work-item check). `git apply` / `git am` / `patch`
are gated on the files their diff names (an unreadable diff counts as a write
into apps/). loop/APPROVALS.md may not be written by any command. Reading a
`.env*` file (not `.env.example`) with cat/grep/source/... is blocked.

Known blind spots (by design — they need a real sandbox, permissions.deny, and
the human gate; V2 round 4 judged further lexer hardening not worth its
false-positive cost): generators and interpreters writing files (npx create-...,
python -c "open(...)"); commands built at runtime (variables, eval of assembled
strings, base64); a heredoc read via `$(cat <<EOF ...)` / `<(cat <<EOF ...)` and
then executed by bash -c / eval / source / ssh; ANSI-C strings with escaped
quotes ($'a\'b'); partly-quoted heredoc delimiters (<<"E"OF); cwd after `cd $VAR`
(unknown: only absolute write targets are gated then). shlex is superlinear on
multi-hundred-KB commands (1 MB ≈ 14 s) — harmless for agent commands.

Not a sandbox: a determined agent can still obfuscate (variables, base64, eval
of built strings). It stops the realistic accidents; permissions.deny and the
human are the other layers.
"""
import json
import os
import re
import shlex
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _common import block, locate, read_input  # noqa: E402
from gate_apps_edit import approvals_reason, gate_reason, log_overwrite_reason, machinery_reason  # noqa: E402

PIPE = {"|", "|&"}
CONTROL = {";", "&&", "||", "&", "(", ")", "\n"} | PIPE
# wrapper -> options that consume the next argument
WRAPPERS = {
    "sudo": {"-u", "-g", "-C", "-h", "-p", "-U", "-r", "-t", "-D"},
    "env": {"-u", "-C", "-S"},
    "nice": {"-n"},
    "xargs": {"-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a"},
    "timeout": {"-s", "-k"},
    "command": set(), "nohup": set(), "time": set(), "exec": set(), "builtin": set(),
}
POSITIONAL_AFTER = {"timeout": 1}  # timeout DURATION cmd...
SHELLS = {"bash", "sh", "zsh", "dash", "ksh"}
INTERPRETERS = SHELLS | {"python", "python3", "node", "perl", "ruby"}
DB_CLIENTS = {"psql", "mysql", "mariadb", "sqlite3", "mongosh", "mongo", "sqlcmd", "cockroach", "duckdb"}
DESTRUCTIVE_SQL = re.compile(r"\b(drop\s+(table|database|schema)|truncate\s+(table\s+)?\w"
                             r"|delete\s+from\s+[\w.\"`]+\s*(;|$))", re.I)  # DELETE with no WHERE empties the table
GIT_OPTS_WITH_VALUE = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"}
HEREDOC_AT = re.compile(r"<<(-?)[ \t]*\\?(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\2")
SUBST_RE = re.compile(r"\$\(([^()]*(?:\([^()]*\)[^()]*)*)\)|`([^`]*)`|<\(([^()]*)\)|>\(([^()]*)\)")
REMOTE_EXEC = {"docker", "podman", "kubectl", "nerdctl"}  # `docker exec db psql -c "DROP ..."`
GATE = "\x00GATE\x00"  # prefix marking a work-item gate block (different remedy than destructive blocks)
ASK = "\x00ASK\x00"    # prefix marking "let the human decide" (writes into loop machinery)


def prog_name(tok):
    return tok.lstrip("\\").rsplit("/", 1)[-1]


SSH_OPTS_WITH_VALUE = {"-p", "-i", "-l", "-o", "-F", "-J", "-L", "-R", "-D", "-b", "-c", "-E", "-e", "-m", "-O",
                       "-Q", "-S", "-W", "-w", "-B", "-I"}


def ssh_positional(args):
    out, j = [], 0
    while j < len(args):
        if args[j] in SSH_OPTS_WITH_VALUE:
            j += 2
            continue
        if not args[j].startswith("-"):
            out.append(args[j])
        j += 1
    return out


def line_programs(line):
    """Programs a heredoc-introducing line feeds, e.g. `cat <<EOF | bash` -> {cat, bash},
    `docker exec -i db psql <<SQL` -> {docker, psql}, `ssh host <<EOF` -> {ssh, bash}."""
    text = HEREDOC_AT.sub(" ", line)
    # The heredoc usually sits in the innermost command: `gh pr create --title "fix bash" --body "$(cat <<'EOF'`
    # doesn't parse as a whole (open quote) — its innermost `$(` part, `cat`, does.
    for candidate in (text, text.rsplit("$(", 1)[-1], text.rsplit("<(", 1)[-1]):
        try:
            segs = [seg for _, pipe in pipelines(candidate) for seg in pipe]
            break
        except ValueError:
            continue
    else:
        return {prog_name(w) for w in re.findall(r"[\w./\\-]+", line)}
    progs = set()
    for seg in segs:
        argv = strip_wrappers(seg)
        if not argv:
            continue
        p = prog_name(argv[0])
        progs.add(p)
        if p in REMOTE_EXEC or p == "ssh":
            progs |= {prog_name(a) for a in argv[1:]} & (SHELLS | DB_CLIENTS)
            if p == "ssh" and len(ssh_positional(argv[1:])) <= 1:
                progs.add("bash")  # `ssh host <<EOF` runs the body in the remote login shell
    return progs


def lex(cmd, depth=0):
    """One pass over the WHOLE command with bash-like quoting — state survives newlines,
    so multi-line commit messages stay strings. Handles `\\`+newline continuations,
    comments, and heredocs (bodies start at the next unquoted newline, as in bash).

    Returns (code, masked, reasons): `code` = command text with comments removed and
    heredoc bodies dropped (or inlined when a shell runs them); `masked` = same length
    as `code` with single-quoted text blanked (for SUBST_RE); reasons from SQL bodies.
    """
    out, masked, reasons, stack, pending = [], [], [], [], []
    prev, line_start, i, n = " ", 0, 0, len(cmd)
    while i < n:
        c, top = cmd[i], (stack[-1] if stack else None)
        code = top in (None, "$(")
        if c == "\\" and top != "'" and i + 1 < n:
            if cmd[i + 1] == "\n":  # line continuation: bash removes both
                i += 2
                continue
            out.append(cmd[i:i + 2]); masked.append(cmd[i:i + 2]); i += 2; prev = "x"
            continue
        if top == "'":
            if c == "'":
                stack.pop()
            out.append(c); masked.append(c if c in "'\n" else " "); prev = c; i += 1
            continue
        if c == "\n" and code:
            out.append(c); masked.append(c); i += 1; prev = c
            if pending:
                line_text = "".join(out[line_start:])
                bodies = []
                for strip_tabs, term in pending:
                    body = []
                    while i < n:
                        j = cmd.find("\n", i)
                        j = n if j == -1 else j
                        ln, i = cmd[i:j], min(j + 1, n)
                        if (ln.lstrip("\t") if strip_tabs else ln).rstrip() == term:
                            break
                        body.append(ln)
                    bodies.append("\n".join(body))
                pending = []
                progs = line_programs(line_text)
                if line_text.rstrip().endswith("|"):  # `cat <<EOF |` ... EOF ... `bash`
                    j = cmd.find("\n", i)
                    progs |= line_programs(cmd[i:n if j == -1 else j])
                for body in bodies:
                    if progs & SHELLS and depth >= 4:
                        reasons.append("heredoc scripts nested too deep to inspect")  # fail closed
                    elif progs & SHELLS:  # the body IS a script
                        b_code, b_mask, b_reasons = lex(body, depth + 1)
                        out.append(b_code + "\n"); masked.append(b_mask + "\n"); reasons += b_reasons
                    elif progs & DB_CLIENTS and DESTRUCTIVE_SQL.search(body):
                        reasons.append("destructive SQL (DROP/TRUNCATE) fed to a database client")
                    # otherwise: data written to a file / commit message — not executed
            line_start = len(out)
            continue
        if c == "$" and cmd[i + 1:i + 2] == "(" and cmd[i + 2:i + 3] != "(":
            stack.append("$("); out.append("$("); masked.append("$("); i += 2; prev = "("
            continue
        if c == ")" and top == "$(":
            stack.pop()
        elif c == '"' and top == '"':
            stack.pop()
        elif c in "'\"" and code:
            stack.append(c)
        elif code and c == "#" and (prev.isspace() or prev in ";|&("):
            j = cmd.find("\n", i)
            i = n if j == -1 else j
            continue
        elif code and cmd.startswith("<<", i) and not cmd.startswith("<<<", i) and prev != "<":
            m = HEREDOC_AT.match(cmd, i)
            if m:
                pending.append((m.group(1) == "-", m.group(3)))
                out.append(m.group(0)); masked.append(m.group(0)); i = m.end(); prev = "x"
                continue
        out.append(c); masked.append(c); prev = c; i += 1
    return "".join(out), "".join(masked), reasons


def preprocess(cmd):
    return lex(cmd)


OPERATORS = sorted(["&&", "||", "|&", ";;", ">>", "&>>", "&>", ">|", ">&", "<&", "<<<", "<<", "<>",
                    ";", "&", "|", "(", ")", "<", ">", "\n"], key=len, reverse=True)


def split_operators(tok):
    """shlex glues adjacent operator chars (`;(`, `&&(`, `);`) into one token; split them like bash."""
    if not tok or tok in OPERATORS or any(ch not in ";&|()<>" for ch in tok):
        return [tok]
    parts = []
    while tok:
        op = next(o for o in OPERATORS if tok.startswith(o))
        parts.append(op)
        tok = tok[len(op):]
    return parts


def tokens(cmd):
    lexer = shlex.shlex(cmd.replace("\n", " \n "), posix=True, punctuation_chars=";&|()<>")
    lexer.whitespace_split = True
    lexer.whitespace = " \t\r"
    lexer.commenters = ""
    return [part for tok in lexer for part in split_operators(tok)]


def pipelines(cmd):
    """[(depth, [segment, ...]), ...] — segments joined by | form one pipeline; depth = ( ) subshell nesting."""
    out, pipe, seg, depth, pdepth = [], [], [], 0, 0
    for tok in tokens(cmd):
        if tok in CONTROL:
            if seg:
                if not pipe:
                    pdepth = depth
                pipe.append(seg)
            seg = []
            if tok not in PIPE and pipe:
                out.append((pdepth, pipe)); pipe = []
            if tok == "(":
                depth += 1
            elif tok == ")":
                depth = max(0, depth - 1)
        else:
            seg.append(tok)
    if seg:
        if not pipe:
            pdepth = depth
        pipe.append(seg)
    if pipe:
        out.append((pdepth, pipe))
    return out


def strip_wrappers(argv):
    while argv:
        head = prog_name(argv[0])
        if re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", argv[0]):
            argv = argv[1:]
        elif head in WRAPPERS:
            takes, argv = WRAPPERS[head], argv[1:]
            while argv and argv[0].startswith("-") and argv[0] != "--":
                opt = argv[0]
                argv = argv[2:] if opt in takes else argv[1:]
            if argv and argv[0] == "--":
                argv = argv[1:]
            argv = argv[POSITIONAL_AFTER.get(head, 0):]
        else:
            break
    return argv


def short_flags(argv):
    out = set()
    for a in argv:
        if a.startswith("-") and not a.startswith("--") and len(a) > 1:
            out.update(a[1:])
    return out


REDIRECTS = {">", ">>", ">|", "&>", "&>>"}
WRITERS_ALL_ARGS = {"tee", "touch", "truncate", "rm", "mv", "unlink", "shred"}
WRITERS_LAST_ARG = {"cp", "install", "rsync", "ln"}
OUTPUT_OPTS = {"curl": ("-o", "--output"), "wget": ("-O", "--output-document"),
               "tar": ("-C", "--directory"), "bsdtar": ("-C", "--directory"), "unzip": ("-d",)}


def diff_targets(path, cwd):
    """Files a patch touches (`+++ b/path` lines); ["apps"] when the patch can't be read — unknown
    targets are treated as a write into apps/, so they need an active item like any other."""
    try:
        with open(os.path.join(cwd or "/", os.path.expanduser(path)), errors="replace") as f:
            text = f.read(2_000_000)
    except (OSError, TypeError):
        return ["apps"]
    found = [re.sub(r"^[ab]/", "", m.split("\t")[0].strip()) for m in re.findall(r"^\+\+\+ (.+)$", text, re.M)]
    return [t for t in found if t != "/dev/null"] or ["apps"]


def write_targets(seg, cwd=None):
    """Paths a segment writes to (best effort)."""
    out = []
    for i, tok in enumerate(seg[:-1]):
        if tok in REDIRECTS:
            nxt = seg[i + 1]
            if not nxt.startswith(("&", "/dev/")) and not nxt.isdigit():
                out.append(nxt)
    argv = [a for i, a in enumerate(seg) if a not in REDIRECTS and not (i and seg[i - 1] in REDIRECTS)]
    argv = strip_wrappers(argv)
    if not argv:
        return out
    prog, args = prog_name(argv[0]), argv[1:]
    files = [a for a in args if not a.startswith("-")]
    for j, a in enumerate(args):  # cp/mv/install -t DIR, --target-directory=DIR
        if prog in WRITERS_LAST_ARG | {"mv"} and a in ("-t", "--target-directory") and j + 1 < len(args):
            out.append(args[j + 1])
        elif a.startswith("--target-directory="):
            out.append(a.split("=", 1)[1])
    if prog in WRITERS_ALL_ARGS:
        out += files
    elif prog in WRITERS_LAST_ARG and files:
        out.append(files[-1])
    elif prog in ("sed", "gsed", "perl") and any(a == "--in-place" or (a.startswith("-") and not a.startswith("--")
                                                                      and "i" in a) for a in args):
        out += files  # the script arg is harmless: it only matters if it resolves under apps/
    elif prog == "dd":
        out += [a[3:] for a in args if a.startswith("of=")]
    elif prog in OUTPUT_OPTS:  # curl -o FILE, wget -O FILE, tar -C DIR, unzip -d DIR
        for j, a in enumerate(args):
            for opt in OUTPUT_OPTS[prog]:
                if a == opt and j + 1 < len(args):
                    out.append(args[j + 1])
                elif opt.startswith("--") and a.startswith(opt + "="):
                    out.append(a.split("=", 1)[1])
    elif prog == "git":  # `git checkout <ref> -- paths` / `git restore paths` overwrite working files
        if "checkout" in args and "--" in args:
            out += args[args.index("--") + 1:]
        elif "restore" in args and ("--staged" not in args or "--worktree" in args):
            out += [a for a in args[args.index("restore") + 1:] if not a.startswith("-")]
        elif ("apply" in args or "am" in args) and not {"--check", "--stat", "--numstat", "--summary"} & set(args):
            sub = "apply" if "apply" in args else "am"
            patches = [a for a in args[args.index(sub) + 1:] if not a.startswith("-")]
            out += [t for pf in patches for t in diff_targets(pf, cwd)] if patches else ["apps"]
    elif prog in ("patch", "gpatch") and "--dry-run" not in args:
        src = [args[j + 1] for j, a in enumerate(args[:-1]) if a in ("<", "-i", "--input")]
        src += [a.split("=", 1)[1] for a in args if a.startswith("--input=")]
        out += [t for pf in src for t in diff_targets(pf, cwd)] if src else ["apps"]
    return out


def clobbers(seg):
    """Write targets of `seg` that are replaced rather than appended to (for append-only loop/LOG.md)."""
    appended = {seg[i + 1] for i, t in enumerate(seg[:-1]) if t in (">>", "&>>")}
    argv = strip_wrappers(seg)
    if argv and prog_name(argv[0]) == "tee" and ("a" in short_flags(argv[1:]) or "--append" in argv):
        return []
    return [t for t in write_targets(seg) if t not in appended]


def check_git(args):
    i = 0
    while i < len(args) and args[i].startswith("-"):
        if args[i] == "-c" and args[i + 1:i + 2] and args[i + 1].lower().startswith("core.hookspath"):
            return "overriding core.hooksPath (skips the commit-msg work-item check)"
        i += 2 if args[i] in GIT_OPTS_WITH_VALUE else 1
    if i >= len(args):
        return None
    sub, rest = args[i], args[i + 1:]
    flags = short_flags(rest)
    if sub == "commit" and ("--no-verify" in rest or "n" in flags):
        return "git commit --no-verify (skips the commit-msg work-item check)"
    if sub == "config":
        for j, a in enumerate(rest):
            if a.lower() == "core.hookspath":
                value = [b for b in rest[j + 1:] if not b.startswith("-")]
                if "--unset" in rest or "--unset-all" in rest or (value and value[0].rstrip("/") != "scripts/git-hooks"):
                    return "changing core.hooksPath away from scripts/git-hooks (disables the commit-msg check)"
    if sub == "push":
        positional = [a for a in rest if not a.startswith("-")]
        if ("f" in flags or "d" in flags or any(a.startswith("--force") or a in ("--mirror", "--delete", "--prune")
                                                for a in rest)
                or any(a.startswith("+") or a.startswith(":") for a in positional[1:])):
            return "force/destructive git push (rewrites or deletes remote history)"
    if sub in ("filter-branch", "filter-repo") or (sub == "update-ref" and "d" in flags) \
            or (sub == "reflog" and rest[:1] in (["expire"], ["delete"])):
        return f"git {sub} (rewrites or deletes history)"
    if sub == "reset" and "--hard" in rest:
        return "git reset --hard (discards uncommitted work)"
    if sub == "clean" and ("f" in flags or "--force" in rest):
        return "git clean -f (deletes untracked files)"
    if sub == "branch" and ("D" in flags or {"d", "f"} <= flags or ("--delete" in rest and "--force" in rest)):
        return "git branch -D (force-deletes a branch)"
    if sub == "stash" and rest[:1] in (["drop"], ["clear"]):
        return "git stash drop/clear (loses stashed work)"
    if sub == "checkout" and rest and rest[-1] in (".", ":/") and not any(r.startswith("-b") or r == "-B" for r in rest):
        return "git checkout . (discards all uncommitted changes)"
    if sub in ("checkout", "switch") and ("f" in flags or "--force" in rest or "--discard-changes" in rest):
        return f"git {sub} --force/--discard-changes (discards uncommitted changes)"
    if sub == "restore" and rest and rest[-1] in (".", ":/"):
        staged_only = ("--staged" in rest or "S" in flags) and not ("--worktree" in rest or "W" in flags)
        if not staged_only:
            return "git restore . (discards all uncommitted changes)"
    return None


def check(argv, depth):
    argv = strip_wrappers(argv)
    if not argv:
        return None
    prog, args = prog_name(argv[0]), argv[1:]

    if prog in SHELLS:
        if "<<<" in args and args.index("<<<") + 1 < len(args):  # bash <<< 'rm -rf x'
            r = scan(args[args.index("<<<") + 1], depth + 1)
            if r:
                return r
        for j, a in enumerate(args):
            if re.match(r"^-[a-zA-Z]*c[a-zA-Z]*$", a) and j + 1 < len(args):
                return scan(args[j + 1], depth + 1)
        return None
    if prog == "eval":
        return scan(" ".join(args), depth + 1)
    if prog == "ssh" and len(args) > 1:
        return scan(args[-1], depth + 1)
    if prog in REMOTE_EXEC:
        # `docker exec -it db psql -c "DROP ..."`, `kubectl exec pod -- rm -rf /data`
        for j in range(1, len(args)):
            r = check(args[j:], depth + 1)
            if r:
                return r + f" (inside {prog})"
        return None
    if prog == "find":
        for j, a in enumerate(args):
            if a in ("-exec", "-execdir", "-ok", "-okdir"):
                sub = []
                for b in args[j + 1:]:
                    if b in (";", "+", "\\;"):
                        break
                    sub.append(b)
                r = check(sub, depth + 1)
                if r:
                    return r
            if a == "-delete":
                return "find -delete (recursive delete)"

    if prog == "rm":
        f = short_flags(args)
        if ("r" in f or "R" in f or "--recursive" in args) and ("f" in f or "--force" in args):
            return "recursive force delete (rm -rf in any flag order)"
    if prog == "git":
        return check_git(args)
    if prog in DB_CLIENTS and DESTRUCTIVE_SQL.search(" ".join(args)):
        return "destructive SQL (DROP/TRUNCATE) — ask the human (CLAUDE.md: never drop tables)"
    if prog in ("prisma", "npx", "pnpm", "yarn", "bunx") and "reset" in args and "migrate" in args:
        return "database migrate reset (wipes data)"
    if "--force-reset" in args or "--accept-data-loss" in args:
        return "schema push that accepts data loss"
    return None


def resolve_cd(cwd, args):
    """New cwd after cd/pushd, or None when it can't be known statically."""
    target = next((a for a in args if not a.startswith("-") or a == "-"), "~")
    if cwd is None or target == "-" or any(ch in target for ch in "$`") or (target.startswith("~") and not
                                                                            (target == "~" or target.startswith("~/"))):
        return None
    return os.path.normpath(os.path.join(cwd, os.path.expanduser(target)))


def scan(cmd, depth=0):
    if depth > 4 or not cmd.strip():
        return None
    raw = cmd
    cmd, masked, reasons = preprocess(cmd)
    if reasons:
        return reasons[0]
    pending_ask = None  # a machinery write asks the human — but only if nothing else in the command is blocked
    # Command/process substitutions run too: scan their insides first. Searched on the
    # masked text so `$(...)` / backticks inside single quotes (commit messages) are ignored.
    for m in SUBST_RE.finditer(masked):
        g = next(k for k in range(1, 5) if m.group(k) is not None)
        inner = cmd[m.start(g):m.end(g)]
        r = scan(inner, depth + 1)
        if r and r.startswith(ASK):
            pending_ask = pending_ask or r[len(ASK):]
        elif r:
            return r
        if g == 3 and re.search(r"\b(curl|wget)\b", inner):
            before = re.split(r"[;&|\n]", masked[:m.start()])[-1].split()
            if before and prog_name(before[0]) in SHELLS | {"source", "."}:
                return "running a downloaded script via process substitution"
    try:
        pipes = pipelines(cmd)
    except ValueError:
        # Unparseable quoting: fail closed on the RAW text (continuations joined), comments and all.
        if FALLBACK_RE.search(raw.replace("\\\n", " ")):
            return "possible destructive command (could not parse the quoting — simplify the command)"
        return None
    cwds = [CTX["cwd"]]  # one entry per ( ) subshell level; cd inside a subshell doesn't leak out
    for pdepth, pipe in pipes:
        while len(cwds) < pdepth + 1:
            cwds.append(cwds[-1])
        del cwds[pdepth + 1:]
        downloaded = False
        for k, seg in enumerate(pipe):
            r = check(seg, depth)
            if r and r.startswith(ASK):
                pending_ask = pending_ask or r[len(ASK):]
            elif r:
                return r
            argv = strip_wrappers(seg)
            prog = prog_name(argv[0]) if argv else ""
            if prog in ("cd", "pushd"):
                cwds[-1] = resolve_cd(cwds[-1], argv[1:])
                continue
            if prog == "popd":
                cwds[-1] = None
                continue
            if prog in SECRET_READERS or "<" in seg:
                # copy-like tools read their sources, not the destination: `cp .env.example .env` is fine
                for a in (seg[1:-1] if prog in ("cp", "scp", "rsync") and "<" not in seg else seg[1:]):
                    if SECRET_FILE.match(a.rsplit("/", 1)[-1]):
                        return "reading a secrets file (.env) — its values would land in the transcript"
            if prog in ("rm", "mv", "rmdir", "shred") and cwds[-1] is not None:
                for a in argv[1:-1] if prog == "mv" else argv[1:]:
                    root, rel = locate(a, cwds[-1]) if not a.startswith("-") else (None, None)
                    if root and rel.lower().rstrip("/") in HISTORY_DIRS:
                        return f"removing {rel} (the project's process history — registry, work items, decisions)"
            replaced = clobbers(seg)
            for target in write_targets(seg, cwds[-1]):
                if cwds[-1] is None and not os.path.isabs(os.path.expanduser(target)):
                    continue  # unknown cwd: can't tell where a relative path lands
                g = gate_reason(target, cwds[-1] or "/") or approvals_reason(target, cwds[-1] or "/")
                if g:
                    return GATE + g
                if target in replaced:
                    g = log_overwrite_reason(target, cwds[-1] or "/")
                    if g:
                        return GATE + g
                g = machinery_reason(target, cwds[-1] or "/")
                if g:
                    pending_ask = pending_ask or g
            if prog in ("curl", "wget"):
                downloaded = True
            elif downloaded and prog in INTERPRETERS:
                return "piping a download straight into an interpreter"
            if prog in DB_CLIENTS and k > 0 and DESTRUCTIVE_SQL.search(" ".join(" ".join(s) for s in pipe[:k])):
                return "destructive SQL (DROP/TRUNCATE) piped into a database client"
    return ASK + pending_ask if pending_ask else None


# .env, .env.local, .env.production ... but not the committed examples
SECRET_FILE = re.compile(r"^\.env(\.(?!example$|sample$|template$|dist$)[\w.-]+)?$")
HISTORY_DIRS = {"loop", "loop/work", "loop/decisions", "loop/retros", "loop/registry.md", "loop/lessons.md", ".claude"}
SECRET_READERS = {"cat", "less", "more", "head", "tail", "bat", "nl", "tac", "grep", "egrep", "rg", "awk", "sed", "cut",
                  "sort", "strings", "xxd", "od", "base64", "source", ".", "cp", "scp", "rsync", "diff", "jq", "open",
                  "code", "vim", "vi", "nano", "printenv", "dotenv", "tee", "paste", "wc", "uniq"}

FALLBACK_RE = re.compile(
    r"\brm\s+(-\w*[rR]\w*f|-\w*f\w*[rR]|(-\w+\s+)*-[rR]\w*\s+(-\w+\s+)*-\w*f)"
    r"|\bgit\b[^\n;&|]*\bpush\b[^\n;&|]*(--force|\s-\w*f\b|\s\+\S)"
    r"|\bgit\b[^\n;&|]*\breset\b[^\n;&|]*--hard|\bgit\b[^\n;&|]*\bclean\b[^\n;&|]*\s-\w*f"
    r"|\b(drop\s+(table|database|schema)|truncate\s+table)\b"
    r"|>>?\s*\S*\bapps/", re.I)

CTX = {"cwd": os.getcwd()}


def verdict(command, cwd):
    """(exit code, stdout, stderr) for one Bash command — the whole hook minus I/O, so tests can call it in-process."""
    CTX["cwd"] = cwd or os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
    reason = scan(command)
    if not reason:
        return 0, "", ""
    if reason.startswith(ASK):
        return 0, json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "ask",
                                                     "permissionDecisionReason": reason[len(ASK):]}}), ""
    if reason.startswith(GATE):
        # Work-item gate: the remedy is triage/activation, NOT asking the human to bypass it.
        return 2, "", "Bash write — same gate as the Write tool (guard_bash.py).\n" + reason[len(GATE):]
    return 2, "", (
        f"BLOCKED by .claude/hooks/guard_bash.py: {reason.rstrip('.')}.\n"
        "CLAUDE.md requires the human for destructive actions. Explain why it is needed and ask "
        "them to run it themselves (they can type `! <command>`), or find a non-destructive alternative."
    )


def main():
    data = read_input()
    code, out, err = verdict(data["tool_input"].get("command", ""), data["cwd"])
    if out:
        print(out)
    if code:
        block(err)


if __name__ == "__main__":
    main()
