#!/usr/bin/env bash
# Run tests for a PUSHED branch on the Linux test box (docs/runbooks/test-runs.md).
#   scripts/test-box.sh <branch> unit [vitest files...]   # pmo-portal vitest (whole suite if none)
#   scripts/test-box.sh <branch> db   [pgTAP files...]    # db reset + supabase test db, one DB-lock hold
#   scripts/test-box.sh <branch> e2e  [playwright args]   # scripts/e2e-local.sh --reset (CI-parity env)
#   scripts/test-box.sh <branch> run  <command...>        # any command from the repo root
#   TEST_BOX_ALONE=1 scripts/test-box.sh ...             # wait for the whole box and hold it: for a run that measures time
# Host: ssh alias in $PMO_TEST_BOX (default contabo-test). The box side is scripts/test-box-remote.sh.
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,7p' "$0" >&2; exit 2; }
# The run is DETACHED on the box: its script, its log and its exit code live in ~/.tb/<id>.* there, and
# this side only follows the log. A dropped connection or a sleeping Mac (7 Dec: a closed lid lost a
# 667-test run at test 127) no longer ends the run: this side reconnects and carries on from the line
# it last printed. Stopping this side (Ctrl-C, a stopped task) stops the run on the box.
# The caller's E2E_* settings (E2E_SERVER, E2E_WORKERS, ...) travel with the run.
envs=""; while IFS= read -r v; do envs+="$(printf '%q ' "$v")"; done < <(env | grep -E '^(E2E_[A-Z0-9_]+|TEST_BOX_ALONE)=' || true)
S=(ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=30 -o ServerAliveCountMax=4 "${PMO_TEST_BOX:-contabo-test}")
id="$(date +%Y%m%d-%H%M%S)-$$"; t="\$HOME/.tb/$id"
"${S[@]}" "mkdir -p ~/.tb && find ~/.tb -type f -mtime +3 -delete; cat > $t.sh" < "$(dirname "$0")/test-box-remote.sh"
# setsid makes the run its own process group, so the pid it records also names the group to stop.
printf 'echo $$ > %s.pid\nenv %s bash %s.sh %s\necho $? > %s.rc\n' "$t" "$envs" "$t" "$(printf '%q ' "$@")" "$t" \
  | "${S[@]}" "cat > $t.run"
"${S[@]}" "nohup setsid bash $t.run > $t.log 2>&1 < /dev/null &"
seen="$(mktemp)"
trap 'rm -f "$seen"' EXIT
follower=""
trap '[ -n "$follower" ] && kill "$follower" 2>/dev/null; "${S[@]}" "kill -- -\$(cat $t.pid) 2>/dev/null" || true; exit 130' INT TERM
while :; do
  # tail ends when the run ends (--pid) or the connection drops; either way, look for the exit code.
  # It runs in the background under `wait`, because bash runs a trap only between foreground commands.
  "${S[@]}" "until [ -s $t.pid ]; do sleep 1; done; tail -n +$(( $(wc -l < "$seen") + 1 )) --pid=\$(cat $t.pid) -f $t.log" 2>/dev/null > >(tee -a "$seen") &
  follower=$!; wait "$follower" || true; follower=""
  rc="$("${S[@]}" "cat $t.rc 2>/dev/null" 2>/dev/null || true)"
  if [ -n "$rc" ]; then
    "${S[@]}" "tail -n +$(( $(wc -l < "$seen") + 1 )) $t.log" 2>/dev/null || true
    exit "$rc"
  fi
  echo "[test-box] connection lost; the run continues on the box (log ~/.tb/$id.log). Reconnecting." >&2
  sleep 15
done
