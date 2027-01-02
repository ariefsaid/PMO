#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
db="supabase_db_$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)"
p() { docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qAtX "$@"; }
scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
docker exec -i "$db" psql -U postgres -qX -v invoices=0 -v timesheet_lines=0 < <(cat scripts/perf/large-org-seed.sql scripts/perf/large-org-field-seed.sql) 2>&1 | grep -a ERROR || true
docker exec -i "$db" psql -U postgres -qX < <(cat scripts/perf/daily-sales-seed.sql scripts/perf/daily-profit-seed.sql) 2>&1 | grep -a ERROR || true
docker exec -i "$db" psql -U postgres -qX < scripts/perf/payment-requests-seed.sql 2>&1 | grep -a ERROR || true
p -c 'vacuum analyze' 2>/dev/null
echo "== functions inside the claim routes"
p <<SQL
set track_functions='all'; set jit=off;
select set_config('request.jwt.claims', json_build_object('sub', md5('lf-user-finance_officer-1')::uuid, 'role','authenticated')::text, false) \g /dev/null
set role authenticated;
select count(*) from get_expense_claim_approval_routes((select array_agg(id) from expense_claims where status='Submitted')) \g /dev/null
reset role;
select pg_stat_reset() \g /dev/null
set role authenticated;
select count(*) from get_expense_claim_approval_routes((select array_agg(id) from expense_claims where status='Submitted')) \g /dev/null
reset role;
select pg_stat_force_next_flush() \g /dev/null
select pg_sleep(1) \g /dev/null
select calls, round(total_time::numeric,1) total, round(self_time::numeric,1) self, funcname from pg_stat_user_functions order by self_time desc limit 22;
select 'distinct', count(distinct (project_id, budget_category, claimant_id)), count(distinct project_id), count(distinct claimant_id) from expense_claims where status='Submitted';
SQL
echo "== compare"
docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qAtX < scripts/perf/zz-cmp.sql 2>&1
