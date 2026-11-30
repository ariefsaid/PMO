#!/usr/bin/env bash
# Dedicated performance job; never seeds the ordinary acceptance stack.
set -euo pipefail
: "${PMO_DB_LOCK_HELD:?Run under scripts/with-db-lock.sh}"
export PERF_OUTPUT="${PERF_OUTPUT:-/tmp/pmo-read-budget-ci}"
export PERF_URL="${PERF_URL:-http://127.0.0.1:4277}"
export PERF_BUDGET_RELEASE=1
cleanup() {
  if [ -n "${preview_pid:-}" ]; then kill "$preview_pid" 2>/dev/null || true; wait "$preview_pid" 2>/dev/null || true; fi
  supabase db reset --local
}
trap cleanup EXIT
if [ "${1:-}" != --baseline ]; then node scripts/perf/read-budget-ratchet.mjs; fi
supabase db reset --local
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -v ON_ERROR_STOP=1 -f scripts/perf/large-org-seed.sql -f scripts/perf/large-org-field-seed.sql
(cd pmo-portal && npx vite build --mode perf --outDir /tmp/pmo-read-budget-dist)
(cd pmo-portal && exec node node_modules/vite/bin/vite.js preview --outDir /tmp/pmo-read-budget-dist --host 127.0.0.1 --port "${PERF_URL##*:}" --strictPort) &
preview_pid=$!
for i in {1..30}; do if curl -fsS "$PERF_URL" >/dev/null 2>&1; then break; fi; sleep 1; done
if [ "${1:-}" = --baseline ]; then
  export PERF_BASE_SHA="${PERF_BASE_SHA:-$(git rev-parse origin/dev)}"
  node scripts/perf/read-budget.mjs --initialize
elif [ "${1:-}" = --remeasure ]; then
  node scripts/perf/read-budget.mjs --write
else
  node scripts/perf/read-budget.mjs --prepare
  (cd pmo-portal && npx playwright test --config e2e/read-budget.config.ts)
fi
