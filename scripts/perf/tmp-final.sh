#!/usr/bin/env bash
# throw-away: dev before the batch against the batch, first visit on a slow phone
set -uo pipefail
R="$HOME/tmp/filesab"; [ -f "$R/old/index.html" ] || { echo "no old build"; exit 1; }
API=$(supabase status -o env 2>/dev/null | sed -n 's/^API_URL="\(.*\)"/\1/p'); PORT=${API##*:}
DB="$(docker ps --format '{{.Names}}' | grep -x "supabase_db_$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)")"
scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
q() { docker exec "$DB" psql -U postgres -XAtc "$1"; }
P=$(q "select p.id from projects p join work_orders w on w.project_id=p.id group by 1 order by count(*) desc,1 limit 1"); [ -n "$P" ] || P=$(q "select id from projects limit 1")
C=$(q "select procurement_id from purchase_orders group by 1 order by count(*) desc,1 limit 1")
I=$(q "select id from sales_invoices order by 1 limit 1"); T=$(q "select id from tasks order by 1 limit 1")
echo "{\"home\":\"/\",\"contract\":\"/projects/$P/contract\",\"purchase\":\"/procurement/$C\",\"companies\":\"/companies\",\"stock\":\"/stock\",\"invoice\":\"/sales-invoices/$I\",\"materials\":\"/stock/materials\",\"people\":\"/people\",\"safety\":\"/safety\",\"task\":\"/tasks/$T\"}" | tee "$R/pages.json"
b() { n=$1; shift; (cd pmo-portal && env VITE_ANALYTICS_ENABLED=false VITE_POSTHOG_KEY= VITE_SUPABASE_URL=http://127.0.0.1:5439 "$@" npx vite build --outDir "$R/$n" --emptyOutDir >"$R/$n.log" 2>&1) || { tail -20 "$R/$n.log"; exit 1; }; echo "$n $(ls "$R/$n/assets" | grep -c '\.js$') files"; }
b final
k=8441; pids=(); ports=("5439:$PORT"); for n in old final; do node scripts/perf/serve-dist.mjs "$R/$n" $k >"$R/$n.serve" 2>&1 & pids+=($!); ports+=("$((k-1000)):$k"); k=$((k+1)); done
node scripts/perf/tmp-link.mjs "${ports[@]}" & pids+=($!); sleep 2
ARMS=old:7441,final:7442 PAGES=home,contract,purchase,companies,stock,invoice,materials,people,safety,task N=6 PAGES_FILE="$R/pages.json" OUT="$R/final.json" node scripts/perf/tmp-files.mjs
kill "${pids[@]}" 2>/dev/null; true
