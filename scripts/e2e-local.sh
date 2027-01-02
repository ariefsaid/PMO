#!/usr/bin/env bash
# e2e-local.sh — run the Playwright e2e suite locally with CI-PARITY environment.
#
# Running e2e in a fresh worktree bit us repeatedly (2026-07-11): a missing .env.local, a stale
# pre-#306 DB seed, and an un-exported SUPABASE_SERVICE_ROLE_KEY each looked like an app/test bug but
# were environment gaps. CI's integration job sets all of this up inline; locally it was undocumented.
# This wraps it so `scripts/e2e-local.sh` reproduces CI's environment:
#   1. (--reset; or a no-reset run that finds the DB drifted from this head's migrations #3400,
#      or the seed org missing #2638) reset the shared local DB from THIS branch's migrations + seed
#   2. write pmo-portal/.env.local exactly as ci.yml does (supabase local url/anon + the VITE_FEATURES_*
#      flags the view/agent/crm journeys need) — NOTE this OVERWRITES .env.local (regenerated each run)
#   3. export SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / VITE_SUPABASE_ANON_KEY for the service-role specs
#   4. run chromium (--workers=2) then the serial lane (--workers=1); or your pass-through args at
#      E2E_WORKERS workers (default 2)
#
# Load-lean by default (shared Mac): no DB reset, 2 workers, and ONE dev server — the analytics
# :3100 server + `consent` project start only when your args name a consent spec (E2E_CONSENT_LANE).
# The whole run holds scripts/with-db-lock.sh (the shared local stack is one Docker DB); Playwright
# starts its own dev server(s) inside that run (reuseExistingServer: false), so startup can't move out.
# The local supabase service_role key is the ephemeral demo key from `supabase status`, never a secret.
#
# Usage:
#   scripts/e2e-local.sh [--reset]                # chromium + serial lanes
#   scripts/e2e-local.sh [--reset] AC-DEL-022     # pass-through playwright args (single spec, --repeat-each, …); without --project: chromium, then serial
#   --reset: `supabase db reset` first. Needed when your branch adds/changes a migration or the seed
#            (or the shared DB is in another branch's schema); implied by E2E_SECOND_ORG=1.
#   A no-reset run compares the applied migrations with supabase/migrations/ on this head (#3400)
#   and resets INSIDE its own lock hold (net lock exclusive, exactly as --reset does) when they
#   differ — a reused slot's DB may sit at another branch's schema, and the seed org existing
#   proves nothing about the schema. The seed org missing resets the same way (#2638), so the
#   run never depends on an earlier reset hold that a sibling worktree could have invalidated.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"

# --self-test (#3400): prove the drift check's wiring — the exact node invocation the no-reset
# path makes — against fixtures, with no database, Docker or lock. Runs in CI's script-proofs
# step beside the node --test proof (scripts/e2e-local-migration-drift.test.mjs) that covers
# the comparison core itself; both must agree on what a match and a mismatch look like.
if [ "${1:-}" = --self-test ]; then
  d="$(mktemp -d "${TMPDIR:-/tmp}/e2e-local-selftest.XXXXXX")"
  trap 'rm -rf "$d"' EXIT
  printf 'select 1;\n' > "$d/0001_init_schema.sql"
  printf 'select 2;\n' > "$d/2959_project_orders_read.sql"
  printf 'select 3;\n' > "$d/2960_outbox_setup_refusal_terminal.sql"
  mkdir "$d/rollback"; printf 'select 0;\n' > "$d/rollback/2960_down.sql"
  printf 'notes\n' > "$d/notes.txt"
  all='0001|init_schema
2959|project_orders_read
2960|outbox_setup_refusal_terminal'
  out="$(printf '%s\n' "$all" | node "$REPO/scripts/lib/migration-drift.mjs" "$d")"
  [ "$out" = match ] || { echo "e2e-local self-test: FAIL — expected match, got: $out" >&2; exit 1; }
  out="$(printf '%s\n' '0001|init_schema' | node "$REPO/scripts/lib/migration-drift.mjs" "$d")"
  printf '%s\n' "$out" | grep -q 'not applied in the DB' || { echo "e2e-local self-test: FAIL — expected drift, got: $out" >&2; exit 1; }
  printf '%s\n' "$out" | grep -q '2960|outbox_setup_refusal_terminal' || { echo "e2e-local self-test: FAIL — drift must name the gap, got: $out" >&2; exit 1; }
  echo "e2e-local self-test: ok"
  exit 0
