-- 3222_labour_in_project_cost.test.sql — approved labour is project cost, once, in every reader. Migration under test: 3222.
-- Each reader gives its figures with counting off and with counting on. The difference must be the labour of the reference: no labour
-- twice, no reader without it, and nothing else that moves. The reference prices the raw rows with its own formula (see the seed).
-- No figure changes for an organisation with a ledger or with counting off: 3222_kr3_no_change.test.sql.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3222: drop mut:labour_finance, labour_spent, labour_by_category, labour_positions or labour_home ... 'LPC-001 ...'
--   3222: add labour to spend_route_project_figures_core too ............................................ 'LPC-001 ...'
--   3222: drop `where k.as_of is not null` ............................................................. 'LPC-004 ...'
\set pfx 3222
begin;
create extension if not exists pgtap;
select plan(34);
\ir fixtures/322x_labour_seed.inc

-- reader, project, figure. as_role a1 reads all projects, a4 is the Project Manager.
create temp table figures (counted boolean, u text, reader text, project text, item text, value numeric);
create function pg_temp.take(p_counted boolean, u text, p_reader text, p_sql text, p_server boolean default false) returns void language plpgsql as $$
declare
  v_ids text := format('%L::uuid[]', array(select pg_temp.lid(c) from unnest(array['c1','c2','c3','c4','c5']) c where u = 'a1' or c <> 'c5'));
  v_sql text := 'select concat_ws(''|'', right(x.p::text, 2), x.item, x.value) from (' || replace(p_sql, '$ids', v_ids) || ') x(p, item, value)';
  v_rows text[];
begin
  if p_server then
    perform pg_temp.act_as(u);
    execute 'select array(' || v_sql || ')' into v_rows;
  else v_rows := array(select r from pg_temp.as_user(u, v_sql) r); end if;
  if v_rows[1] not like '%|%' then raise exception '% as %: %', p_reader, u, v_rows[1]; end if;
  insert into figures select p_counted, u, p_reader, split_part(r, '|', 1), split_part(r, '|', 2), nullif(split_part(r, '|', 3), '')::numeric from unnest(v_rows) r;
