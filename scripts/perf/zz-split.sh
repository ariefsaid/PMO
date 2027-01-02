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
  echo "set role authenticated; select count(*), sum(length(x::text)) from (select public.$q()) x \\g /dev/null"; echo "reset role; select calls, round(total_exec_time::numeric, 1) ms, rows, left(regexp_replace(query, '\s+', ' ', 'g'), 260) from pg_stat_statements order by total_exec_time desc limit 22;"; } | p; done; done; }
round named; inner named
