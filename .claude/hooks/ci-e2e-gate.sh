#!/usr/bin/env bash
# PreToolUse(Bash): dispatching or re-running CI goes through scripts/ci-e2e.sh (owner CI fair-use
# rule, 2026-09-29), which enforces the per-PR and per-day caps. An honour rule let one PR take
# three e2e dispatches in a day (#725).
# Blocks only a command that RUNS the gh workflow dispatch, a gh run rerun, or a gh api dispatches
# call. A command that merely mentions those words (a search, a commit message) passes.
# Reads the hook payload on stdin; prints a deny decision or nothing. Exits 0 in every path.
PYTHONPATH="$(dirname "$0")" python3 -c '
import sys
from shell_calls import calls, deny, read_command

def dispatches(argv):
    if argv[0] != "gh" and not argv[0].endswith("/gh"):
        return False
    words = [a for i, a in enumerate(argv[1:], 1) if not a.startswith("-") and argv[i - 1] not in ("-R", "--repo")]
    return words[:2] in (["workflow", "run"], ["run", "rerun"]) or (words[:1] == ["api"] and any("/dispatches" in a for a in argv))

if any(dispatches(a) for a in calls(read_command(sys.stdin))):
    deny("Blocked by .claude/hooks/ci-e2e-gate.sh: dispatch CI with scripts/ci-e2e.sh <branch> (caps: 1 per PR, a 2nd only as --bugfix-proof, more than 3 a day needs --owner-ok with the owner words). Re-running a failed run to see if it passes needs the owner OK: find the cause first.")
' 2>/dev/null
exit 0
