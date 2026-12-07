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
# Keep-alive: a silent run (npm ci, a quiet suite) otherwise loses the connection on idle NAT and the Mac
# waits forever for a run that already ended (1 Dec).
# The caller's E2E_* settings (E2E_SERVER, E2E_WORKERS, ...) travel with the run.
envs=""; while IFS= read -r v; do envs+="$(printf '%q ' "$v")"; done < <(env | grep -E '^(E2E_[A-Z0-9_]+|TEST_BOX_ALONE)=' || true)
exec ssh -o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=10 "${PMO_TEST_BOX:-contabo-test}" \
  "env $envs bash -s -- $(printf '%q ' "$@")" < "$(dirname "$0")/test-box-remote.sh"
