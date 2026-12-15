#!/usr/bin/env bash
# PreToolUse(Bash): refuse a git command that skips the git hooks (--no-verify, `commit -n`,
# setting core.hooksPath), and `git stash` (the stash list is shared by every worktree). scripts/agent-git-shim/git refuses the same spellings, but only in Orca shells;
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

def git_operands(args):
    skip = False
    for a in args:
        if skip: skip = False; continue
        if a in ("-c", "-C", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix", "--attr-source"): skip = True; continue
        if not a.startswith("-"): yield a

def bypass(args):
    operands = list(git_operands(args))
    sub = operands[0] if operands else None
    if sub == "config":
        if "--edit" in args or "-e" in args or operands[1:2] == ["edit"]: return True
        if any(x in ("--remove-section", "--rename-section", "remove-section", "rename-section") for x in args) and any(x.lower() == "core" for x in operands): return True
    for i, a in enumerate(args):
        if a.startswith("--no-v"): return True
        if "core.hookspath" in a.lower():
            # Setting or unsetting it skips the hooks; `git config [--get] core.hooksPath` only reads it.
            if "=" in a or any(x.startswith(("--unset", "--add", "--replace")) for x in args): return True
            if sub == "config" and operands[1:2] == ["unset"]: return True
            if sub == "config" and any(not x.startswith("-") for x in args[i + 1:]): return True
    if sub == "commit":
        for a in args:
            if re.fullmatch(r"-[a-z]*n[a-z]*", a): return True
    return False

def stash(args):
    # The stash list is shared by every worktree: a bare pop applies the stash of another session.
    rest = list(git_operands(args))
    return bool(rest) and rest[0] == "stash" and (len(rest) < 2 or rest[1] not in ("list", "show"))

calls = list(git_calls(cmd))
if any(stash(a) for a in calls):
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
        "permissionDecisionReason": "Blocked by .claude/hooks/hook-bypass-gate.sh: every worktree shares one git stash list, so a pop can apply another session\u2019s work. Keep a change with `git diff > <file>.patch`, or read an old version with `git show <rev>:<path> > <path>`."}}))
elif any(bypass(a) for a in calls):
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
        "permissionDecisionReason": "Blocked by .claude/hooks/hook-bypass-gate.sh: this git command skips the git hooks (--no-verify, commit -n or core.hooksPath). Run it without the bypass and fix what the hook reports."}}))
' 2>/dev/null
exit 0