fi

reset=0
if [ "${1:-}" = --reset ]; then reset=1; shift; fi
[ "${E2E_SECOND_ORG:-}" = "1" ] && reset=1
# Node 22 (repo convention; react-router 8 needs >=22.22.0). Pick the HIGHEST installed v22 rather
# than a pinned patch — the old hardcoded v22.20.0 silently fell below the engines floor when
# react-router 8 landed, and CI tracks the latest 22 anyway.
# ⚑ `|| true`: under `set -euo pipefail` a bare assignment is NOT exempt the way the old
# `[ -d … ] && export …` idiom was, so on a machine with no nvm (or no v22) `grep` exits 1 and the
# script would die right here, silently, before printing anything.
_n22="$(ls -1 "$HOME/.nvm/versions/node" 2>/dev/null | grep '^v22\.' | sort -V | tail -1 || true)"
[ -n "${_n22:-}" ] && export PATH="$HOME/.nvm/versions/node/$_n22/bin:$PATH"

# Selecting the newest v22 is not the same as MEETING the floor — warn loudly rather than fail an
# hour into an e2e run with a confusing bundler error.
if ! node -p 'const [a,b]=process.versions.node.split(".").map(Number); a>22||(a===22&&b>=22)' 2>/dev/null | grep -q true; then
  echo "[e2e-local] WARNING: node $(node -v 2>/dev/null || echo '?') is below the v22.22.0 floor (react-router 8 engines)." >&2
  echo "[e2e-local] Run 'nvm install 22' — continuing, but failures here may be toolchain, not the app." >&2
fi

# Re-exec the whole body under the DB lock only when no caller already holds it. The wrapper
# exports PMO_DB_LOCK_HELD=1 for this case; _E2E_LOCAL_LOCKED prevents recursion after re-exec.
if [ "${_E2E_LOCAL_LOCKED:-}" != "1" ] && [ -z "${PMO_DB_LOCK_HELD:-}" ]; then
  # E2E_FAIL_FAST=1 (#1862): do not queue behind another run; print the lock holder's PID and stop.
  if [ "${E2E_FAIL_FAST:-}" = "1" ]; then
    _holder="${PMO_DB_LOCK:-$HOME/.pmo-supabase-db.lock}.holder"
    _hpid="$(sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p' "$_holder" 2>/dev/null | head -1 || true)"
    if [ -n "$_hpid" ] && kill -0 "$_hpid" 2>/dev/null; then
      echo "[e2e-local] the shared DB lock is held by pid $_hpid ($(cat "$_holder" 2>/dev/null)); E2E_FAIL_FAST=1, not waiting" >&2
      exit 75
    fi
  fi
  export _E2E_LOCAL_LOCKED=1
  [ "$reset" -eq 1 ] && set -- --reset "$@"
  exec "$REPO/scripts/with-db-lock.sh" "$0" "$@"
fi

cd "$REPO"
# Seed-state preflight (#2638): every entry into Playwright assumes the seed org literal exists.
# One read answers "did the seed actually land?" — empty output means the container did not answer
# (stack down), anything but 1 means the org is absent or was moved away.
seed_org_id="00000000-0000-0000-0000-000000000001"
seed_container="${PMO_E2E_DB_CONTAINER:-supabase_db_pmo-portal}"
seed_where="$seed_container (local Supabase stack, postgres/public.organizations)"
seed_query="select count(*) from public.organizations where id = '$seed_org_id'"
seed_count() {
  docker exec "$seed_container" psql -U postgres -d postgres -XAtc "$seed_query" 2>/dev/null || true
}
seed_org=""
if [ "$reset" -eq 1 ]; then
  echo "[e2e-local] db reset (branch: $(git branch --show-current))"
  # EXCLUSIVE box net lock (scripts/lib/net-lock.sh): the reset stops/recreates the DB
  # container — veth churn that aborts another slot's in-flight requests. On a lone machine
  # (no PMO_NET_LOCK / no flock) this is a pass-through.
  "$REPO/scripts/lib/net-lock.sh" x supabase db reset >/dev/null
  seed_org="$(seed_count)"   # #2638: a reset that reports success may still not have seeded
