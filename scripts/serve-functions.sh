#!/usr/bin/env bash
# scripts/serve-functions.sh — served-edge-fn e2e wrapper (spike §3.2 productionized).
# Usage: scripts/with-db-lock.sh scripts/serve-functions.sh -- npx playwright test e2e/AC-ENA-053-*
#
# Wraps the spike's local recipe: start `supabase functions serve --no-verify-jwt` in the
# background, poll `/functions/v1/health` (60x2s) until it answers, run the caller's command,
# then tear down — killing the CLI process AND force-removing the runtime container (a plain
# SIGTERM leaks `supabase_edge_runtime_pmo-portal` — spike fact). Must run wrapped in
# `scripts/with-db-lock.sh` (this script does not take the lock itself — callers hold it only as
# long as the served-fn window needs, per the shared-stack hygiene rule).
set -euo pipefail
# Job control ON: without it, `cmd &` in a non-interactive script shares the SCRIPT's own process
# group (verified empirically — `ps -o pgid` on the background job matches the parent, not its own
# PID), so a process-group kill can't target it in isolation. `set -m` gives the background job its
# OWN process group (PGID == its PID), which `kill -- -"$CLI_PID"` below then targets directly —
# reaching the CLI wrapper's forked `supabase-go` child AND any of ITS children too (not just a
# single direct child), fixing the trap's "only walks one level of pkill -P" gap (Slice-0 fix-round
# finding 6).
set -m

# 1. serve bg (self-manages its runtime container; [edge_runtime] enabled=false stays — the CLI
# brings up its own local/ECR runtime image regardless of that config flag, spike-verified).
# --env-file is optional local override (e.g. ERPNEXT_TEST_FAULTS=1 for fault-seam dev testing);
# supabase/functions/.env.local is gitignored and not committed, so `supabase functions serve`
# is only passed --env-file when a developer has actually created one (a missing path is a hard
# CLI error, not a silent skip — verified).
# ADR-0057 local-lane parity: inside the served runtime SUPABASE_URL is the INTERNAL Kong URL
# (http://kong:8000), but locally-issued tokens carry iss=http://127.0.0.1:54321/auth/v1 — so a
# JWKS-verifying fn's derived-issuer default (`${SUPABASE_URL}/auth/v1`) can never match and every
# caller JWT 401s (found by the first real served-lane run of such a fn, AC-ENA-053 post-merge;
# CI's integration lane has edge_runtime off, so it never hit this). Pin the issuer via the
# EDGE_JWT_ISSUER override the verifier honors (NOT `SUPABASE_JWT_ISSUER`: the CLI/platform
# REJECTS env names starting with SUPABASE_ in --env-file and function secrets, silently skipping
# them — CLI log "Env name cannot start with SUPABASE_") — merged into one env file with the
# developer's optional .env.local, whose lines come LAST so a developer-set value wins under
# godotenv's last-wins parsing. The merged file lives in mktemp and is never printed.
# Slot parity (test box, #3218): PMO_E2E_SUPABASE_PORT retargets this issuer pin and the health
# gate below at that slot's stack port; unset = the classic 54321 (slot 1 / any Mac).
API_PORT="${PMO_E2E_SUPABASE_PORT:-54321}"
MERGED_ENV_FILE=$(mktemp)
echo "EDGE_JWT_ISSUER=http://127.0.0.1:${API_PORT}/auth/v1" > "$MERGED_ENV_FILE"
# Local ERPNext bench allowance (#1318): the bench is plain http on a Docker host, which the shared
# ERP host guard refuses. This flag lets the served functions reach ONLY the listed bench origins
# (ERPNEXT_LOCAL_BENCH_ORIGINS, default http://host.docker.internal:8080,http://localhost:8080), and
# the guard honours it only while SUPABASE_URL is a local stack, so it is inert on a hosted project.
# A developer can turn it off with ERPNEXT_ALLOW_LOCAL_BENCH=0 in the shell or .env.local.
echo "ERPNEXT_ALLOW_LOCAL_BENCH=1" >> "$MERGED_ENV_FILE"
# Pass-through of served-fn e2e test secrets from the SHELL env (the CLI's Deno runtime reads only
# --env-file, not inherited env). A served-fn e2e that signs a webhook / calls the sweep must inject
# its secret without editing the gitignored .env.local — the test runner exports these, we forward
# them into the merged env-file when set. Only NON-secret-in-repo test values (the CI/dev harness
# sets them); absent = unset (feature simply inert).
#   EXTERNAL_CONNECT_ENABLED — feature flag; when set to 'true' in the shell, the served ClickUp/
#     ERPNext paths become active for the e2e run. Absent/other ⇒ inert (fail-closed legacy path).
#   SITE_URL                 — the app origin the invite email links to; admin-invite-user refuses
#     without it (the AC-INV invite journeys export the app's local origin).
#   CLICKUP_WEBHOOK_SECRET   — no longer read by the handler (ClickUp resolves its webhook secret per org
#     from the binding); kept in the pass-through list so older harnesses stay harmless.
#   ODOO_SWEEP_SECRET        — the Odoo journeys call the sweep themselves; both sides need the same value.
#   AGENT_MODEL_*            — a local stand-in model for agent-chat (scripts/isolation-proof.sh, #2383).
for _v in SITE_URL AGENT_MODEL_BASE_URL AGENT_MODEL_API_KEY AGENT_MODEL_ID ERPNEXT_ALLOW_LOCAL_BENCH ERPNEXT_LOCAL_BENCH_ORIGINS DEMO_ERP_WEBHOOK_SECRET ERPNEXT_SWEEP_SECRET ODOO_SWEEP_SECRET EXTERNAL_CONNECT_ENABLED CLICKUP_WEBHOOK_SECRET LOCAL_BENCH_KEY LOCAL_BENCH_SECRET ERPNEXT_TEST_FAULTS ERPNEXT_TEST_FAULTS_ALLOW_HOST E2E_INLINE_KEY E2E_INLINE_SECRET AC_ENA_050_TEST_ONLY_KEY AC_ENA_050_TEST_ONLY_SECRET AC_ENA_051_TEST_ONLY_KEY AC_ENA_051_TEST_ONLY_SECRET ERPNEXT_API_KEY ERPNEXT_API_SECRET; do
  if [ -n "${!_v:-}" ]; then echo "${_v}=${!_v}" >> "$MERGED_ENV_FILE"; fi
