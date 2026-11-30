-- LOCAL ONLY (large-org seed loaded). Speed build 6: what the Finance routes' heavy reads cost on the server, as the Finance seed account.
-- Run inside scripts/with-db-lock.sh:  psql "$LOCAL_DB_URL" -X -f scripts/perf/finance-routes-explain.sql
-- Reads only; everything is inside one transaction that rolls back.
\set ON_ERROR_STOP on
\timing off
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = 'finance@acme.test'), 'role', 'authenticated')::text, true);
set local role authenticated;

\echo '== 1 billing_plan_candidates (the full plan the links used to read)'
explain (analyze, buffers, timing on) select * from billing_plan_candidates();
\echo '== 2 billing_board (the full board the link used to read)'
explain (analyze, buffers, timing on) select * from billing_board();
\echo '== 3 billing_entry_links (migration 2876: what the links read now)'
explain (analyze, buffers, timing on) select * from billing_entry_links();
\echo '== 3b answers must agree'
select (select count(*) > 0 from billing_plan_candidates()) = (select has_plan_candidates from billing_entry_links()) as plan_agrees,
       (select count(*) > 0 from billing_board()) = (select has_board_claims from billing_entry_links()) as board_agrees;

\echo '== 4 the draft budgets read of the Finance hub (budget_versions, first page)'
explain (analyze, buffers, timing on)
select bv.id, bv.project_id, bv.version, bv.name, bv.created_by, bv.budget_mode, p.code, p.name, p.currency, p.start_date, p.end_date
  from budget_versions bv left join projects p on p.id = bv.project_id
 where bv.status = 'Draft' order by bv.id limit 1000;

\echo '== 5 management_pack_earned (feeds the project list of the next read)'
explain (analyze, buffers, timing on) select * from management_pack_earned();

\echo '== 6 get_projects_plan_actual_sources, whole call, on the projects management_pack_earned names'
explain (analyze, buffers, timing on)
select get_projects_plan_actual_sources(coalesce((select array_agg(distinct project_id) from management_pack_earned()), '{}'::uuid[]));

\echo '== 7 the same, one source at a time: which of the six sources costs what (ms, summed over the projects)'
do $$
declare
  ids uuid[]; v uuid; src text; t0 timestamptz; ms numeric; r record; acc jsonb := '{}'::jsonb; n int;
begin
  select coalesce(array_agg(distinct project_id), '{}') into ids from management_pack_earned();
  n := cardinality(ids);
  foreach v in array ids loop
    t0 := clock_timestamp(); perform 1 from work_orders w where w.project_id = v;                       ms := extract(epoch from clock_timestamp() - t0) * 1000; acc := jsonb_set(acc, '{orders}',    to_jsonb(coalesce((acc->>'orders')::numeric, 0) + ms));
    t0 := clock_timestamp(); perform 1 from work_order_billing b where b.project_id = v limit 501;      ms := extract(epoch from clock_timestamp() - t0) * 1000; acc := jsonb_set(acc, '{billing}',   to_jsonb(coalesce((acc->>'billing')::numeric, 0) + ms));
    t0 := clock_timestamp(); begin perform 1 from work_order_cost_amounts(v); exception when others then null; end; ms := extract(epoch from clock_timestamp() - t0) * 1000; acc := jsonb_set(acc, '{money}',     to_jsonb(coalesce((acc->>'money')::numeric, 0) + ms));
    t0 := clock_timestamp(); begin perform get_project_finances(v); exception when others then null; end;          ms := extract(epoch from clock_timestamp() - t0) * 1000; acc := jsonb_set(acc, '{finances}',  to_jsonb(coalesce((acc->>'finances')::numeric, 0) + ms));
    t0 := clock_timestamp(); perform 1 from work_order_plan_lines p where p.project_id = v;             ms := extract(epoch from clock_timestamp() - t0) * 1000; acc := jsonb_set(acc, '{plans}',     to_jsonb(coalesce((acc->>'plans')::numeric, 0) + ms));
    t0 := clock_timestamp(); perform 1 from project_shared_cost_splits s where s.project_id = v;        ms := extract(epoch from clock_timestamp() - t0) * 1000; acc := jsonb_set(acc, '{split}',     to_jsonb(coalesce((acc->>'split')::numeric, 0) + ms));
  end loop;
  raise notice 'projects % ; summed ms per source: %', n, acc;
end $$;
rollback;