else
  # Migration drift check (#3400): a reused slot's DB can sit at an older migration list than the
  # checked-out head — the seed org existing proves nothing about the schema (4 Dec: a no-reset
  # browser run on an older DB sent six journeys to error boards until a seeded reset at the same
  # head). Compare the applied version|name pairs with supabase/migrations/ on this head; drift
  # resets INSIDE this lock hold under the net lock's exclusive mode, exactly as --reset does. A
  # match keeps the fast path.
  #
  # The helper is read when present, never assumed — like affected-e2e.mjs below, this script is
  # also exercised from temp checkouts that copy only the lock scripts (scripts/parallel-infra.test.mjs
  # proves lock reuse and the #2638 in-hold recovery there), where the helper does not exist. There
  # the comparison falls back to the #2638 seed preflight alone and says so loudly; a helper that IS
  # present still refuses on exit 2 (unreadable migrations dir) rather than guess.
  if [ -f "$REPO/scripts/lib/migration-drift.mjs" ]; then
    echo "[e2e-local] no db reset — comparing applied migrations with supabase/migrations on this head (#3400)"
    applied="$(docker exec "$seed_container" psql -U postgres -d postgres -XAtc \
      "select version||'|'||name from supabase_migrations.schema_migrations" 2>/dev/null || true)"
    drift="$(printf '%s\n' "$applied" | node "$REPO/scripts/lib/migration-drift.mjs" "$REPO/supabase/migrations")" || {
      echo "[e2e-local] ERROR: the migration drift check could not run — refusing to start Playwright on an unverified schema (#3400)" >&2
      exit 1
    }
    if [ "$drift" != match ]; then
      echo "[e2e-local] the local DB is NOT at this head's migrations — resetting inside this lock hold (#3400):" >&2
      printf '%s\n' "$drift" | sed 's/^/[e2e-local]   /' >&2
      "$REPO/scripts/lib/net-lock.sh" x supabase db reset >/dev/null
    else
      echo "[e2e-local] migrations match this head (fast path)"
    fi
  else
    echo "[e2e-local] WARNING: $REPO/scripts/lib/migration-drift.mjs is absent — skipping the migration drift check (#3400); only the #2638 seed preflight guards this run. If the helper moves, this fallback will not follow it." >&2
  fi
  seed_org="$(seed_count)"
  # A previous E2E_SECOND_ORG run leaves the seed org moved, and a sibling worktree's reset can
  # land in ANY hold between the caller's own reset hold and this one — the old "re-run with
  # --reset" advice put the recovery in yet another hold that could race the same way (#2638).
  # So recover INSIDE this hold: the same reset --reset would run, under the lock we already hold,
  # making reset + preflight + Playwright atomic.
  if [ "$seed_org" != 1 ]; then
    echo "[e2e-local] seed org $seed_org_id not found in $seed_where — resetting inside this lock hold (#2638)" >&2
    "$REPO/scripts/lib/net-lock.sh" x supabase db reset >/dev/null
    seed_org="$(seed_count)"
  fi
fi
if [ "$seed_org" != 1 ]; then
  _holder_path="${PMO_DB_LOCK:-$HOME/.pmo-supabase-db.lock}.holder"
  echo "[e2e-local] ERROR: the e2e seed-state preflight wants org $seed_org_id." >&2
  echo "[e2e-local]        queried: $seed_where — $seed_query" >&2
  echo "[e2e-local]        result:  '$seed_org' (empty = that container did not answer — is the local stack up?)" >&2
  echo "[e2e-local]        this run reset the DB inside its own lock hold (holder: $(cat "$_holder_path" 2>/dev/null || echo 'record unavailable')) and the org is still missing — the seed itself failed; check supabase/seed.sql and the reset output above." >&2
  exit 1
