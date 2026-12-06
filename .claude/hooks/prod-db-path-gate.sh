#!/usr/bin/env bash
# PreToolUse(Bash): the cloud database is read through scripts/prod-read.sh and written through
# scripts/db-push-prod.sh (docs/environments.md). The supabase CLI with its linked flag needs a
# management token, fails without one, and tempts agents into fetching it ad hoc (2026-10-23).
# Blocks only a command that RUNS the supabase CLI with that flag; a command that merely mentions
# it (a search, a file being written) passes.
# Reads the hook payload on stdin; prints a deny decision or nothing. Exits 0 in every path.
PYTHONPATH="$(dirname "$0")" python3 -c '
import sys
from shell_calls import calls, deny, read_command

if any((a[0] == "supabase" or a[0].endswith("/supabase")) and "--linked" in a for a in calls(read_command(sys.stdin))):
    deny("Blocked by .claude/hooks/prod-db-path-gate.sh: use the runbook (docs/environments.md). Read the cloud database with scripts/prod-read.sh -c <sql>; push schema with scripts/db-push-prod.sh. Never the supabase CLI with the linked flag.")
' 2>/dev/null
exit 0
