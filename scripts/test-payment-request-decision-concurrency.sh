#!/usr/bin/env bash
# Two people act on one payment request at the same time. pgTAP runs in one session, so this uses two psql sessions on the local database.
#   1. Two Finance people approve the same request. One bill exists and the second person gets PR_BAD_STATE.
#   2. Two people do the fast track check of the same request. One bill exists.
#   3. The purchase is cancelled while an approval is open. The approval wins: the approved request and its bill stay.
#   4. A payment of the whole purchase starts while the approval of a request on it is open. The payer is the approver, so the payment waits and is refused.
#   5. An approval starts while the cancellation of the purchase is open. The cancellation wins: no bill.
#   6. An approval takes the purchase row before the request row. Another session that takes them in this order is never in a deadlock with it.
# The second session must be seen waiting for a lock before the first one commits, so each case really overlaps.
#
# Usage: scripts/with-db-lock.sh scripts/test-payment-request-decision-concurrency.sh [database]
# It works in a copy of the local database and drops that copy. Exit 0: every case holds.
set -uo pipefail
cd "$(dirname "$0")/.."
container="${DB_CONTAINER:-supabase_db_$(sed -n 's/^project_id = "\(.*\)"/\1/p' supabase/config.toml)}"
source_db="${1:-postgres}"
db="pr_concurrency_$$"
work="$(mktemp -d)"
fail=0
admin() { docker exec -i "$container" psql -U supabase_admin -d template1 -X -q -v ON_ERROR_STOP=1 "$@"; }
sql() { docker exec -i "$container" psql -U postgres -d "$db" -X -q -tA -v ON_ERROR_STOP=1 "$@"; }
cleanup() { admin -c "drop database if exists $db with (force)" >/dev/null 2>&1; rm -rf "$work"; }
trap cleanup EXIT

# The copy is a dump, so the running services keep their connections.
admin -c "create database $db owner postgres" || exit 1
docker exec "$container" bash -c "pg_dump -U supabase_admin -d $source_db | psql -U supabase_admin -d $db -X -q" >/dev/null 2>"$work/restore.log"
[ "$(sql -c "select count(*) from payment_request_release where checks_ready")" = 1 ] || { echo "FAIL: $source_db has no migration 3247"; exit 1; }

