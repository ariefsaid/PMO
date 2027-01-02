-- 3326_project_finance_actuals_in_steps.test.sql — the cost by category is the sum of what was paid, issued, claimed and worked. Migration under test: 3326.
-- MUTATION NOTES: swap k_amount with nulls ... 'PFA-001 ...'; drop mut:claims_finance or mut:labour_finance ... 'PFA-001 ...'; drop p_category ... 'PFA-002 ...'
\set pfx 3326
begin;
create extension if not exists pgtap;
select plan(8);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
-- the actuals against the spent position and the paid money of each category, which are separate functions
create function pg_temp.differs(u text) returns setof text language sql as $$
  select pg_temp.as_user(u, format($q$ select p::text from unnest(%1$s) p where
      (select case when count(*) = count(x.actuals_to_date) then sum(x.actuals_to_date) end from project_finance_actuals(p) x) is distinct from (select s.amount from project_pmo_spent_position(p) s)
      or (select jsonb_object_agg(x.category, x.actuals_to_date) from project_finance_actuals(p) x where x.category is not null and x.actuals_to_date <> 0) is distinct from
         (select jsonb_object_agg(c.category, c.amount) from (%2$s) c where c.category is not null and c.amount <> 0) $q$, pg_temp.all_ids(), 'select * from project_pmo_paid_by_category(p)')) $$;
select is_empty($q$ select pg_temp.differs('a1') $q$, 'PFA-001 labour not counted');
select pg_temp.count_from('2026-10-01');
select is_empty(format('select pg_temp.differs(%L)', u), 'PFA-001 labour counted, as ' || u) from unnest(array['a1', 'a2', 'a3']) u;
select is((select r::numeric from pg_temp.as_user('a1', format($q$ select actuals_to_date::text from project_finance_actuals(%L) where category = 'Labor' $q$, pg_temp.lid('c1'))) r),
  250000.75 + 45678.90 + pg_temp.ref('c1'), 'PFA-002 Labor: a purchase, a claim and the approved hours');
set local session_replication_role = replica;
update procurements set budget_category = null where id = pg_temp.lid('62');
set local session_replication_role = origin;
select results_eq($q$ select pg_temp.as_user('a4', format('select concat_ws('' '', mapped, coalesce(actuals_to_date::text, ''unknown''), source_sum) from project_finance_actuals(%L) where category is null', pg_temp.lid('c1'))) $q$,
  array['t unknown 250000.75'], 'PFA-003 paid spending without a category has one row of its own');
select results_eq($q$ select u || ' ' || left(r, 5) from unnest(array['a6', 'a7', 'a8', 'a9', 'b1']) u, pg_temp.as_user(u, format('select source_sum::text from project_finance_actuals(%L)', pg_temp.lid('c1'))) r order by 1 $q$,
  array['a6 42501', 'a7 42501', 'a8 42501', 'a9 42501', 'b1 P0002'], 'PFA-004 the refusals stay');
select results_eq($q$ select count(*)::int from pg_temp.as_user('a4', format('select source_sum::text from project_finance_actuals(%L)', pg_temp.lid('c2'))) $q$, $q$ select count(*)::int from unnest(enum_range(null::budget_category)) $q$, 'PFA-004 every category has one row');
select * from finish();
rollback;
