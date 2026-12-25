#!/usr/bin/env bash
set -uo pipefail
R="$HOME/tmp/filesab"; PORT=$(supabase status -o env 2>/dev/null | sed -n 's/^API_URL=".*:\([0-9]*\)"/\1/p')
(cd pmo-portal && VITE_ANALYTICS_ENABLED=false VITE_POSTHOG_KEY= VITE_SUPABASE_URL=http://127.0.0.1:5439 X_UI=0.25 X_LIB=0.1 X_MORE=0.05 npx vite build --minify false --outDir "$R/read" --emptyOutDir > "$R/read.log" 2>&1) || tail "$R/read.log"
node scripts/perf/serve-dist.mjs "$R/read" 8444 >/dev/null 2>&1 & a=$!; node scripts/perf/tmp-link.mjs "5439:$PORT" 7444:8444 & l=$!; sleep 2
PAGES_FILE="$R/pages.json" node scripts/perf/tmp-cpu.mjs 7444 companies contract; kill $a $l
