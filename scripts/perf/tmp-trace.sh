#!/usr/bin/env bash
set -uo pipefail
R="$HOME/tmp/filesab"; PORT=$(supabase status -o env 2>/dev/null | sed -n 's/^API_URL=".*:\([0-9]*\)"/\1/p')
node scripts/perf/serve-dist.mjs "$R/mid" 8442 >/dev/null 2>&1 & a=$!; node scripts/perf/tmp-link.mjs "5439:$PORT" 7442:8442 & l=$!; sleep 2
PAGES_FILE="$R/pages.json" node scripts/perf/tmp-trace.mjs 7442 companies contract; kill $a $l
