#!/usr/bin/env bash
# UserPromptSubmit: a request for multi-ticket, overnight or worker-driven build work gets docs/burst.md
# in context before the session plans anything. The 9-10 Dec overnight run broke every limit in that file
# because the request arrived through /goal and /ask-matt, whose pointers never named it (owner, 10 Dec:
# "you not remembered things we've decided. eg. burst.md, test box").
# Reads the hook payload on stdin; prints the file as added context, or nothing. Exits 0 in every path.
root="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0
doc="$root/docs/burst.md"
[ -f "$doc" ] || exit 0
DOC="$doc" python3 -c '
import json, os, re, sys
try:
    prompt = json.load(sys.stdin).get("prompt", "")
except Exception:
    sys.exit(0)
WORK = r"overnight|autonom|orchestrat|/goal\b|/ask-matt|/orchestration|\bworkers?\b|\bburst\b|\bbatch(es)?\b|fan ?out|in parallel|roadmap|\btickets\b|\bwave\b"
if not re.search(WORK, prompt, re.I):
    sys.exit(0)
text = open(os.environ["DOC"]).read()
print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext":
    "This request is build work across tickets or workers. The owner settled how that runs in docs/burst.md. Follow it:\n\n" + text}}))
' 2>/dev/null
exit 0