fi
# SHARED box net lock for the whole Playwright phase (scripts/lib/net-lock.sh): the resets
# above ran under the EXCLUSIVE hold; from here until exit no slot may churn Docker
# interfaces (stack start/stop, db reset take the same lock exclusive), so Chromium never
# sees a netlink change mid-flight (net::ERR_NETWORK_CHANGED, 2 Dec box finding). Pass-through
# on a lone machine (no PMO_NET_LOCK / no flock). fd 8 stays open for the script's lifetime;
# the kernel releases the shared hold on exit, crash included.
if [ -n "${PMO_NET_LOCK:-}" ] && command -v flock >/dev/null 2>&1; then
  exec 8>>"$PMO_NET_LOCK"
  flock -s 8
  echo "[e2e-local] box net lock shared: $PMO_NET_LOCK"
fi
# E2E_SECOND_ORG=1 (#621): make the seed org a NON-seed org. Every business table defaults org_id to the
# seed literal; the app never sends it; a second tenant relies on the stamp triggers to fix it up. With
# the seed org moved to another id, every "worked only because default == org" path goes red here
# instead of at the client. FK/trigger checks are off for the rewrite only (replica role), which is
# what makes the id move atomic. Helpers read E2E_ORG_ID; anything else that hardcodes the literal is a
# test assumption, not an app bug.
if [ "${E2E_SECOND_ORG:-}" = "1" ]; then
  export E2E_ORG_ID="b0000000-0000-0000-0000-00000000000b"
  docker exec -i "$seed_container" psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 -q -c "
    do \$\$ declare t record; b uuid := '${E2E_ORG_ID}'; a uuid := '00000000-0000-0000-0000-000000000001';
    begin
      set local session_replication_role = replica;   -- FK (system) triggers off for the move
      -- replica role is not enough: 0190's immutability trigger is ENABLE ALWAYS. Disable ALL triggers
      -- (user + FK) on the touched tables for the move, then re-enable.
      for t in select c.table_name from information_schema.columns c join pg_tables p on p.tablename = c.table_name and p.schemaname = 'public'
               where c.table_schema = 'public' and c.column_name = 'org_id' loop
        execute format('alter table public.%I disable trigger user', t.table_name);
        execute format('update public.%I set org_id = \$1 where org_id = \$2', t.table_name) using b, a;
      end loop;
      alter table public.organizations disable trigger user;
      update public.organizations set id = b where id = a;
      alter table public.organizations enable trigger user;
      for t in select c.table_name from information_schema.columns c join pg_tables p on p.tablename = c.table_name and p.schemaname = 'public'
               where c.table_schema = 'public' and c.column_name = 'org_id' loop
        execute format('alter table public.%I enable trigger user', t.table_name);
      end loop;
    end \$\$;"
  echo "[e2e-local] SECOND-ORG mode: seed org moved to ${E2E_ORG_ID}"
fi

eval "$(supabase status -o env)"
{
  echo "VITE_SUPABASE_URL=${API_URL}"
  echo "VITE_SUPABASE_ANON_KEY=${ANON_KEY}"
  echo "VITE_FEATURES_USERVIEWS=true"
  echo "VITE_FEATURES_AI_COMPOSER=true"
  echo "VITE_FEATURES_AGENT_ASSISTANT=true"
  echo "VITE_FEATURES_CRM=true"
} > pmo-portal/.env.local
export SUPABASE_URL="${API_URL}" \
       SUPABASE_SERVICE_ROLE_KEY="${SERVICE_ROLE_KEY}" \
       VITE_SUPABASE_ANON_KEY="${ANON_KEY}"
echo "[e2e-local] env ready (service key: ${SUPABASE_SERVICE_ROLE_KEY:+set})"

cd pmo-portal

