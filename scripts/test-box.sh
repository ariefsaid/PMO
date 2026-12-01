#!/usr/bin/env bash
# Run tests for a PUSHED branch on the Linux test box (docs/runbooks/test-runs.md).
#   scripts/test-box.sh <branch> unit [vitest files...]   # pmo-portal vitest (whole suite if none)
#   scripts/test-box.sh <branch> db   [pgTAP files...]    # db reset + supabase test db, one DB-lock hold
#   scripts/test-box.sh <branch> e2e  [playwright args]   # scripts/e2e-local.sh --reset (CI-parity env)
#   scripts/test-box.sh <branch> run  <command...>        # any command from the repo root
# Host: ssh alias in $PMO_TEST_BOX (default contabo-test).
# ponytail: one checkout, one run at a time (flock on the box); add per-run worktrees if it queues.
# `run` evals its %q-quoted argv: without it a multi-word command arrives as one word, and fails.
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,7p' "$0" >&2; exit 2; }
b="$1"; kind="$2"; shift 2
args=""; [ $# -gt 0 ] && args="$(printf '%q ' "$@")"
ssh -o BatchMode=yes "${PMO_TEST_BOX:-contabo-test}" "flock \$HOME/run.lock bash -lc '
  set -e; export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io; cd \$HOME/PMO
  git fetch -q origin \"$b\" && git checkout -q -f -B run FETCH_HEAD && git clean -qfd -e node_modules -e .env.local
  (cd pmo-portal && npm ci --no-audit --no-fund --silent)
  case $kind in
    unit) cd pmo-portal && npx vitest run $args ;;
    db)   scripts/with-db-lock.sh bash -c \"supabase db reset 2>&1 | tail -3 && supabase test db $args 2>&1 | tail -60\" ;;
    e2e)  E2E_WORKERS=\${E2E_WORKERS:-4} scripts/e2e-local.sh --reset $args ;;
    run)  eval $args ;;
    *)    echo \"unknown kind: $kind (unit|db|e2e|run)\" >&2; exit 2 ;;
  esac'"
