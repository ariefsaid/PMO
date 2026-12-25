#!/usr/bin/env bash
# throw-away: old and new read rules on a large organisation, first one narrowed person at a time, then 100 people
set -uo pipefail
DB="$(docker ps --format '{{.Names}}' | grep -x "supabase_db_$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)")"
URL="$(supabase status -o env 2>/dev/null | sed -n 's/^API_URL="\(.*\)"/\1/p')"; export SUPABASE_ANON_KEY="$(supabase status -o env 2>/dev/null | sed -n 's/^ANON_KEY="\(.*\)"/\1/p')"; echo "db $DB url $URL"
P=(docker exec -i "$DB" psql -U postgres -XqAt -v ON_ERROR_STOP=1); S=(docker exec -i "$DB" psql -U supabase_admin -d postgres -XqAt -v ON_ERROR_STOP=1)
scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -2
"${P[@]}" < scripts/perf/large-org-seed.sql | tail -2; "${P[@]}" < scripts/perf/large-org-field-seed.sql | tail -2; "${S[@]}" -c "vacuum analyze" 
"${S[@]}" <<'Q'
insert into purchase_orders (org_id,procurement_id,po_number,currency) select org_id,id,'LGPO-'||row_number() over (),'IDR' from procurements where title like 'Large Org Purchase %' on conflict do nothing;
Q
one() { for x in "operational_manager Project Manager" "project_administrator Engineer" "- Engineer" "- Admin"; do r=${x%% *}; q=${x#* }
"${S[@]}" <<Q 2>&1 | sed "s/^/$1 | $r $q | /"
begin; create temp table us as select id u, json_build_object('sub',id,'role','authenticated','org_id',org_id,'aal','aal1')::text j from profiles where status='active' and org_id='00000000-0000-0000-0000-000000000001' and email like '%@%' order by id desc limit 1;
set local session_replication_role=replica; update profiles set role='$q', built_in_role=nullif('$r','-') where id=(select u from us); set local session_replication_role=origin;
create temp table k as select (select procurement_id from procurement_items i join procurements p on p.id=i.procurement_id where title like 'Large%' and p.project_id is not null limit 1) p,(select procurement_id from purchase_orders where po_number like 'LGPO%' limit 1) o,(select id from tasks limit 1) t,(select document_id from stock_document_lines limit 1) d;
create temp table r(what text, ms numeric, n bigint); grant all on r,k to authenticated;
select set_config('request.jwt.claims',j,true) from us \g /dev/null
set local role authenticated;
do \$\$ declare a text[]; t0 timestamptz; c bigint; m numeric; begin
 foreach a slice 1 in array array[
  ['items of one purchase','select * from procurement_items where procurement_id=(select p from k)'],['orders of one purchase','select * from purchase_orders where procurement_id=(select o from k)'],
  ['orders, first 50','select * from purchase_orders order by id limit 50'],['all orders','select * from purchase_orders'],['purchases, first 50','select * from procurements order by created_at desc limit 50'],
  ['proofs of one task','select * from task_proofs where task_id=(select t from k)'],['reminders of one task','select * from task_reminders where task_id=(select t from k)'],
  ['lines of one stock document','select * from stock_document_lines where document_id=(select d from k)'],['stock lines, first 50','select * from stock_document_lines order by id limit 50'],
  ['purchase with its orders and items','select p.*, (select jsonb_agg(o) from purchase_orders o where o.procurement_id=p.id), (select jsonb_agg(i) from procurement_items i where i.procurement_id=p.id), (select jsonb_agg(i) from procurement_receipts i where i.procurement_id=p.id) from procurements p where id=(select o from k)']] loop
  m:=null; for i in 1..3 loop t0:=clock_timestamp(); begin execute 'select count(x) from ('||a[2]||') x' into c; exception when others then c:=-1; end; m:=least(m,1000*extract(epoch from clock_timestamp()-t0)); end loop; insert into r values(a[1],m,c); end loop; end \$\$;
select what||' | '||round(ms,1)||' ms | '||n||' rows' from r; rollback;
Q
done; }
mix() { mkdir -p "$HOME/tmp/ab-$1"; "${S[@]}" -c 'select pg_stat_statements_reset()' >/dev/null; node scripts/perf/load-mix.mjs --users 100 --ramp 60 --duration 240 --url "$URL" --out "$HOME/tmp/ab-$1" 2>&1 | tail -3; echo "== $1"; cat "$HOME/tmp/ab-$1/summary.md"; "${S[@]}" -c "select 'database seconds '||round((sum(total_exec_time)+sum(total_plan_time))::numeric/1000)||' calls '||sum(calls) from pg_stat_statements"; }
{ echo 'begin;'; cat supabase/migrations/rollback/3097*.sql; echo 'commit;'; } | "${S[@]}"
mix old; "${S[@]}" --single-transaction < supabase/migrations/3097_parent_checks_in_functions.sql; mix new
