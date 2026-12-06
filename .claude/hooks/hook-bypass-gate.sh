#!/usr/bin/env bash
# PreToolUse(Bash): refuse a git command that skips the git hooks (--no-verify, `commit -n`,
# core.hooksPath). scripts/agent-git-shim/git refuses the same spellings, but only in Orca shells;
# a Claude session had no such stop, so the CI round cap in .githooks/pre-push could be skipped.
# Reads the hook payload on stdin; prints a deny decision or nothing. Exits 0 in every path.
# ponytail: reads the command text only. `bash -c "git ..."` and scripts that call git are not seen.
python3 -c '
import json, re, shlex, sys
try:
    cmd = json.load(sys.stdin).get("tool_input", {}).get("command", "")
except Exception:
    sys.exit(0)

def git_calls(cmd):
    """Yield the argument list of each git invocation in a shell command line."""
    try:
        lex = shlex.shlex(cmd, posix=True, punctuation_chars=True)
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError:
        # Unbalanced quotes (a heredoc body, usually): fall back to splitting on separators.
        tokens = []
        for part in re.split(r"(&&|\|\||[;|&\n])", cmd):
            tokens += [part] if re.fullmatch(r"&&|\|\||[;|&\n]", part) else part.split()
    seg = []
    for t in tokens + [";"]:
        if re.fullmatch(r"[;&|()]+", t) or t == "\n":
            while seg and (re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*=.*", seg[0]) or seg[0] in ("rtk", "command", "env", "exec", "time")):
                seg = seg[1:]
            if seg and (seg[0] == "git" or seg[0].endswith("/git")):
                yield seg[1:]
            seg = []
        else:
            seg.append(t)

def bypass(args):
    sub, skip = None, False
    for a in args:
        if skip: skip = False; continue
        if a in ("-c", "-C", "--git-dir", "--work-tree", "--namespace"): skip = True; continue
        if a.startswith("-"): continue
        sub = a; break
    for a in args:
        if a.startswith("--no-v") or "core.hooksPath" in a: return True
    if sub == "commit":
        for a in args:
            if re.fullmatch(r"-[a-z]*n[a-z]*", a): return True
    return False

if any(bypass(a) for a in git_calls(cmd)):
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
        "permissionDecisionReason": "Blocked by .claude/hooks/hook-bypass-gate.sh: this git command skips the git hooks (--no-verify, commit -n or core.hooksPath). Run it without the bypass and fix what the hook reports."}}))
' 2>/dev/null
exit 0