done
if [ -f supabase/functions/.env.local ]; then
  cat supabase/functions/.env.local >> "$MERGED_ENV_FILE"
fi
ENV_FILE_ARGS=(--env-file "$MERGED_ENV_FILE")
# `functions serve` watches the repository and restarts its runtime on every write there. The browser sign-ins that Playwright
# captures before a spec would do that, and the spec's first function call would get 503 (#3375), so they go outside it.
OWN_AUTH_DIR=""
if [ -z "${E2E_AUTH_DIR:-}" ]; then OWN_AUTH_DIR=$(mktemp -d); export E2E_AUTH_DIR="$OWN_AUTH_DIR"; fi
# macOS ships bash 3.2, where "${arr[@]}" on an EMPTY array trips `set -u` ("unbound variable") —
# fixed only in bash 4.4+. The `+` parameter-expansion guard is the portable workaround.
supabase functions serve --no-verify-jwt "${ENV_FILE_ARGS[@]+"${ENV_FILE_ARGS[@]}"}" >/tmp/functions-serve.log 2>&1 &
CLI_PID=$!
# The `supabase` CLI wrapper forks a `supabase-go` child that does the real serving; a plain
# `kill $CLI_PID` only signals the wrapper — the child survives, reparents to init, and keeps
# holding :54321 (verified empirically: repeatable across runs, not a one-off race). Belt-and-braces
# teardown (Slice-0 fix-round finding 6 — a bare `trap cleanup EXIT` misses SIGTERM/SIGINT/SIGHUP,
# leaking an orphaned `supabase-go`/deno tree + the runtime container when this script itself is
# killed, e.g. a CI job timeout or a developer Ctrl-C):
#   1. kill the WHOLE process group (`set -m` above put CLI_PID in its own group) — reaches the
#      wrapper, its `supabase-go` child, AND any grandchildren the child itself forks, not just one
#      pkill -P level deep.
#   2. pkill -P + a direct kill as a fallback in case a child raced past the group-kill's signal
#      delivery window (scoped to OUR CLI_PID's own tree, never a broad name-based pkill — this host
#      runs other agents' own `supabase functions serve` in other worktrees).
#   3. force-remove the runtime container regardless (a plain SIGTERM alone leaks it — spike fact).
cleanup() {
  kill -- -"$CLI_PID" 2>/dev/null || true
  pkill -P "$CLI_PID" 2>/dev/null || true
  kill "$CLI_PID" 2>/dev/null || true
  docker rm -f supabase_edge_runtime_pmo-portal >/dev/null 2>&1 || true
  rm -f "$MERGED_ENV_FILE" 2>/dev/null || true
  if [ -n "$OWN_AUTH_DIR" ]; then rm -rf "$OWN_AUTH_DIR"; fi
}
# EXIT covers normal/`set -e` termination; INT/TERM/HUP must ALSO exit explicitly afterward — a
# bash trap handler for a non-EXIT signal does NOT itself terminate the script (verified empirically:
# without the trailing `exit`, execution resumes at the line AFTER the interrupted command instead
# of tearing down), which would otherwise leave this script running past a killed serve process.
# 128+signum is the POSIX convention for a signal-caused exit code (INT=2, HUP=1, TERM=15).
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM
trap 'cleanup; exit 129' HUP

# 2. health gate (60x2s)
for i in $(seq 1 60); do
  curl -sf "http://localhost:${API_PORT}/functions/v1/health" >/dev/null && break || { sleep 2; }
  if [ "$i" = 60 ]; then
    echo "functions did not become healthy"
    cat /tmp/functions-serve.log
    exit 1
  fi
done
export SUPABASE_FUNCTIONS_URL="http://localhost:${API_PORT}"

# 3. run the caller's command (passed after --, or directly)
if [ "${1:-}" = "--" ]; then
  shift
fi
# A failing run prints the runtime's own log: without it a 502/503 from the served lane has no
# stated cause (the caller sees only the status code).
rc=0
"$@" || rc=$?
if [ "$rc" != 0 ]; then
  echo "--- served-function runtime log (last 200 lines) ---"
  tail -n 200 /tmp/functions-serve.log || true
  echo "--- runtime container state, then the gateway's last lines ---"
  docker ps -a --filter name=supabase_edge_runtime --format '{{.Names}} {{.Status}}' || true
  docker logs --tail 40 supabase_kong_pmo-portal 2>&1 || true
fi
exit "$rc"
