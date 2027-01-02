-- 3363_day_records_without_rate.test.sql — the records of a day follow the cost of the day when a rate does not fit. Migration under test: 3363.
-- Each case has its own day in October 2026. Hana has an own rate by the hour and a record on most days.
-- Days 1 and 2 need two records with a rate: a single record without an amount takes the rest of the group, which would hide a wrong price beside it.
-- Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:dpr_unpriced ........... 'DRR-001 ...', 'DRR-002 ...'     mut:dpr_unpriced_missing ... 'DRR-001 ...', 'DRR-002 ...', 'DRR-009 ...'
--   mut:dpr_class_price ........ 'DRR-003 ...'                     mut:dpr_class_own .......... 'DRR-005 ...'
--   mut:dpr_sheet_wins ......... 'DRR-006 ...'                     mut:dpr_day_off ............ 'DRR-012 ...'
begin;
create extension if not exists pgtap;
select plan(12);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('33130000-0000-0000-0000-' || lpad(p, 12, '0'))::uuid $$;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values (pg_temp.id('a'), 'Day Record Org', 'IDR', 'Asia/Jakarta', true);
insert into projects (id, org_id, name, status, currency) values (pg_temp.id('c01'), pg_temp.id('a'), 'Warehouse South', 'Ongoing Project', 'IDR'), (pg_temp.id('c02'), pg_temp.id('a'), 'Harbour Road', 'Ongoing Project', 'IDR');
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.id('e01'), pg_temp.id('a'), 'drr1', 'One');
insert into auth.users (id, email) select pg_temp.id('a' || n), 'drr-' || n || '@example.com' from generate_series(10, 16) n;
insert into profiles (id, org_id, full_name, email, role, status)
  select pg_temp.id('a' || n), pg_temp.id('a'), 'Login ' || n, 'drr-' || n || '@example.com', (case n when 10 then 'Executive' when 12 then 'Finance' when 15 then 'Project Manager' else 'Engineer' end)::user_role, 'active' from generate_series(10, 16) n;
set local session_replication_role = replica;
insert into people (id, org_id, kind, code, name, profile_id) values
  (pg_temp.id('f10'), pg_temp.id('a'), 'own', 'E-0', 'Hana, own rate', null), (pg_temp.id('f11'), pg_temp.id('a'), 'own', 'E-1', 'Role only', pg_temp.id('a11')), (pg_temp.id('f12'), pg_temp.id('a'), 'own', 'E-2', 'Class only', pg_temp.id('a12')),
  (pg_temp.id('f13'), pg_temp.id('a'), 'own', 'E-3', 'Role and class', pg_temp.id('a13')), (pg_temp.id('f14'), pg_temp.id('a'), 'own', 'E-4', 'Role, class and own', pg_temp.id('a14')), (pg_temp.id('f15'), pg_temp.id('a'), 'own', 'E-5', 'Role by the month', pg_temp.id('a15')),
  (pg_temp.id('f16'), pg_temp.id('a'), 'own', 'E-6', 'No rate at all', null);
-- an hour: Hana 30,000, the role Engineer 50,000, the class 160,000 / 8 = 20,000, and the own rate of E-4 70,000
insert into labour_cost_rates (org_id, subject_kind, worker_id, role_key, class_id, basis, amount, overtime_multiplier, effective_from) values
  (pg_temp.id('a'), 'person', pg_temp.id('f10'), null, pg_temp.id('e01'), 'hourly', 30000, 1, '2026-01-01'), (pg_temp.id('a'), 'person', pg_temp.id('f14'), null, pg_temp.id('e01'), 'hourly', 70000, 1, '2026-01-01'),
  (pg_temp.id('a'), 'role', null, 'Engineer', pg_temp.id('e01'), 'hourly', 50000, 1, '2026-01-01'), (pg_temp.id('a'), 'role', null, 'Project Manager', pg_temp.id('e01'), 'monthly', 4400000, 1, '2026-01-01'),
  (pg_temp.id('a'), 'class', null, null, pg_temp.id('e01'), 'daily', 160000, 1, '2026-01-01');
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) select pg_temp.id('a'), pg_temp.id('f' || n), pg_temp.id('e01'), '2026-01-01' from unnest(array[12, 13, 14]) n;
create function pg_temp.att(p_worker text, p_day int, p_hours numeric default 8, p_project text default 'c01') returns void language sql as $$
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at)
  values (pg_temp.id('a'), pg_temp.id(p_worker), gen_random_uuid(), pg_temp.id(p_project), date '2026-10-01' + p_day - 1, 'present', p_hours, 'roster_tick', now(), now()) $$;
create function pg_temp.sheet(p_login text, p_day int, p_hours numeric default 8, p_project text default 'c01') returns void language sql as $$
  with t as (insert into timesheets (org_id, user_id, week_start_date, status) values (pg_temp.id('a'), pg_temp.id(p_login), date_trunc('week', date '2026-10-01' + p_day - 1)::date, 'Approved')
             on conflict (user_id, week_start_date) do update set status = excluded.status returning id)
  insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours) select pg_temp.id('a'), t.id, pg_temp.id(p_project), date '2026-10-01' + p_day - 1, p_hours from t $$;
