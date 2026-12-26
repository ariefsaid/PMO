#!/usr/bin/env bash
# throw-away: every page once as the administrator, then three more times for each page over 3.2 s
set -uo pipefail
export PERF_OUTPUT="$HOME/tmp/allpages"; rm -rf "$PERF_OUTPUT"; mkdir -p "$PERF_OUTPUT"
eval "$(supabase status -o env 2>/dev/null)"; export PERF_DB_URL="$DB_URL" PERF_URL=https://127.0.0.1:4391
scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f scripts/perf/large-org-seed.sql -f scripts/perf/large-org-field-seed.sql >/dev/null || exit 1
(cd pmo-portal && env VITE_ANALYTICS_ENABLED=false VITE_POSTHOG_KEY= VITE_SUPABASE_URL="$API_URL" VITE_SUPABASE_ANON_KEY="$ANON_KEY" npx vite build --outDir "$PERF_OUTPUT/dist" --emptyOutDir >"$PERF_OUTPUT/build.log" 2>&1) || { tail "$PERF_OUTPUT/build.log"; exit 1; }
node scripts/perf/serve-dist.mjs "$PERF_OUTPUT/dist" 4391 >/dev/null 2>&1 & S=$!; sleep 2
node scripts/perf/route-sweep.mjs probe --roles admin 2>&1 | tail -3
node scripts/perf/route-sweep.mjs measure --roles admin --runs 1 2>&1 | tail -3
node scripts/perf/route-sweep.mjs report --runs 1 | tail -3
kill $S; ls -la "$PERF_OUTPUT"
