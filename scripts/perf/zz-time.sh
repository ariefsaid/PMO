#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
db="supabase_db_$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)"
p() { docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qAtX "$@"; }
call() { # label role query
  p <<SQL | awk -v l="$1 | $2 | $3" '/^Time/{t=t" "$2} /ERROR/{t=t" "$0} END{print l" | ms"t}'
set jit=off; set statement_timeout='60s';
select set_config('request.jwt.claims', json_build_object('sub', md5('lf-user-$2-1')::uuid, 'role','authenticated')::text, false) \g /dev/null
set role authenticated;
\timing on
select count(*) from (select $3) x \g /dev/null
select count(*) from (select $3) x \g /dev/null
select count(*) from (select $3) x \g /dev/null
SQL
}
round() { for r in executive finance_officer administrator project_manager site_supervisor; do for q in 'public.my_home_needs()' 'public.my_waiting_for_you_count()' 'public.approvals_inbox()' 'public.my_waiting_decisions()'; do call "$1" "$r" "$q" 2>&1; done; done; }
inner() { # every statement inside one call, by its own time
  for r in executive finance_officer; do for q in 'public.my_home_needs()' 'public.my_waiting_for_you_count()'; do echo "#### $1 $r $q"; p <<SQL
select pg_stat_statements_reset() \g /dev/null
set pg_stat_statements.track='all'; set jit=off; set statement_timeout='60s';
select set_config('request.jwt.claims', json_build_object('sub', md5('lf-user-$r-1')::uuid, 'role','authenticated')::text, false) \g /dev/null
set role authenticated;
select count(*) from (select $q) x \g /dev/null
reset role;
select calls, round(total_exec_time) ms, rows, left(regexp_replace(query, '\s+', ' ', 'g'), 170) from pg_stat_statements order by total_exec_time desc limit 16;
SQL
done; done; }
scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
docker exec -i "$db" psql -U postgres -qX -v invoices=0 -v timesheet_lines=0 < <(cat scripts/perf/large-org-seed.sql scripts/perf/large-org-field-seed.sql) >/dev/null 2>&1
docker exec -i "$db" psql -U postgres -qX < <(cat scripts/perf/daily-sales-seed.sql scripts/perf/daily-profit-seed.sql) >/dev/null 2>&1
p -c 'vacuum analyze' 2>/dev/null
echo "== 1 new functions, no payment requests"; round new-without
docker exec -i "$db" psql -U postgres -qX < scripts/perf/payment-requests-seed.sql > /dev/null 2>&1
p -c 'vacuum analyze' 2>/dev/null
p -c "select 'counts', (select count(*) from procurements where status='Requested') requested, (select count(*) from procurements where status='Ordered') ordered, (select count(*) from expense_claims where status='Submitted') claims, (select count(*) from payment_requests where status='waiting') waiting"
echo "== 2 new functions, with payment requests"; round new-with
inner new-with
docker exec -i "$db" psql -U postgres -qX < scripts/perf/zz-rollbacks.sql 2>&1 | grep -E 'ERROR' | head || true
echo "== 3 functions before the memory corrections, with payment requests"; round old-with
inner old-with
