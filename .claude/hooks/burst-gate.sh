#!/usr/bin/env bash
# PreToolUse(Bash): holds the two docs/burst.md limits the 9-10 Dec overnight run broke.
# - An Orca worker starts only from a brief that carries the worker rules of docs/burst.md ("Worker brief").
# - A batch branch takes at most eight task merges; more waits for the next batch (BURST_OK="<owner words>" lifts it).
# Reads the hook payload on stdin; prints a deny decision or nothing. Exits 0 in every path.
PYTHONPATH="$(dirname "$0")" python3 -c '
import os, subprocess, sys
from shell_calls import calls, deny, read_command

MAX_MERGES = 8

def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True).stdout.strip()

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
    if name == "git" and "merge" in argv and "--abort" not in argv and "--continue" not in argv:
        branch = git("rev-parse", "--abbrev-ref", "HEAD")
        if branch.startswith("batch/") and not os.environ.get("BURST_OK"):
            # A merge that brings dev in is not a task: count only merges whose second parent is off dev.
            seconds = git("log", "--merges", "--first-parent", "--format=%P", "origin/dev..HEAD").split("\n")
            merged = sum(1 for p in seconds if len(p.split()) > 1 and
                         subprocess.run(["git", "merge-base", "--is-ancestor", p.split()[1], "origin/dev"]).returncode != 0)
            if merged >= MAX_MERGES:
                deny(f"Blocked by .claude/hooks/burst-gate.sh: {branch} already holds {merged} merges, and a batch "
                     f"takes at most {MAX_MERGES} tasks (docs/burst.md, Limits). Start the next batch after this one lands.")
' 2>/dev/null
exit 0
