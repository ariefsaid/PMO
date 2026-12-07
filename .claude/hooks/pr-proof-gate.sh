#!/usr/bin/env bash
# PreToolUse(Bash): opening a pull request starts CI, so the commit must carry a full proof stamp
# from scripts/prove.sh (owner, 2026-12-07: CI confirms a change, it does not find what is broken).
# Blocks only a command that RUNS `gh pr create`. A command that mentions it passes.
# The stamp is checked in the folder the command runs in: the last `cd <dir>` before it, else here.
# Reads the hook payload on stdin; prints a deny decision or nothing. Exits 0 in every path.
PYTHONPATH="$(dirname "$0")" python3 -c '
import os, subprocess, sys
from shell_calls import calls, deny, read_command

where = None
found = False
for argv in calls(read_command(sys.stdin)):
    if argv[0] == "cd" and len(argv) > 1 and not found:
        where = os.path.expanduser(argv[1])
    words = [a for a in argv[1:] if not a.startswith("-")]
    if (argv[0] == "gh" or argv[0].endswith("/gh")) and words[:2] == ["pr", "create"]:
        found = True
if found:
    try:
        top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=where, capture_output=True, text=True).stdout.strip()
        check = subprocess.run([os.path.join(top, "scripts", "ci-round.sh"), "pr-check"], cwd=top, capture_output=True, text=True)
        if check.returncode != 0:
            deny("Blocked by .claude/hooks/pr-proof-gate.sh: " + (check.stderr.strip() or "this commit is not proven"))
    except Exception:
        pass
' 2>/dev/null
exit 0
