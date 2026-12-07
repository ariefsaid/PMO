#!/usr/bin/env bash
# PreToolUse(Bash): a browser test run goes through scripts/e2e-local.sh (or the test box), which
# holds the shared database lock and caps the workers, so two sessions never run browsers at once
# on this machine (7 Dec 2026: four sessions, one bare run with 4 workers, load 37 on 10 CPUs).
# Blocks only a command that RUNS `playwright test` directly. A wrapped or mentioned one passes.
# Reads the hook payload on stdin; prints a deny decision or nothing. Exits 0 in every path.
PYTHONPATH="$(dirname "$0")" python3 -c '
import sys
from shell_calls import calls, deny, read_command

for argv in calls(read_command(sys.stdin)):
    words = [a for a in argv[1:] if not a.startswith("-")]
    name = argv[0].rsplit("/", 1)[-1]
    if (name == "npx" and words[:2] == ["playwright", "test"]) or (name == "playwright" and words[:1] == ["test"]):
        deny("Blocked by .claude/hooks/browser-run-gate.sh: run browser tests with scripts/e2e-local.sh <spec or args> "
             "(it holds the shared lock and caps the workers), or on the test box with scripts/test-box.sh <branch> e2e <specs>.")
' 2>/dev/null
exit 0
