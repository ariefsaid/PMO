"""Split a shell command line into the commands it actually runs.

A hook that matches on the raw text blocks harmless commands that merely mention a phrase (a grep
for it, a commit message, a file being written). `calls(cmd)` yields the argument list of each
command, so a hook can ask "is this command being run?" instead.
ponytail: reads the command text only. `bash -c "..."` bodies and scripts are not looked into.
"""
import json
import re
import shlex

PREFIXES = ("rtk", "command", "env", "exec", "time", "npx", "sudo")
SEPARATOR = r"&&|\|\||[;|&\n]"


def calls(cmd):
    try:
        lex = shlex.shlex(cmd, posix=True, punctuation_chars=True)
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError:
        # Unbalanced quotes (a heredoc body, usually): fall back to splitting on separators.
        tokens = []
        for part in re.split(f"({SEPARATOR})", cmd):
            tokens += [part] if re.fullmatch(SEPARATOR, part) else part.split()
    seg = []
    for t in tokens + [";"]:
        if re.fullmatch(r"[;&|()]+", t) or t == "\n":
            while seg and (re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*=.*", seg[0]) or seg[0] in PREFIXES):
                seg = seg[1:]
            if seg:
                yield seg
            seg = []
        else:
            seg.append(t)


def read_command(stream):
    try:
        return json.load(stream).get("tool_input", {}).get("command", "")
    except Exception:
        return ""


def deny(reason):
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}}))
