-- 3385_project_finances_labour_and_paid_once.test.sql — the finances of a project read its labour once, and the paid purchases are worked out in one pass. Migration under test: 3385.
-- The references are procurement_paid_pre_tax, which has the rule for one purchase, and project_finance_actuals, which makes its own read of the labour. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   read the labour again: call project_finance_actuals(p_project_id) at mut:labour_once ........... 'ONCE-1 ...', 'ONCE-2 ...'
--   drop `not p_labour_given and` at mut:labour_finance ........................................... 'ONCE-1 ...', 'SAME-1 ...'
--   drop mut:labour_given ......................................................................... 'SAME-1 ...'
--   ask procurement_paid_pre_tax(p) for each purchase at mut:paid_cost ............................ 'ONCE-3 ...'
--   drop "materialized" at mut:invoices_once ...................................................... 'ONCE-4 ...'
--   join at mut:no_invoice without `left` ......................................................... 'PAID-1 ...', 'PAID-2 ...'
--   order the bills by id at `order by b.place` ................................................... 'PAID-6 ...'
--   drop the purchases from the ledger from project_finance_actuals_with_labour or the cost lines .. 'PAID-3 ...', 'PAID-4 ...'
\set pfx 3385
begin;
create extension if not exists pgtap;
select plan(30);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
\ir fixtures/3385_paid_purchases.inc
select pg_temp.count_from('2026-10-01');

-- ── each step once ──────────────────────────────────────────────────────────────────────────────────
set local track_functions = 'all';
-- how often a statement calls a function, as a signed-in person
create function pg_temp.calls_in(u text, p_function text, p_sql text) returns bigint language plpgsql as $$
declare b bigint; n bigint; begin
  select coalesce(sum(calls), 0) into b from pg_stat_xact_user_functions where funcname = p_function;
  perform pg_temp.act_as(u); perform set_config('role', 'authenticated', true); execute p_sql; perform set_config('role', 'none', true);
  select coalesce(sum(calls), 0) - b into n from pg_stat_xact_user_functions where funcname = p_function; return n;
end $$;
-- the labour of each project is read once for the finances of that project. c1 to c4 are in the report.
select is(pg_temp.calls_in(u, 'project_labour_cost', 'select management_pack_earned_billed()'), 4::bigint, 'ONCE-1 the report reads the labour once for each of its four projects, as ' || u) from unnest(array['a1', 'a2', 'a3', 'a4']) u;
insert into labour_cost_days_stale (org_id, first_date, last_date) values (pg_temp.lid('a'), '-infinity', 'infinity');
select is(pg_temp.calls_in('a1', 'project_labour_cost', 'select management_pack_earned_billed()'), 4::bigint, 'ONCE-1 and as often when the labour waits for the job');
select is(pg_temp.calls_in('a1', 'project_labour_cost', format('select get_project_finances(%L)', pg_temp.lid('c1'))), 1::bigint, 'ONCE-2 the finances of one project read it once');
select is(pg_temp.calls_in('a1', 'project_labour_cost', format('select count(*) from project_finance_actuals(%L)', pg_temp.lid('c1'))), 1::bigint, 'ONCE-2 and the spending by category on its own still reads it');
select is(pg_temp.calls_in('a1', 'procurement_paid_pre_tax', format('select count(*) from work_order_cost_amounts(%L)', pg_temp.lid('c1'))), 2::bigint, 'ONCE-3 the cost lines ask the rule for one purchase only for the one that a claim names, as the spending does, and not for the other twelve');
select is(pg_temp.calls_in('a1', 'project_purchases_paid', format('select count(*) from work_order_cost_amounts(%L)', pg_temp.lid('c1'))), 2::bigint, 'ONCE-3 but once for the spending and once for the lines');
select ok(pg_get_functiondef('public.project_purchases_paid(uuid)'::regprocedure) ~ 'invoiced as materialized \(', 'ONCE-4 the sums of the invoices are stored once');

-- ── the paid amount ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('a1');
create temp table got as select pg_temp.tail(x.procurement_id) as k, x.paid, x.actuals_as_of from unnest(array['c1', 'c2']) p, project_purchases_paid(pg_temp.lid(p)) x;
select results_eq($$select k, paid from got where k like 'e0%' order by 1$$, $$select 'e0' || k, expected from paid_case where ok order by 1$$, 'PAID-1 each purchase has its amount before tax, or none when it is unknown');
select is_empty($$select pg_temp.tail(pr.id), x.paid, procurement_paid_pre_tax(pr) from procurements pr join unnest(array['c1', 'c2', 'c3', 'c4', 'c5']) p on pr.project_id = pg_temp.lid(p)
    left join lateral (select * from project_purchases_paid(pr.project_id) q where q.procurement_id = pr.id) x on true
   where x.paid is distinct from case when exists (select 1 from payments y where y.procurement_id = pr.id and y.status = 'Paid' and y.erp_cancelled_at is null) then procurement_paid_pre_tax(pr) end$$,
  'PAID-2 and it is the amount of the rule for one purchase');
