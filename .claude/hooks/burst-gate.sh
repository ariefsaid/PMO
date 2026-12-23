#!/usr/bin/env bash
# PreToolUse(Bash): holds the docs/burst.md worker-brief rule the 9-10 Dec overnight run broke.
# - An Orca worker starts only from a brief that carries the worker rules of docs/burst.md ("Worker brief").
# Reads the hook payload on stdin; prints a deny decision or nothing. Exits 0 in every path.
PYTHONPATH="$(dirname "$0")" python3 -c '
import os, sys
from shell_calls import calls, deny, read_command

for argv in calls(read_command(sys.stdin)):
    name = argv[0].rsplit("/", 1)[-1]
    if name in ("orca", "orca-dev", "orca-ide") and "worker-start" in argv and "--spec-file" in argv:
        i = argv.index("--spec-file")
        path = argv[i + 1] if i + 1 < len(argv) else ""
        try:
            brief = open(os.path.expanduser(path)).read()
        except OSError:
            brief = ""
        if "docs/burst.md" not in brief:
            deny("Blocked by .claude/hooks/burst-gate.sh: a worker brief starts from the template in docs/burst.md "
                 "(section \"Worker brief\") and names docs/burst.md. Copy that section into the brief.")
' 2>/dev/null
exit 0
