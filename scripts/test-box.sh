#!/usr/bin/env bash
# Run tests for a PUSHED branch on the Linux test box (docs/runbooks/test-runs.md).
#   scripts/test-box.sh <branch> unit [vitest files...]   # pmo-portal vitest (whole suite if none)
#   scripts/test-box.sh <branch> db   [pgTAP files...]    # db reset + supabase test db, one DB-lock hold
#   scripts/test-box.sh <branch> e2e  [playwright args]   # scripts/e2e-local.sh --reset (CI-parity env)
#   scripts/test-box.sh <branch> run  <command...>        # any command from the repo root
#   scripts/test-box.sh follow <id>                       # follow a run again, to its exit code
#   TEST_BOX_ALONE=1 scripts/test-box.sh ...             # wait for the whole box and hold it: for a run that measures time
#   TEST_BOX_UNFOLLOWED_STOP=<seconds> scripts/test-box.sh ...  # stop the run once nobody has followed it this long (default 14400, 4 hours)
# Host: ssh alias in $PMO_TEST_BOX (default contabo-test). The box side is scripts/test-box-remote.sh.
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,9p' "$0" >&2; exit 2; }
if [ "$1" = follow ] && { [ $# -ne 2 ] || ! [[ "$2" =~ ^[0-9]{8}-[0-9]{6}-[0-9]+$ ]]; }; then
  echo "[test-box] follow takes one run id, such as 20260131-094500-1234 (printed when the run starts)" >&2; exit 2
fi
unfollowed="${TEST_BOX_UNFOLLOWED_STOP:-14400}"
[[ "$unfollowed" =~ ^[1-9][0-9]*$ ]] || { echo "[test-box] TEST_BOX_UNFOLLOWED_STOP takes a whole number of seconds" >&2; exit 2; }
# The run is DETACHED on the box: its script, its log and its exit code live in ~/.tb/<id>.* there, and
# this side only follows the log. A dropped connection or a sleeping Mac (7 Dec: a closed lid lost a
# 667-test run at test 127) no longer ends the run: this side reconnects and carries on from the line
# it last printed. Only Ctrl-C (INT) stops the run on the box. TERM stops this side alone (#3543: an
# agent session stops a background command after 2 hours); `follow <id>` picks the run up again.
# A run that nobody follows for $unfollowed seconds stops itself, so an abandoned one frees its slot (#3443).
# The caller's E2E_* settings (E2E_SERVER, E2E_WORKERS, ...) travel with the run.
envs=""; while IFS= read -r v; do envs+="$(printf '%q ' "$v")"; done < <(env | grep -E '^(E2E_[A-Z0-9_]+|TEST_BOX_ALONE)=' || true)
S=(ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=30 -o ServerAliveCountMax=4 "${PMO_TEST_BOX:-contabo-test}")
# Runs on the box beside the run, in its process group: $1 = run id, $2 = the limit in seconds. A follower is
# the `tail` below. Only pgrep's exit code 1 means "no follower"; any other failure must not stop a run.
# The "still running" line (every half hour by default) ends the `tail` of a dropped connection, which
# otherwise lives on while the log is quiet and looks like a follower.
watch_followers() {
  local rc seen=$EPOCHSECONDS beat=$EPOCHSECONDS
  while sleep $(($2 / 240 + 1)) && kill -0 $$ 2>/dev/null && [ ! -e ~/.tb/"$1.rc" ]; do
    [ $((EPOCHSECONDS - beat)) -lt $(($2 / 8)) ] || { echo "[test-box] still running"; beat=$EPOCHSECONDS; }
    rc=0; pgrep -f "tail .*$1\\.log" >/dev/null || rc=$?
    [ "$rc" = 1 ] || seen=$EPOCHSECONDS
    [ $((EPOCHSECONDS - seen)) -lt "$2" ] || { echo "[test-box] nobody followed this run for $2 seconds: stopping it"; kill -- -$$; }
  done
}
start_run() {
  "${S[@]}" "mkdir -p ~/.tb && find ~/.tb -type f -mtime +3 -delete; cat > $t.sh" < "$(dirname "$0")/test-box-remote.sh"
  # setsid makes the run its own process group, so the pid it records also names the group to stop.
  printf '%s\necho $$ > %s.pid\nwatch_followers %s %s &\nenv %s bash %s.sh %s\necho $? > %s.rc\n' \
    "$(declare -f watch_followers)" "$t" "$id" "$unfollowed" "$envs" "$t" "$(printf '%q ' "$@")" "$t" \
    | "${S[@]}" "cat > $t.run"
  echo "[test-box] run $id on the box, log ~/.tb/$id.log" >&2
  "${S[@]}" "nohup setsid bash $t.run > $t.log 2>&1 < /dev/null &"
}
if [ "$1" = follow ]; then
  id="$2"; t="\$HOME/.tb/$id"
  "${S[@]}" "test -e $t.run" || {
    [ $? -ne 255 ] || { echo "[test-box] cannot reach the box" >&2; exit 255; }
    echo "[test-box] no run $id on the box (it keeps a run's files for three days)" >&2; exit 2
  }
else
  id="$(date +%Y%m%d-%H%M%S)-$$"; t="\$HOME/.tb/$id"
  start_run "$@"
fi
seen="$(mktemp)"
trap 'rm -f "$seen"' EXIT
follower=""
stop_follower() { [ -z "$follower" ] || kill "$follower" 2>/dev/null || true; }
trap 'stop_follower; "${S[@]}" "kill -- -\$(cat $t.pid) 2>/dev/null" || true; exit 130' INT
trap 'stop_follower; echo "[test-box] stopped following; the run continues on the box. Follow it again: scripts/test-box.sh follow $id" >&2; exit 143' TERM
while :; do
  # tail ends when the run ends (--pid) or the connection drops; either way, look for the exit code.
  # It runs in the background under `wait`, because bash runs a trap only between foreground commands.
  "${S[@]}" "until [ -s $t.pid ]; do sleep 1; done; tail -n +$(( $(wc -l < "$seen") + 1 )) --pid=\$(cat $t.pid) -f $t.log" 2>/dev/null > >(tee -a "$seen") &
  follower=$!; wait "$follower" || true; follower=""
  # A run that was stopped leaves no exit code. The second cat covers a run that ends between the checks.
  rc="$("${S[@]}" "cat $t.rc 2>/dev/null || [ ! -s $t.pid ] || kill -0 \$(cat $t.pid) 2>/dev/null || cat $t.rc 2>/dev/null || echo stopped" 2>/dev/null || true)"
  if [ -n "$rc" ]; then
    "${S[@]}" "tail -n +$(( $(wc -l < "$seen") + 1 )) $t.log" 2>/dev/null || true
    [ "$rc" != stopped ] || { echo "[test-box] run $id ended without an exit code: it was stopped" >&2; exit 1; }
    exit "$rc"
  fi
  echo "[test-box] connection lost; the run continues on the box (log ~/.tb/$id.log). Reconnecting." >&2
  sleep 15
done
