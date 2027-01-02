#!/usr/bin/env bash
# Each read alone, for four roles, with the settings and memory of the free and the pro server, with nobody named and with named approvers.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="supabase_db_$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)"
roles='finance_officer executive administrator project_manager'; reads='my_home_needs my_waiting_for_you_count approvals_inbox'
p() { docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qAtX "$@"; }
who() { echo "set statement_timeout='60s'; select set_config('request.jwt.claims', json_build_object('sub', md5('lf-user-$1-1')::uuid, 'role','authenticated')::text, false) \\g /dev/null"; }
one() { # label role read: four times in one connection, then the middle value of the last three
  { who "$2"; echo "set role authenticated;"; echo '\timing on'; for _ in 1 2 3 4; do echo "select count(*), sum(length(x::text)) from (select public.$3()) x \\g /dev/null"; done; } | p 2>&1 \
    | awk -v l="$1|$2|$3" '/^Time/{t[++n]=$2} /ERROR/{e=e" "$0} END{a=t[2];b=t[3];c=t[4];if(a>b){x=a;a=b;b=x}if(b>c){b=c}if(a>b){b=a} printf "ROW|%s|%.0f|first %.0f%s\n", l, b, t[1], e}'
}
round() { for q in $reads; do for r in $roles; do one "$1" "$r" "$q"; done; done; }
inner() { for q in $reads; do for r in $roles; do echo "#### $1 $r $q"; { echo "select pg_stat_statements_reset() \\g /dev/null"; echo "set pg_stat_statements.track='all';"; who "$r"
  echo "set role authenticated; select count(*) from (select public.$q()) x \\g /dev/null"; echo "reset role; select calls, round(total_exec_time::numeric, 1) ms, rows, left(regexp_replace(query, '\s+', ' ', 'g'), 260) from pg_stat_statements order by total_exec_time desc limit 14;"; } | p; done; done; }
trap 'scripts/perf/limited-server.sh off' EXIT
scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
docker exec -i "$db" psql -U postgres -qX -v invoices=0 -v timesheet_lines=0 < <(cat scripts/perf/large-org-seed.sql scripts/perf/large-org-field-seed.sql) >/dev/null 2>&1
docker exec -i "$db" psql -U postgres -qX < <(cat scripts/perf/daily-sales-seed.sql scripts/perf/daily-profit-seed.sql) >/dev/null 2>&1
docker exec -i "$db" psql -U postgres -qX < scripts/perf/payment-requests-seed.sql >/dev/null
p -c 'vacuum analyze' 2>/dev/null
p -c "select 'counts', (select count(*) from procurements where status='Requested') requested, (select count(*) from procurements where status='Ordered') ordered, (select count(*) from expense_claims where status='Submitted') claims, (select count(*) from payment_requests where status='waiting') waiting, (select count(*) from spend_approvers) named"
scripts/perf/limited-server.sh free; round free-nobody
p < scripts/perf/zz-named.sql
round free-named; inner free-named
scripts/perf/limited-server.sh pro; round pro-named
p -c 'set session_replication_role = replica' -c 'delete from public.spend_approvers'; round pro-nobody