end $$;
create function pg_temp.take_all(p_counted boolean) returns void language plpgsql as $$
declare
  u text;
  c_finances constant text := $q$ (v->>'total') as total, (v->>'tagged_total') as tagged, (select c->>'amount' from jsonb_array_elements(v->'categories') c where c->>'category' = 'Labor') as labor $q$;
  c_sources constant text := $q$ (select 'finances.total'::text as item, v #>> '{finances,data,actuals,total}' as value
      union all select 'finances.Labor', c->>'amount' from jsonb_array_elements(v #> '{finances,data,actuals,categories}') c where c->>'category' = 'Labor') $q$;
begin
  foreach u in array array['a1', 'a4'] loop
    perform pg_temp.take(p_counted, u, r.reader, r.q, r.server) from (values
      ('project_finance_actuals', $q$ select p, coalesce(x.category::text, 'none'), x.actuals_to_date from unnest($ids) p, project_finance_actuals(p) x where x.category in ('Labor', 'Materials') $q$, false),
      ('project_pmo_spent_position', $q$ select p, 'amount', x.amount from unnest($ids) p, project_pmo_spent_position(p) x $q$, false),
      ('project_pmo_paid_by_category', $q$ select p, x.category::text, x.amount from unnest($ids) p, project_pmo_paid_by_category(p) x $q$, false),
      ('project_pmo_positions', $q$ select x.project_id, v.item, v.value from project_pmo_positions($ids) x, lateral (values ('spent', x.spent), ('committed', x.committed)) v(item, value) $q$, false),
      ('get_project_finances', $q$ select p, i.item, i.value from unnest($ids) p, lateral (select get_project_finances(p)->'actuals' as v) f, lateral (select $q$ || c_finances || $q$) n, lateral (values ('total', n.total), ('tagged', n.tagged), ('Labor', n.labor)) i(item, value) $q$, false),
      ('get_budget_comparison', $q$ select p, v.item, v.value from unnest($ids) p, get_budget_comparison(p) x, lateral (values ('recorded', x.recorded), ('remaining', -x.remaining)) v(item, value) where x.category = 'Labor' $q$, false),
      ('project_budget_positions', $q$ select x.project_id, v.item, v.value from project_budget_positions($ids) x, lateral (values ('spent', x.spent::numeric), ('consumption', x.consumption::numeric), ('variance', x.consumption_variance::numeric), ('open', x.open_commitment::numeric)) v(item, value) $q$, false),
      ('project_budget_positions_with_actuals', $q$ select x.project_id, 'spent', x.spent from project_budget_positions_with_actuals($ids, true) x $q$, false),
      ('get_projects_money_collection', $q$ select x.project_id, 'total', x.actuals->>'total' from get_projects_money_collection($ids) x $q$, false),
      ('get_project_overview_read', $q$ select p, v.item, v.value from unnest($ids) p, get_project_overview_read(p, true, true, true) x,
          lateral (values ('finances', x.finances #>> '{actuals,total}'), ('position', (select b->>'spent' from jsonb_array_elements(to_jsonb(x.budget_positions)) b limit 1))) v(item, value) $q$, false),
      ('get_executive_dashboard', $q$ select r->>'id', 'spent', r->>'spent' from jsonb_array_elements(get_executive_dashboard()::jsonb->'top_projects') r $q$, false),
      ('get_pm_dashboard_projects', $q$ select r->>'id', 'spent', r->>'spent' from jsonb_array_elements(get_pm_dashboard_projects()::jsonb) r $q$, false),
      ('spend_route_project_figures_core', $q$ select x.project_id, 'spent', x.figures->>'proj_spent' from spend_route_project_figures_core($ids) x $q$, true),
      ('spend_approval_project_figures', $q$ select x.project_id, v.item, v.value from spend_approval_project_figures($ids) x,
          lateral (values ('spent', x.figures->>'proj_spent'), ('open', x.figures->>'proj_open'), ('recorded', x.figures #>> '{recorded,Labor,amount}')) v(item, value) $q$, false),
      ('spend_approval_line_figures', $q$ select x.project_id, 'other_used', x.figures->>'other_used' from spend_approval_line_figures($ids) x where x.category = 'Labor' $q$, false),
      ('project_plan_actual_sources', $q$ select x.project_id, i.item, i.value from project_plan_actual_sources($ids) x, lateral (select x.sources as v) f, lateral $q$ || c_sources || $q$ i $q$, false),
      ('management_pack_earned_billed', $q$ select s.key, i.item, i.value from jsonb_each(management_pack_earned_billed()->'sources') s, lateral (select s.value as v) f, lateral $q$ || c_sources || $q$ i $q$, false),
      ('get_finance_budget_review', $q$ select r->>'id', v.item, v.value from jsonb_array_elements(get_finance_budget_review()::jsonb) r, lateral (values ('spent', r->>'spent'), ('variance', r->>'variance')) v(item, value) $q$, false),
      ('get_budget_projection', $q$ select p, x.category::text, x.actuals_to_date from unnest($ids) p, get_budget_projection(p, '2026-2027') x $q$, false)
    ) r(reader, q, server);
  end loop;
end $$;
-- 'same' rows hold a figure of something else: it may not move
create function pg_temp.wrong(p_reader text) returns setof text language sql stable as $$
  select concat_ws(' ', coalesce(n.u, o.u), coalesce(n.project, o.project), coalesce(n.item, o.item), 'from', coalesce(o.value::text, '-'), 'to', coalesce(n.value::text, '-'))
    from (select * from figures where counted and reader = p_reader) n
    full join (select * from figures where not counted and reader = p_reader) o using (u, project, item)
   cross join lateral (select item in ('Materials', 'committed', 'open', 'other_used') or p_reader = 'get_budget_projection' as same) s
   where case when s.same then n.value is distinct from o.value
              when project = 'c3' then n.value is not null                                      -- the other currency: unknown
              when p_reader = 'get_executive_dashboard' and u = 'a4' and project = 'c5' then n.value is not null or o.value is not null   -- hidden from the other Project Manager
              when project in ('c4', 'c5') and item in ('variance', 'remaining') then n.value is not null       -- no budget
              else n.value is distinct from coalesce(o.value, 0) + pg_temp.ref(project) end $$;
select pg_temp.take_all(false);
select pg_temp.count_from('2026-10-01');
select pg_temp.take_all(true);
select is_empty(format('select pg_temp.wrong(%L)', r), 'LPC-001 ' || r || case when r = 'get_budget_projection' then ' does not change' else ' moves by the labour, once' end)
  from (select distinct reader as r from figures order by 1) x;
select is((select count(distinct reader) from figures where counted and project = 'c1' and value is not null and reader <> 'get_budget_projection'), 18::bigint, 'LPC-001 and each of the 18 readers gives a figure of c1');

-- Two fiscal years add up to all dates. The year starts in April.
select pg_temp.act_as('a1');
select is((select recorded from get_budget_comparison(pg_temp.lid('c1'), '2026-2027') where category = 'Labor'), 250000.75 + 45678.90 + pg_temp.ref('c1', '2026-10-01', '2027-03-31'), 'LPC-002 the comparison of 2026-2027 holds the labour up to 31 March');
select is((select sum(amount) from project_pmo_paid_by_category(pg_temp.lid('c1'), '2027-04-01', '2028-03-31') where category = 'Labor'), pg_temp.ref('c1', '2027-04-01'), 'LPC-002 the next year holds the labour from 1 April');
select is((select sum(x.amount) from (values (date '2026-04-01', date '2027-03-31'), ('2027-04-01', '2028-03-31')) y(a, b), project_pmo_paid_by_category(pg_temp.lid('c1'), y.a, y.b) x where x.category = 'Labor'),
  (select amount from project_pmo_paid_by_category(pg_temp.lid('c1')) where category = 'Labor'), 'LPC-002 two fiscal years add up to all dates');

-- The key labour of get_project_finances.
select is(get_project_finances(pg_temp.lid('c1')) #> '{actuals,labour}', jsonb_build_object('from', '2026-10-01', 'amount', round(pg_temp.ref('c1'), 2)::text, 'hours', '113.75', 'unpriced_hours', '40.50', 'unknown', false),
  'LPC-003 the labour inside the total, stated on its own');
select is(get_project_finances(pg_temp.lid('c3')) #> '{actuals,labour}', '{"from": "2026-10-01", "amount": null, "hours": "2.00", "unpriced_hours": "0", "unknown": true}', 'LPC-003 another currency: no amount and unknown');
select is(get_project_finances(pg_temp.lid('c5')) #> '{actuals,labour}', '{"from": "2026-10-01", "amount": "0.00", "hours": "0", "unpriced_hours": "0", "unknown": false}', 'LPC-003 no hours: a known zero');
select is((select string_agg(r, '') from pg_temp.as_user('a4', format('select (public.get_project_finances(%L) #> ''{actuals,labour}'')::text', pg_temp.lid('c1'))) r),
  (get_project_finances(pg_temp.lid('c1')) #> '{actuals,labour}')::text, 'LPC-003 the Project Manager reads the same');

-- A project without hours gets no row of its own, and no time of reading.
select is((select count(*) from project_pmo_paid_by_category(pg_temp.lid('c5'))), 0::bigint, 'LPC-004 no labour: no category row');
select is((select count(*) from project_finance_actuals(pg_temp.lid('c5')) where has_rows or actuals_as_of is not null), 0::bigint, 'LPC-004 and no category says that it has rows');

-- Readers that answer with a judgement. c2: 178208.31 of labour and an order of 777777.77 pass the budget of 900000.60.
select pg_temp.count_from(null);
select is(project_list_health() #>> array[pg_temp.lid('c2')::text, 'at_risk'] || ' ' || (select has_actual from project_list_money_availability(array[pg_temp.lid('c3')])), 'false true', 'LPC-005 counting off: c2 is inside its budget and the cost of c3 is known');
select is(get_project_finances(pg_temp.lid('c1')) #> '{actuals}' ? 'labour', false, 'LPC-003 counting off: the key is absent, not null');
select pg_temp.count_from('2026-10-01');
select is(project_list_health() #>> array[pg_temp.lid('c2')::text, 'at_risk'] || ' ' || (select has_actual from project_list_money_availability(array[pg_temp.lid('c3')])), 'true false', 'LPC-005 counting on: c2 is at risk and the cost of c3 is not known');
select pg_temp.act_as('a2');
select is((select r->>'spent' from jsonb_path_query(my_home_needs(), '$.**.budgetReview[*]') r where r->>'id' = pg_temp.lid('c2')::text), (777777.77 + pg_temp.ref('c2'))::text, 'LPC-005 Home of Finance shows the same spent as the budget review');
select pg_temp.act_as('a1');
select is((select concat_ws(' ', r->>'spent', r->>'actual_complete', r->>'actual_coverage_count') from jsonb_array_elements(get_finance_budget_review()::jsonb) r where r->>'id' = pg_temp.lid('c3')::text), 'false 0', 'LPC-005 another currency: the review says that the figure is not complete');
select * from finish();
rollback;
