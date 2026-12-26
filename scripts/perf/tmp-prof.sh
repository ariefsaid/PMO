#!/usr/bin/env bash
# throw-away: which code uses the processor before the heading (readable build)
set -uo pipefail
R="$HOME/tmp/filesab"; API=$(supabase status -o env 2>/dev/null | sed -n 's/^API_URL="\(.*\)"/\1/p'); PORT=${API##*:}
[ -n "${KEEPDB:-}" ] || scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
(cd pmo-portal && env VITE_ANALYTICS_ENABLED=false VITE_POSTHOG_KEY= VITE_SUPABASE_URL=http://127.0.0.1:5539 npx vite build --minify false --outDir "$R/readable" --emptyOutDir >"$R/readable.log" 2>&1) || { tail -20 "$R/readable.log"; exit 1; }
node scripts/perf/serve-dist.mjs "$R/readable" 8541 >/dev/null 2>&1 & A=$!
node scripts/perf/tmp-link.mjs 5539:$PORT 7541:8541 >/dev/null & B=$!; sleep 2
PAGES_FILE="$R/pages.json" node scripts/perf/tmp-cpu.mjs 7541 companies companies purchase people
kill $A $B 2>/dev/null; true