select is((select count(*) from project_purchases_paid(pg_temp.lid('c5'))), 0::bigint, 'PAID-2 a project without purchases has no row');
select is((select actuals_as_of from got where k = 'e03'), timestamptz '2026-10-20 00:00+00', 'PAID-2 a cancelled or a planned payment does not move the date');
select is((select a.tagged_to_date from project_finance_actuals(pg_temp.lid('c1')) a where a.category = 'Materials'),
  (select sum(expected) from paid_case where p = 'c1' and ok and origin is distinct from 'erp_link') + 1000000.25, 'PAID-3 the spending holds every known purchase of c1, without the one from the ledger');
select is((select a.actuals_to_date from project_finance_actuals(pg_temp.lid('c2')) a where a.category = 'Equipment'), null, 'PAID-3 and an unknown amount makes the category unknown');
select is((select sum(x.amount::numeric) from work_order_cost_amounts(pg_temp.lid('c1')) x where x.source in ('vendor_bill', 'purchase_balance')),
  (select sum(expected) from paid_case where p = 'c1' and ok and origin is distinct from 'erp_link') + 1000000.25 + 250000.75, 'PAID-4 the cost lines of c1 add up to the same purchases');
select is((select string_agg(pg_temp.tail(x.record_id) || ' ' || coalesce(x.amount, 'unknown') || ' ' || x.reason, ', ' order by x.source, x.record_id)
    from work_order_cost_amounts(pg_temp.lid('c2')) x where x.source in ('vendor_bill', 'purchase_balance')),
  'e08 unknown unassigned, e09 unknown unassigned, e0a 120000.00 unassigned, e18 unknown unresolved-direct, e19 unknown unresolved-direct, e1a unknown unresolved-direct', 'PAID-5 and those of c2 state what is unknown');

-- the cost lines have no order of their own, so a reader gets the bills in the order of the table. The fixture stores the last id first.
select is((select array_agg(x.record_id order by x.n) from work_order_cost_amounts(pg_temp.lid('c1')) with ordinality x(source, record_id, a, b, c, d, e, f, amount, h, i, j, k, l, m, n) where x.source = 'vendor_bill' and x.amount is not null),
  (select array_agg(i.id order by i.ctid) from procurement_invoices i where i.id in (select y.record_id from work_order_cost_amounts(pg_temp.lid('c1')) y where y.source = 'vendor_bill' and y.amount is not null)), 'PAID-6 the paid bills come in the order of their table');

-- ── the same answer with the labour of the caller ───────────────────────────────────────────────────
-- as one text: the spending that the finances state, and the spending on its own
create function pg_temp.spending(u text, p text) returns table (stated text, own text) language plpgsql as $$
declare f jsonb; begin
  perform pg_temp.act_as(u); perform set_config('role', 'authenticated', true);
  begin f := public.get_project_finances(pg_temp.lid(p)) -> 'actuals'; stated := (select string_agg(concat_ws(' ', c->>'category', c->>'mapped', coalesce(c->>'amount', '?'), coalesce(c->>'tagged_amount', '?')), ', ' order by c->>'category') from jsonb_array_elements(f->'categories') c) || ' ' || coalesce((f->>'as_of')::timestamptz::text, 'no date');
  exception when others then stated := sqlstate; end;
  begin select string_agg(concat_ws(' ', a.category, a.mapped::text, coalesce(a.actuals_to_date::text, '?'), coalesce(a.tagged_to_date::text, '?')), ', ' order by a.category::text) || ' ' || coalesce(max(a.actuals_as_of)::text, 'no date') into own from public.project_finance_actuals(pg_temp.lid(p)) a;
  exception when others then own := sqlstate; end;
  perform set_config('role', 'none', true); return next;