# #1862: keep :3000 (local GoTrue only allows redirects to localhost:3000, so auth-email journeys such as
# the password reset need it) and fall back to a free port only when another worktree's server holds it.
# A caller-pinned E2E_PORT / E2E_CONSENT_PORT wins. playwright.config.ts reads both; CI never runs this
# script, so its default (3000/3100) is unchanged. A fallback port prints a warning for that reason.
export E2E_PORT="${E2E_PORT:-$(node "$REPO/scripts/lib/pick-port.mjs" 3000)}"
export E2E_CONSENT_PORT="${E2E_CONSENT_PORT:-$(node "$REPO/scripts/lib/pick-port.mjs" 3100 "$E2E_PORT")}"
[ "$E2E_PORT" = 3000 ] || echo "[e2e-local] WARNING: :3000 is busy, using :$E2E_PORT - auth-email journeys (password reset/invite redirects) need :3000 and will not land here" >&2
echo "[e2e-local] app port: $E2E_PORT (consent lane port: $E2E_CONSENT_PORT)"
# One dev server unless the args reach the consent lane (its specs need the analytics :3100 server).
case " $* " in
  *consent*|*AC-CON-*|*AC-VISUAL-CHECKBOX*) export E2E_CONSENT_LANE=1 ;;
  *) export E2E_CONSENT_LANE=0 ;;
esac

# E2E_SERVER=build (CI parity; the test box's default): pre-build OUTSIDE Playwright's 120 s webServer
# window. On a loaded box the vite build itself does not fit in that window (three box runs died there
# on 2 Dec before any test ran), so build first — the webServer command (playwright.config.ts) still
# runs e2e-build-cache.sh, and E2E_BUILD_CACHE=1 opens that script's CI-only cache gate so the same
# commit/env/.env.local hashes to the same key: the webServer finds the cache and only starts
# `vite preview`. A cache miss here would degrade to today's in-window rebuild; CI is untouched (it
# never runs this script, and CI=true keeps the cache gate open there regardless of this variable).
# Placed AFTER the consent-lane decision above so a consent-lane run also pre-builds dist-consent.
if [ "${E2E_SERVER:-}" = build ]; then
  # The build is served over https. GoTrue closes its OAuth consent page without an answer when the stack still announces the
  # committed http site_url (AC-CTM-017: net::ERR_EMPTY_RESPONSE), so name the setting here. CI and the test box rewrite it.
  site_url="$(docker exec "${seed_container/_db_/_auth_}" printenv GOTRUE_SITE_URL 2>/dev/null || true)"
  case "$site_url" in
    http://*) echo "[e2e-local] WARNING: the stack announces site_url $site_url but this build is https - the command-line sign-in journeys (AC-CTM-017) will fail. Run scripts/lib/slot-auth-config.sh supabase/config.toml $E2E_PORT, then restart the stack" >&2 ;;
  esac
  export E2E_BUILD_CACHE=1
  echo "[e2e-local] E2E_SERVER=build: pre-building dist before Playwright (webServer then only serves)"
  bash "$REPO/scripts/e2e-build-cache.sh" dist
  if [ "$E2E_CONSENT_LANE" = 1 ]; then
    # Same build-time analytics env the consent webServer bakes in (playwright.config.ts, build-time
    # import.meta.env substitution). The cache key hashes VITE_* — if these drift from the config,
    # the webServer cache-misses and rebuilds (slow, never wrong), so keep the two in step.
    echo "[e2e-local] pre-building dist-consent with the consent webServer's baked analytics env"
    VITE_ANALYTICS_ENABLED=true VITE_POSTHOG_KEY=phc_e2econsentlanefakekey00000 VITE_POSTHOG_HOST=https://ph-e2e.invalid \
      bash "$REPO/scripts/e2e-build-cache.sh" dist-consent
  fi
fi
# Playwright CLEARS its outputDir at the start of every invocation, so two phases sharing the config
# default (`os.tmpdir()/pmo-portal-test-results`, playwright.config.ts) delete each other's evidence:
# phase 2 used to wipe phase 1's traces/videos/error-context, and a red chromium spec could no longer
# be root-caused from its trace (#1870). Each phase gets its own subdir under the config root — read
# from the config by affected-e2e.mjs, so this cannot drift from outputDir. A single invocation (the
# pass-through branch above) keeps the default.
#
# The helper is read when present, never assumed: this script is also exercised from a temp dir that
# copies only the lock scripts (scripts/parallel-infra.test.mjs proves lock re-use there), where the
# relative path does not exist. In that case FALL BACK to the config's documented default — `os.tmpdir()`
# IS `$TMPDIR` — and say so loudly: dying on MODULE_NOT_FOUND would break the run, and silently
# sharing one dir would bring back #1870. A helper that is present but throws (config reshaped) still
# fails the run: under `set -e` the assignment inherits its non-zero status, so drift stays loud.
results_root="${TMPDIR:-/tmp}"
results_root="${results_root%/}/pmo-portal-test-results"
if [ -f "$REPO/scripts/affected-e2e.mjs" ]; then
  results_root="$(node "$REPO/scripts/affected-e2e.mjs" --results-root)"
