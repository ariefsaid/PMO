#!/usr/bin/env bash
# Dedicated performance job; never seeds the ordinary acceptance stack.
set -euo pipefail
: "${PMO_DB_LOCK_HELD:?Run under scripts/with-db-lock.sh}"
export PERF_OUTPUT="${PERF_OUTPUT:-/tmp/pmo-read-budget-ci}"
# https: the app is measured as production serves it — over HTTP/2 (#3415). The self-signed
# certificate comes from the same per-run helper the e2e harness uses; Playwright's config accepts
# it (read-budget.config.ts) and the readiness probe below ignores it too.
export PERF_URL="${PERF_URL:-https://127.0.0.1:4277}"
# Two lines: key path, then cert path (scripts/lib/e2e-tls-cert.sh). One `read` per line — a single
# `read -r A B` would put the cert path nowhere and the preview would silently serve http.
{ read -r E2E_TLS_KEY; read -r E2E_TLS_CERT; } < <(bash scripts/lib/e2e-tls-cert.sh)
: "${E2E_TLS_KEY:?the certificate helper printed no key path}" "${E2E_TLS_CERT:?the certificate helper printed no cert path}"
export E2E_TLS_KEY E2E_TLS_CERT
export PERF_BUDGET_RELEASE=1
if [ "${1:-}" = --blocking ]; then export PERF_BUDGET_BLOCKING=1; fi
# The stack is this checkout's own (a test-box slot k>1 has its own ports, #3345): take the API and
# database URLs from `supabase status` instead of fixed ports, and build the app against them.
eval "$(supabase status -o env)"
: "${API_URL:?supabase status gave no API_URL}" "${DB_URL:?supabase status gave no DB_URL}"
export PERF_API_URL="${PERF_API_URL:-$API_URL}" PERF_DB_URL="${PERF_DB_URL:-$DB_URL}"
export VITE_SUPABASE_URL="$PERF_API_URL" VITE_SUPABASE_ANON_KEY="${ANON_KEY:?supabase status gave no ANON_KEY}"
cleanup() {
  if [ -n "${preview_pid:-}" ]; then kill "$preview_pid" 2>/dev/null || true; wait "$preview_pid" 2>/dev/null || true; fi
  supabase db reset --local
}
trap cleanup EXIT
if [ "${1:-}" != --baseline ] && [ "${1:-}" != --capture ]; then
  if [ "${PERF_BUDGET_BLOCKING:-0}" = 1 ]; then node scripts/perf/read-budget-ratchet.mjs
  else node scripts/perf/read-budget-ratchet.mjs || echo 'READ BUDGET ratchet failed (report only)' >&2; fi
fi
supabase db reset --local
# The recorded ceilings were measured without the large invoice and timesheet sets (#2480); keep the same data.
psql "$PERF_DB_URL" -v ON_ERROR_STOP=1 -v invoices=0 -v timesheet_lines=0 -f scripts/perf/large-org-seed.sql -f scripts/perf/large-org-field-seed.sql
(cd pmo-portal && npx vite build --mode perf --outDir /tmp/pmo-read-budget-dist)
(cd pmo-portal && exec node node_modules/vite/bin/vite.js preview --outDir /tmp/pmo-read-budget-dist --host 127.0.0.1 --port "${PERF_URL##*:}" --strictPort) &
preview_pid=$!
for i in {1..30}; do if curl -fsSk "$PERF_URL" >/dev/null 2>&1; then break; fi; sleep 1; done
if [ "${1:-}" = --baseline ]; then
  export PERF_BASE_SHA="${PERF_BASE_SHA:-$(git rev-parse origin/dev)}"
  node scripts/perf/read-budget.mjs --initialize
elif [ "${1:-}" = --remeasure ]; then
  node scripts/perf/read-budget.mjs --write
elif [ "${1:-}" = --capture ]; then
  node scripts/perf/read-budget.mjs --capture
else
  node scripts/perf/read-budget.mjs --prepare
  (cd pmo-portal && npx playwright test --config e2e/read-budget.config.ts)
fi
