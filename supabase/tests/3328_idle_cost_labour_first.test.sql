-- 3328_idle_cost_labour_first.test.sql — idle time costs its hours at the average labour rate of its work order. Migration under test: 3328.
-- MUTATION NOTES: swap w_amount and w_hours ... 'ICL-001 ...'; leave out `l.amount is not null` ... 'ICL-001 ...'; drop the mask v_pm ... 'ICL-002 ...'
\set pfx 3328
begin;
create extension if not exists pgtap;
select plan(6);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
set local session_replication_role = replica;
insert into idle_cost_settings (org_id, enabled, scope) values (pg_temp.lid('a'), true, 'labour_average');
insert into dsr_idle_reasons (id, org_id, label) values (pg_temp.lid('7a1'), pg_temp.lid('a'), 'Rain'), (pg_temp.lid('7a2'), pg_temp.lid('a'), 'Permit');
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at)
  select pg_temp.lid(r), pg_temp.lid('a'), pg_temp.lid('c1'), pg_temp.lid(w), d::date, s, pg_temp.lid('a8'), case when s = 'validated' then pg_temp.lid('a4') end, case when s = 'validated' then timestamptz '2026-10-09' end
    from (values ('7b1', 'e1', '2026-10-01', 'validated'), ('7b2', 'e1', '2026-10-02', 'validated'), ('7b3', 'e1', '2026-10-03', 'draft'), ('7b4', 'e2', '2026-10-03', 'validated')) x(r, w, d, s);
insert into dsr_idle_periods (org_id, report_id, position, minutes, reason_id)
  select pg_temp.lid('a'), pg_temp.lid(r), n, m, pg_temp.lid(k) from (values ('7b1', 1, 90, '7a1'), ('7b2', 1, 45, '7a1'), ('7b2', 2, 30, '7a2'), ('7b3', 1, 400, '7a1'), ('7b4', 1, 60, '7a2')) x(r, n, m, k);
set local session_replication_role = origin;
create function pg_temp.idle(u text) returns setof text language sql as $$
  select pg_temp.as_user(u, format($q$ select concat_ws(' ', right(work_order_id::text, 2), reason_label, minutes, hours, coalesce(hourly_cost, '-'), amount, currency, reason) from work_order_idle_cost(%L) $q$, pg_temp.lid('c1'))) $$;
-- the same from the raw rows: priced money and hours of each work order
create function pg_temp.ref_idle(p_rate boolean) returns setof text language sql stable as $$
  select concat_ws(' ', i.w, i.l, i.m, round(i.m / 60.0, 2), case when p_rate then round(r.a / r.h, 2)::text else '-' end, round(i.m / 60.0 * (r.a / r.h), 2), 'IDR counted')
    from (values ('e1', 'Permit', 30), ('e1', 'Rain', 135), ('e2', 'Permit', 60)) i(w, l, m)
    join (select work_order, sum(amount) as a, sum(hours) as h from pg_temp.ref_lines() where amount is not null group by work_order) r on r.work_order = pg_temp.lid(i.w) $$;
select results_eq($q$ select pg_temp.idle('a1') $q$, $q$ select pg_temp.ref_idle(true) order by 1 $q$, 'ICL-001 minutes at the average rate, labour not counted');
select pg_temp.count_from('2026-10-01');
select results_eq(format('select pg_temp.idle(%L)', u), 'select pg_temp.ref_idle(true) order by 1', 'ICL-001 labour counted, as ' || u) from unnest(array['a2', 'a3']) u;
select results_eq($q$ select pg_temp.idle('a4') $q$, $q$ select pg_temp.ref_idle(false) order by 1 $q$, 'ICL-002 the Project Manager reads the amount and not the rate');
select results_eq($q$ select u || ' ' || left(r, 5) from unnest(array['a6', 'a7', 'a8', 'a9', 'b1']) u, pg_temp.idle(u) r order by 1 $q$,
  array['a6 42501', 'a7 42501', 'a8 42501', 'a9 42501', 'b1 P0002'], 'ICL-003 the refusals stay');
update idle_cost_settings set enabled = false where org_id = pg_temp.lid('a');
select is_empty($q$ select pg_temp.idle('a1') $q$, 'ICL-004 no row when the organisation does not price idle time');
select * from finish();
rollback;
