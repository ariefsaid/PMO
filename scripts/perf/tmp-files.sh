#!/usr/bin/env bash
# throw-away: page files grouped three ways, first visit on a slow phone, versions in turn
set -uo pipefail
R="$HOME/tmp/filesab"; mkdir -p "$R"
API=$(supabase status -o env 2>/dev/null | sed -n 's/^API_URL="\(.*\)"/\1/p'); PORT=${API##*:}
DB="$(docker ps --format '{{.Names}}' | grep -x "supabase_db_$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)")"
scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
q() { docker exec "$DB" psql -U postgres -XAtc "$1"; }
P=$(q "select p.id from projects p join work_orders w on w.project_id=p.id group by 1 order by count(*) desc,1 limit 1"); [ -n "$P" ] || P=$(q "select id from projects limit 1")
C=$(q "select procurement_id from purchase_orders group by 1 order by count(*) desc,1 limit 1")
echo "{\"home\":\"/\",\"overview\":\"/projects/$P\",\"contract\":\"/projects/$P/contract\",\"purchase\":\"/procurement/$C\",\"approvals\":\"/approvals\",\"companies\":\"/companies\",\"stock\":\"/stock\"}" | tee "$R/pages.json"
b() { n=$1; shift; (cd pmo-portal && env VITE_ANALYTICS_ENABLED=false VITE_POSTHOG_KEY= VITE_SUPABASE_URL=http://127.0.0.1:5439 "$@" npx vite build --outDir "$R/$n" --emptyOutDir >"$R/$n.log" 2>&1) || { tail -20 "$R/$n.log"; exit 1; }; echo "$n $(ls "$R/$n/assets" | grep -c '\.js$') files"; }
b old A=1 & b mid X_UI=0.25 X_LIB=0.1 X_MORE=0.05 & b far X_UI=0.1 X_LIB=0.05 X_MORE=0.02 X_MAX=4000 & wait
k=8441; pids=(); ports=("5439:$PORT"); for n in old mid far; do node scripts/perf/serve-dist.mjs "$R/$n" $k >"$R/$n.serve" 2>&1 & pids+=($!); ports+=("$((k-1000)):$k"); k=$((k+1)); done
node scripts/perf/tmp-link.mjs "${ports[@]}" & pids+=($!); sleep 2
ARMS=old:7441,mid:7442,far:7443 PAGES=home,contract,purchase,companies N=${N:-4} PAGES_FILE="$R/pages.json" OUT="$R/raw.json" SHOT="$R" node scripts/perf/tmp-files.mjs
kill "${pids[@]}" 2>/dev/null; true