end $$;
create temp table same (state text, u text, p text, stated text, own text);
insert into same select 'waits for the job', u, p, s.* from unnest(array['a1','a2','a3','a4','a5','a6','b1']) u, unnest(array['c1','c2','c3','c4','c5']) p, pg_temp.spending(u, p) s;
select pg_temp.act_as(null);
select labour_cost_days_refresh();   -- the job writes the days, and no hour waits
insert into same select 'counted', u, p, s.* from unnest(array['a1','a2','a3','a4','a5','a6','b1']) u, unnest(array['c1','c2','c3','c4','c5']) p, pg_temp.spending(u, p) s;
select pg_temp.count_from(null);
select is((select count(*) from labour_cost_days_stale where org_id = pg_temp.lid('a')), 0::bigint, 'SAME-1 the job has written the labour of every day');
insert into same select 'not counted', u, p, s.* from unnest(array['a1','a2','a3','a4','a5','a6','b1']) u, unnest(array['c1','c2','c3','c4','c5']) p, pg_temp.spending(u, p) s;
select pg_temp.count_from('2026-10-01');
insert into labour_cost_days_stale (org_id, first_date, last_date) values (pg_temp.lid('a'), '-infinity', 'infinity');
select is_empty($$select state, u, p, stated, own from same where stated is distinct from own$$, 'SAME-1 the finances state the spending that is read on its own, for every person, project and state of the labour');
select is((select count(distinct stated) from same where stated ~ 'Labor'), 8::bigint, 'SAME-2 there are answers to compare: four projects with labour, three without, and no cost at all');
select pg_temp.act_as('a1');
select is((select a.actuals_to_date from project_finance_actuals(pg_temp.lid('c1')) a where a.category = 'Labor'), 250000.75 + 45678.90 + pg_temp.ref('c1'), 'SAME-3 Labor: a purchase, a claim and the approved hours');
select is((select (get_project_finances(pg_temp.lid('c1')) #>> '{actuals,labour,unpriced_hours}')::numeric > 0), true, 'SAME-3 with hours that have no amount');

-- ── the rights ──────────────────────────────────────────────────────────────────────────────────────
select results_eq($$select p.proname::text collate "default", p.prosecdef, has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute') from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('project_finance_actuals', 'project_finance_actuals_with_labour', 'project_purchases_paid', 'get_project_finances') order by 1$$,
  $$values ('get_project_finances', false, false, true), ('project_finance_actuals', false, false, true), ('project_finance_actuals_with_labour', false, false, true), ('project_purchases_paid', false, false, true)$$,
  'RIGHT-1 the reads run with the rights of the reader, and a visitor calls none of them');
select results_eq(format($q$ select u || ' ' || left(r, 5) from unnest(array['a6', 'a7', 'a8', 'a9', 'b1']) u, pg_temp.as_user(u, $s$ select source_sum::text from project_finance_actuals_with_labour(%L, true, 'Labor', 5, now()) $s$) r order by 1 $q$, pg_temp.lid('c1')),
  array['a6 42501', 'a7 42501', 'a8 42501', 'a9 42501', 'b1 P0002'], 'RIGHT-2 a figure of their own opens nothing for a person who is refused');
select pg_temp.act_as('a4');
select results_eq(format($q$ select g.category::text, g.actuals_to_date - o.actuals_to_date from project_finance_actuals_with_labour(%1$L, true, 'Labor', %2$s + 7, '2026-10-02') g join project_finance_actuals(%1$L) o on o.category = g.category where g.actuals_to_date <> o.actuals_to_date $q$, pg_temp.lid('c1'), pg_temp.ref('c1')),
  $$values ('Labor', 7.00::numeric)$$, 'RIGHT-3 and for another person it moves one category of their own answer, by what they wrote');
select is((select r from pg_temp.as_user('b1', format('select count(*)::text from project_purchases_paid(%L)', pg_temp.lid('c1'))) r), '0', 'RIGHT-4 another organisation finds no paid purchase');
select is((select r from pg_temp.as_user('a8', format('select count(*)::text from project_purchases_paid(%L)', pg_temp.lid('c1'))) r), '0', 'RIGHT-4 and a light account finds none');
select results_eq(format($q$ select u || ' ' || (select count(*) from pg_temp.as_user(u, $s$ select x.procurement_id::text from project_purchases_paid(%1$L) x $s$) r where r not in
     (select pg_temp.as_user(u, $s$ select y.procurement_id::text from payments y join procurements pr on pr.id = y.procurement_id where pr.project_id = %1$L and y.status = 'Paid' $s$))) from unnest(array['a4', 'a6', 'a7']) u order by 1 $q$, pg_temp.lid('c1')),
  array['a4 0', 'a6 0', 'a7 0'], 'RIGHT-5 nobody finds a purchase whose payments they cannot read in the tables');
select * from finish();
rollback;