# The people, purchases and requests come from the fixture of the pgTAP files, and are stored here.
{ echo 'begin;'; cat supabase/tests/3240_payment_request_fixture.inc
  cat <<'SQL'
create function public.race_statement(p_user uuid, q text) returns text language sql as
  $$ select format('select set_config(''request.jwt.claims'', %L, true); set local role authenticated; %s;', json_build_object('sub', p_user, 'role', 'authenticated')::text, q) $$;
create table public.race (k text primary key, request_id uuid, procurement_id uuid, a text, b text, after text not null default 'select 1;');
do $$
declare k text;
begin
  foreach k in array array['c1', 'c3', 'c4', 'c5', 'c6'] loop
    perform pg_temp.purchase('p-' || k), pg_temp.request(k, 'p-' || k), pg_temp.to_finance(k);
  end loop;
  perform pg_temp.purchase('p-c2'), pg_temp.request('c2', 'p-c2', '{"handling":"fast_track"}');
end $$;
insert into public.race (k, request_id, procurement_id, a, b)
select k, pg_temp.i(k), pg_temp.i('p-' || k), public.race_statement(pg_temp.i('f3'), pg_temp.decide(k, case k when 'c2' then 'fast_track' else 'finance' end)),
  case k when 'c1' then public.race_statement(pg_temp.i('f2'), pg_temp.decide(k, 'finance'))
         when 'c2' then public.race_statement(pg_temp.i('ex'), pg_temp.decide(k, 'fast_track'))
         when 'c3' then public.race_statement(pg_temp.i('ex'), format('select transition_procurement(%L, ''Cancelled'')', pg_temp.i('p-c3')))
         when 'c5' then public.race_statement(pg_temp.i('ex'), format('select transition_procurement(%L, ''Cancelled'')', pg_temp.i('p-c5')))
         when 'c6' then public.race_statement(pg_temp.i('f3'), pg_temp.decide(k, 'finance'))
         else public.race_statement(pg_temp.i('f3'), format('select (create_payment(%L, null, null, null, null, 100)).status', pg_temp.i('p-c4'))) end
  from unnest(array['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) k;
-- Case 5 is case 3 the other way round. Case 6 holds the purchase row and then takes the request row.
update public.race r set a = x.b, b = x.a from public.race x where r.k = 'c5' and x.k = 'c5';
update public.race set a = format('select 1 from procurements where id = %L for update;', procurement_id), after = format('select 1 from payment_requests where id = %L for update;', request_id) where k = 'c6';
commit;
SQL
} | sql >/dev/null || { echo 'FAIL: the data could not be made'; exit 1; }

# Runs the two statements of one case. Session A holds its locks until session B is seen waiting.
race() {
  local k="$1" i waited=no
  { echo "set application_name = 'race_a'; begin;"; sql -c "select a from race where k = '$k'"
    echo "do \$w\$ begin for i in 1..200 loop exit when exists (select 1 from pg_stat_activity where application_name = 'race_b' and datname = current_database() and wait_event_type = 'Lock'); perform pg_sleep(0.05); perform pg_stat_clear_snapshot(); end loop; end \$w\$;"
    echo "reset role; select 'overlap ' || exists (select 1 from pg_stat_activity where application_name = 'race_b' and datname = current_database() and wait_event_type = 'Lock');"; sql -c "select after from race where k = '$k'"; echo 'commit;'; } > "$work/$k.a.sql"
  { echo "set application_name = 'race_b'; begin;"; sql -c "select b from race where k = '$k'"; echo 'commit;'; } > "$work/$k.b.sql"
  sql < "$work/$k.a.sql" > "$work/$k.a" 2>&1 & local a=$!
  for i in $(seq 1 100); do
    [ "$(sql -c "select count(*) from pg_stat_activity where application_name = 'race_a' and datname = '$db' and query like 'do%'")" = 1 ] && break; sleep 0.05
  done
  sql < "$work/$k.b.sql" > "$work/$k.b" 2>&1 & local b=$!
  wait "$a" "$b"
  grep -q 'overlap true' "$work/$k.a" && waited=yes
  check "$k: the two sessions overlap" "$waited" yes
}
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got '$2', want '$3'"; fail=1; fi; }
refusal() { grep -o 'PR_[A-Z_]*' "$work/$1.$2" | head -1; }
state() { sql -c "select q.status || ' ' || p.status || ' ' || (select count(*) from procurement_invoices i where i.procurement_id = p.id) || ' ' || (select count(*) from payments y where y.procurement_id = p.id)
                    from race r join payment_requests q on q.id = r.request_id join procurements p on p.id = r.procurement_id where r.k = '$1'"; }

race c1; check 'c1: two Finance approvals make one bill' "$(state c1)" 'approved Vendor Invoiced 1 0'; check 'c1: the second person is refused' "$(refusal c1 b)" 'PR_BAD_STATE'
race c2; check 'c2: two fast track checks make one bill' "$(state c2)" 'approved Vendor Invoiced 1 0'; check 'c2: the second person is refused' "$(refusal c2 b)" 'PR_BAD_STATE'
race c3; check 'c3: a cancellation after the approval leaves the approved request and its bill' "$(state c3)" 'approved Cancelled 1 0'
race c4; check 'c4: the payment that waited sees the new bill' "$(state c4)" 'approved Vendor Invoiced 1 0'; check 'c4: the approver does not pay it' "$(refusal c4 b)" 'PR_PAYER_APPROVER'
race c5; check 'c5: an approval after the cancellation makes no bill' "$(state c5)" 'cancelled Cancelled 0 0'; check 'c5: the approval is refused' "$(refusal c5 b)" 'PR_BAD_STATE'
race c6; check 'c6: the approval takes the purchase row first' "$(state c6) $(cat "$work"/c6.? | grep -c deadlock)" 'approved Vendor Invoiced 1 0 0'
exit "$fail"