else
  echo "[e2e-local] WARNING: $REPO/scripts/affected-e2e.mjs is absent — using the playwright.config.ts default artifact root ($results_root). If the config moves outputDir, this fallback will not follow it." >&2
fi
# A skipped test proves nothing: after each lane, every skip needs a reason in scripts/check-e2e-skips.mjs (owner, 30 Dec 2026).
# CI makes the same check over all lanes together. A caller with its own --reporter writes no report here, so it is not checked.
play() {
  local report rc=0; report="$(mktemp "${TMPDIR:-/tmp}/e2e-skips.XXXXXX")"
  E2E_SKIP_REPORT="$report" npx playwright test "$@" || rc=$?
  if [ -s "$report" ] && [ -f "$REPO/scripts/check-e2e-skips.mjs" ]; then
    node "$REPO/scripts/check-e2e-skips.mjs" --partial "$report" || { [ "$rc" != 0 ] || rc=1; }
  fi
  rm -f "$report"; return "$rc"
}
if [ "$#" -gt 0 ]; then
  # Pass-through workers honour E2E_WORKERS (default 2) so a caller — e.g. affected-e2e.mjs --run's
  # serial phase — can pick the worker count per invocation without stacking a second --workers
  # flag (playwright's last-flag-wins would bury which value actually ran).
  workers="${E2E_WORKERS:-2}"
  case " $* " in
    *" --list"*) exec npx playwright test "--workers=$workers" "$@" ;;
    *" --project"*)
      echo "[e2e-local] playwright --workers=$workers $* (consent lane: $E2E_CONSENT_LANE)"
      play "--workers=$workers" "$@"; exit $? ;;
  esac
  # No --project: playwright would run the chromium and serial projects AT THE SAME TIME, so a serial
  # spec's org-wide setting (a configured senior approver set) bleeds into a parallel journey (1 Dec: AC-IMP-090 +
  # JOB-PU10-senior went red together, green apart). Same order as the full run below: chromium, then serial.
  # A pass-through whose arguments match nothing would exit 0 with no results (--pass-with-no-tests per lane).
  _n="$(npx playwright test --project=chromium --project=serial --list "$@" 2>/dev/null | sed -n 's/^Total: \([0-9]*\) test.*/\1/p')"
  [ "${_n:-0}" -gt 0 ] || { echo "[e2e-local] no tests match: $* (chromium + serial)" >&2; exit 1; }
  echo "[e2e-local] playwright $* — chromium (--workers=$workers), then serial (--workers=1)$([ "$E2E_CONSENT_LANE" = 1 ] && echo ', then consent') (consent lane: $E2E_CONSENT_LANE)"
  play --project=chromium "--workers=$workers" --pass-with-no-tests --output="$results_root/chromium" "$@"
  play --project=serial --workers=1 --pass-with-no-tests --output="$results_root/serial" "$@"
  [ "$E2E_CONSENT_LANE" = 1 ] && play --project=consent --workers=1 --pass-with-no-tests --output="$results_root/consent" "$@"
  exit 0
fi

echo "[e2e-local] phase 1: chromium (--workers=2) — failure artifacts: $results_root/chromium"
play --project=chromium --workers=2 --output="$results_root/chromium"
echo "[e2e-local] phase 2: serial (--workers=1) — failure artifacts: $results_root/serial"
play --project=serial --workers=1 --output="$results_root/serial"
echo "[e2e-local] failure artifacts (trace, video, error-context): chromium → $results_root/chromium | serial → $results_root/serial"
