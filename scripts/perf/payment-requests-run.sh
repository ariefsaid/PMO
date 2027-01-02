#!/usr/bin/env bash
# The timed run of payment requests. ERASES the local database: it resets it, loads a large organisation with 20,000 payment requests, and then measures.
#
#   scripts/perf/payment-requests-run.sh load [users] [seconds]   # people at the same time (100), measured seconds (120): the time of each new screen
#   scripts/perf/payment-requests-run.sh plans                    # the time of each read for each role, and each full read of a large table
#   scripts/perf/payment-requests-run.sh seed                     # the data only
#
# Test box: TEST_BOX_ALONE=1 scripts/test-box.sh box/<name> run scripts/with-db-lock.sh scripts/perf/payment-requests-run.sh load
# Reports: $PERF_OUTPUT (default /tmp/payment-requests). This measures without the limits of a small server (limited-server.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${1:-}" in load|plans|seed) ;; *) sed -n '2,10p' "$0" >&2; exit 2 ;; esac
: "${PMO_DB_LOCK_HELD:?Run under scripts/with-db-lock.sh}"
stack="$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)"
db="supabase_db_$stack" out="${PERF_OUTPUT:-/tmp/payment-requests}"
mkdir -p "$out"
say() { echo "payment-requests-run: $* (${SECONDS} s since the start)"; }

scripts/lib/net-lock.sh x supabase db reset --yes 2>&1 | tail -1
# The same data as the other timed runs: without the large invoice and timesheet sets (#2480).
docker exec -i "$db" psql -U postgres -qX -v ON_ERROR_STOP=1 -v invoices=0 -v timesheet_lines=0 < <(cat scripts/perf/large-org-seed.sql scripts/perf/large-org-field-seed.sql) 2>&1 | { grep -v 'permission denied to analyze' || true; }
docker exec -i "$db" psql -U postgres -qX < scripts/perf/daily-sales-seed.sql
say "the large organisation is loaded"
docker exec -i "$db" psql -U postgres -qX < scripts/perf/payment-requests-seed.sql > /dev/null
say "the payment requests are loaded"

case "$1" in
  load)
    # supabase status prints the keys of the local demo stack.
    status="$(supabase status -o env 2>/dev/null)"
    SUPABASE_ANON_KEY="$(sed -n 's/^ANON_KEY="\(.*\)"/\1/p' <<<"$status")"; export SUPABASE_ANON_KEY
    node scripts/perf/load-mix.mjs --users "${2:-100}" --ramp 30 --duration "${3:-120}" --url "$(sed -n 's/^API_URL="\(.*\)"/\1/p' <<<"$status")" --db "$stack" --out "$out" \
      --screens site-payment-requests,site-payment-request,pm-payment-requests,pm-payment-request,pm-purchase,fin-payment-requests,fin-payment-request,fin-payment-lists,fin-payment-list,fin-payables,fin-purchase,exec-payment-requests,exec-payment-request,exec-payment-lists,exec-payment-list,exec-payables > /dev/null
    sed '/^## Writes/,$d' "$out/summary.md"
    say "the full report is $out/summary.md" ;;
  plans)
    docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qX < scripts/perf/payment-requests-explain.sql > "$out/plans.txt" 2>&1 || { tail -5 "$out/plans.txt" >&2; exit 1; }
    sed '/PART 2/,$d' "$out/plans.txt"
    echo '########## Full reads of a table with 1,000 rows or more: role | read | table | rows read in one pass | passes'
    awk '/NOTICE:  ## /{ sub(/.*## /, ""); head = $0 }
         function done_() { if (table != "" && rows + gone >= 1000) print head " | " table " | " rows + gone " | " loops; table = "" }
         /Seq Scan on /{ done_(); split($0, a, "Seq Scan on "); split(a[2], b, " "); table = b[1]; match($0, /actual rows=[0-9.]+ loops=[0-9]+/); split(substr($0, RSTART, RLENGTH), c, /[= ]/); rows = c[3]; loops = c[5]; gone = 0; next }
         /Rows Removed by Filter: /{ if (table != "" && !gone) gone = $NF; next }
         /->|NOTICE|Query Text/{ done_() } END { done_() }' "$out/plans.txt" | sort | uniq -c | sort -k2
    say "the plans are $out/plans.txt" ;;
esac