select pg_temp.att('f10', d) from unnest(array[1, 2, 4, 5, 6, 7, 8, 9, 12]) d;
select pg_temp.att('f11', 1), pg_temp.att('f12', 1);                    -- attendance with a role rate by the hour only, beside two records with a rate
select pg_temp.sheet('a12', 2), pg_temp.sheet('a13', 2);                -- a timesheet with a class rate only, beside two records with a rate
select pg_temp.att('f13', 5), pg_temp.att('f12', 5, 4);                 -- attendance priced by the class, one of them while the role has a rate
select pg_temp.att('f14', 6);                                           -- attendance with an own rate, a role rate and a class rate
select pg_temp.att('f13', 7), pg_temp.sheet('a13', 7, 6);               -- both on one project and day: the timesheet counts
select pg_temp.sheet('a11', 8, 3), pg_temp.att('f11', 8, 5, 'c02');     -- one person with a rate on one project and without one on the other
select pg_temp.att('f15', 9);                                           -- paid by the month through the role
select pg_temp.sheet('a13', 12);                                        -- a timesheet with a role rate
select pg_temp.att('f11', 13);                                          -- a day on which nobody has a fitting rate
select pg_temp.att('f16', 4);                                          -- a Sunday: a person without any rate, beside a record with a rate
set local session_replication_role = origin;

create temp table days as select d, p from generate_series(1, 13) d cross join unnest(array['c01', 'c02']) p;
alter table days add column answer jsonb;
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id('a10'), 'role', 'authenticated')::text, true);
update days set answer = public.daily_profit_day(jsonb_build_object('project_id', pg_temp.id(p), 'date', date '2026-10-01' + d - 1));
create function pg_temp.records(p_day int, p_project text default 'c01', p_group text default 'people_day_hour') returns text language sql as $$
  select string_agg((r ->> 'label') || ' ' || (r ->> 'kind') || ' ' || trim_scale((r ->> 'hours')::numeric) || ' h ' || coalesce(r ->> 'amount', 'no amount') || case when (r ->> 'missing')::boolean then ' missing' else '' end, '; ' order by r ->> 'label')
    from days cross join jsonb_array_elements(answer -> 'records') r where d = p_day and p = p_project and r ->> 'groupKey' = p_group $$;

select is(pg_temp.records(1), 'Class only attendance 8 h 160000.00; Hana, own rate attendance 8 h 240000.00; Role only attendance 8 h no amount missing', 'DRR-001 attendance with a role rate by the hour only has no rate, and the other records keep their amounts');
select is(pg_temp.records(2), 'Class only timesheet 8 h no amount missing; Hana, own rate attendance 8 h 240000.00; Role and class timesheet 8 h 400000.00', 'DRR-002 a timesheet with a class rate only has no rate, and the other records keep their amounts');
select is(pg_temp.records(5), 'Class only attendance 4 h 80000.00; Hana, own rate attendance 8 h 240000.00; Role and class attendance 8 h 160000.00', 'DRR-003 attendance takes the class rate while the role has a rate by the hour');
select is(pg_temp.records(12), 'Hana, own rate attendance 8 h 240000.00; Role and class timesheet 8 h 400000.00', 'DRR-004 a timesheet of the same person takes the role rate');
select is(pg_temp.records(6), 'Hana, own rate attendance 8 h 240000.00; Role, class and own attendance 8 h 560000.00', 'DRR-005 an own rate comes before the class rate');
select is(pg_temp.records(7), 'Hana, own rate attendance 8 h 240000.00; Role and class attendance 6 h 300000.00', 'DRR-006 a timesheet on the same project and day decides the hours and the price');
select is(pg_temp.records(8) || ' / ' || pg_temp.records(8, 'c02'), 'Hana, own rate attendance 8 h 240000.00; Role only timesheet 3 h 150000.00 / Role only attendance 5 h no amount missing', 'DRR-007 each project of the day has its own answer');
select is(pg_temp.records(9, 'c01', 'people_monthly'), 'Role by the month attendance 8 h 200000.00', 'DRR-008 a role rate by the month pays for attendance, so the record is not missing');
select is(pg_temp.records(13), 'Role only attendance 8 h no amount missing', 'DRR-009 a day without any fitting rate shows the record without an amount');
create temp table compared as
  select days.d, days.p, g.key, (g.value ->> 'amount')::numeric as amount, (g.value ->> 'missingCount')::int as missing, coalesce(r.amount, 0) as record_amount, coalesce(r.missing, 0) as record_missing, coalesce(r.hidden, 0) as hidden
    from days cross join jsonb_each(answer -> 'cells' -> 'byGroup') g
    left join lateral (select sum((x ->> 'amount')::numeric) as amount, count(*) filter (where (x ->> 'missing')::boolean)::int as missing, count(*) filter (where x ->> 'amount' is null and not (x ->> 'missing')::boolean)::int as hidden
                         from jsonb_array_elements(answer -> 'records') x where x ->> 'groupKey' = g.key) r on true
   where g.key in ('people_monthly', 'people_day_hour');
select is((select count(*)::text || ' groups, ' || sum(missing) || ' missing' from compared where amount > 0 or missing > 0), '12 groups, 5 missing', 'DRR-010 the comparison holds the cases');
select is_empty($$select * from compared where amount <> record_amount or missing <> record_missing or hidden > 0$$, 'DRR-011 the records add up to the group, and the missing count of the group equals the missing records');
select is(pg_temp.records(4), 'Hana, own rate attendance 8 h 240000.00; No rate at all attendance 8 h no amount missing', 'DRR-012 on a day off the list names a person without any rate');
select * from finish();
rollback;
