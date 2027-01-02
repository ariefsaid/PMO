-- 3202_labour_cost_lines.test.sql — one place prices an approved hour: own rate first, then the role or the class rate.
-- Migration under test: 3202.
-- Part 1 (LIN-0xx) runs the bodies before 3202, kept here as functions, beside the new readers on generated data.
-- Part 2 (LIN-1xx) uses amounts computed by hand.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3202: drop the own arm of `priced` (mut:own_first) .................. 'LIN-101 ...', 'LIN-103 ...'
--   3202: drop the vendor test of `lines` (mut:vendor) .................. 'LIN-110 ...'
--   3202: drop the crew test of the head counts ....................... 'LIN-109 ... vendor'
--   3202: add the project filter to the second read of the day's lines .. 'LIN-002 ...', 'LIN-106 ...'
--   3202: 'worker' without the rate_source test in labour_class_locked .. 'LIN-121 ...'
--   3202: drop `archived_at is null` of `own` ........................... 'LIN-102 ...'
begin;
create extension if not exists pgtap;
select plan(46);

-- ── part 1: parity with the bodies before 3202 ──────────────────────────────────────────────────────────────
create function pg_temp.old_labour_rate_for(p_org uuid, p_user uuid, p_date date)
 RETURNS SETOF labour_cost_rates
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select r.* from public.labour_cost_rates r
   where r.org_id = p_org and r.archived_at is null and r.effective_from <= p_date
     and (r.effective_to is null or r.effective_to >= p_date)
     and ((r.subject_kind = 'person' and r.person_id = p_user)
          or (r.subject_kind = 'role' and exists (select 1 from public.profiles pr
               where pr.id = p_user and pr.org_id = p_org and pr.role::text = r.role_key)))
   order by (r.subject_kind = 'person') desc, r.effective_from desc limit 1
$function$;
create function pg_temp.old_labour_cost_priced_lines(p_project_id uuid)
 RETURNS TABLE(entry_id uuid, work_order_id uuid, discipline_id uuid, entry_date date, class_id uuid, hours numeric, amount numeric, person_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with org as (select public.auth_org_id() as id),
  proj_days as (
    select distinct t.user_id, e.entry_date
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id, org
     where e.org_id = org.id and t.org_id = org.id and e.project_id = p_project_id and t.status = 'Approved' and e.hours > 0
       and public.labour_cost_enabled(org.id)
  ), ent as (
    select e.id, e.project_id, e.work_order_id, e.discipline_id, e.entry_date, e.hours, t.user_id
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id
      join proj_days d on d.user_id = t.user_id and d.entry_date = e.entry_date, org
     where e.org_id = org.id and t.org_id = org.id and t.status = 'Approved' and e.hours > 0
  ), rated as (
    select ent.*, r.class_id, r.basis, r.amount as rate_amount, r.overtime_multiplier, r.day_hours, r.month_hours
      from ent cross join org cross join lateral pg_temp.old_labour_rate_for(org.id, ent.user_id, ent.entry_date) r
  ), cum as (
    select rated.*, coalesce(sum(rated.hours) over (partition by rated.user_id, rated.entry_date
             order by rated.project_id, rated.id rows between unbounded preceding and 1 preceding), 0) as prior
      from rated
  ), split as (
    select cum.*, greatest(0, least(cum.hours, cum.day_hours - cum.prior)) as regular_hours,
           case cum.basis when 'hourly' then cum.rate_amount when 'daily' then cum.rate_amount / cum.day_hours
                          else cum.rate_amount / cum.month_hours end as hourly
      from cum
  )
  select s.id, s.work_order_id, s.discipline_id, s.entry_date, s.class_id, s.hours,
         round(s.hourly * (s.regular_hours + (s.hours - s.regular_hours) * s.overtime_multiplier), 2), s.user_id
    from split s
   where s.project_id = p_project_id
$function$;
create function pg_temp.old_labour_cost_class_lines(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, class_id uuid, quantity numeric, quantity_unit text, amount numeric, worker_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with org as materialized (select o.id, public.labour_cost_enabled(o.id) as enabled from (select public.auth_org_id() as id) o),
  -- The days of labour_cost_attendance_days, with its rule written in place so that the approved timesheet entries are
  -- matched as one set, not searched again for every day.
  cand as materialized (
    select distinct a.worker_id, a.work_date
      from public.attendance_days a, org
     where a.org_id = org.id and a.project_id = p_project_id and a.status = 'present' and a.approved_at is not null
       and a.timesheet_entry_id is null and org.enabled
  ), booked as (
    select w.id, e.project_id, e.entry_date
      from public.people w
      join public.timesheets t on t.user_id = w.profile_id and t.status = 'Approved'
      join public.timesheet_entries e on e.timesheet_id = t.id and e.hours > 0, org
     where t.org_id = org.id and e.org_id = org.id and w.id in (select c.worker_id from cand c)
       and e.project_id is not null and e.entry_date is not null
  ), days as materialized (
    select a.id, a.org_id, a.worker_id, a.project_id, a.work_order_id, a.crew_id, a.work_date,
           a.hours + coalesce(a.overtime_hours, 0) as hours
      from public.attendance_days a
      join cand c on c.worker_id = a.worker_id and c.work_date = a.work_date, org
     where a.org_id = org.id and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0
       and (a.worker_id, a.project_id, a.work_date) not in (select b.id, b.project_id, b.entry_date from booked b)
  ), ent as (
    -- Every project's day of a worker who has a day here, because overtime runs across projects. One sort, no self-join.
    select d.* from (select x.*, bool_or(x.project_id = p_project_id) over (partition by x.worker_id, x.work_date) as here
                       from days x) d where d.here
  ), classed as (
    -- labour_class_for, for all the days at once: the newest class assignment in force on each day.
    select distinct on (e.id) e.*, a.class_id
      from ent e
      left join public.labour_class_assignments a on a.worker_id = e.worker_id and a.org_id = e.org_id and a.archived_at is null
       and a.effective_from <= e.work_date and (a.effective_to is null or a.effective_to >= e.work_date)
     order by e.id, a.effective_from desc
  ), looked_up as materialized (
    select ent.*, r.found, r.basis, r.amount as rate_amount, r.overtime_multiplier, r.day_hours, r.month_hours
      from classed ent cross join org
     -- labour_class_rate_for, written in place: one plan for all the days, not one call per day.
      left join lateral (
       select true as found, l.basis, l.amount, l.overtime_multiplier, l.day_hours, l.month_hours from public.labour_cost_rates l
        where l.org_id = org.id and l.subject_kind = 'class' and l.class_id = ent.class_id and l.archived_at is null
          and l.effective_from <= ent.work_date and (l.effective_to is null or l.effective_to >= ent.work_date)
        order by l.effective_from desc limit 1) r on true
  ), rated as (
    select * from looked_up where found
  ), cum as (
    select rated.*, coalesce(sum(rated.hours) over (partition by rated.worker_id, rated.work_date
             order by rated.project_id, rated.id rows between unbounded preceding and 1 preceding), 0) as prior
      from rated
  ), split as (
    select cum.*, greatest(0, least(cum.hours, cum.day_hours - cum.prior)) as regular_hours,
           case cum.basis when 'hourly' then cum.rate_amount when 'daily' then cum.rate_amount / cum.day_hours
                          else cum.rate_amount / cum.month_hours end as hourly
      from cum
  )
  select 'attendance_day'::text, s.id, s.work_order_id, c.discipline_id, s.work_date, s.class_id, s.hours, 'hours'::text,
         round(s.hourly * (s.regular_hours + (s.hours - s.regular_hours) * s.overtime_multiplier), 2), s.worker_id
    from split s left join public.crews c on c.id = s.crew_id
   where s.project_id = p_project_id
  union all
  select 'attendance_day'::text, e.id, e.work_order_id, c.discipline_id, e.work_date, null::uuid, e.hours, 'hours'::text,
         null::numeric, e.worker_id
    from looked_up e left join public.crews c on c.id = e.crew_id
   where e.project_id = p_project_id and e.found is null
  union all
  -- 1722: approved head-count lines (docs/specs/guard-headcount.spec.md FR-HC-005). Priced at count x the daily
  -- equivalent of the class rate in force on the date, no overtime; quantity is PERSON-HOURS (count x the rate's day
  -- length), so labour by class and idle hourly cost read it like any hourly labour row. No person (worker_id null).
  select 'headcount_day'::text, h.id, h.work_order_id, c.discipline_id, h.work_date, h.class_id,
         h.head_count * r.day_hours, 'hours'::text,
         round(h.head_count * case r.basis when 'daily' then r.amount when 'hourly' then r.amount * r.day_hours
                                           else r.amount / r.month_hours * r.day_hours end, 2), null::uuid
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id and w.project_id = p_project_id
    join org on org.id = h.org_id and org.enabled
    left join public.crews c on c.id = h.crew_id
   cross join lateral public.labour_class_rate_for(org.id, h.class_id, h.work_date) r
   where h.approved_at is not null
  union all
  select 'headcount_day'::text, h.id, h.work_order_id, c.discipline_id, h.work_date, null::uuid, null::numeric, 'hours'::text,
         null::numeric, null::uuid
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id and w.project_id = p_project_id
    join org on org.id = h.org_id and org.enabled
    left join public.crews c on c.id = h.crew_id
   where h.approved_at is not null
     and not exists (select 1 from public.labour_class_rate_for(org.id, h.class_id, h.work_date))
$function$;

insert into organizations (id, name, default_currency) values
  ('32020000-0000-0000-0000-00000000000a', 'Lines Org', 'IDR'), ('32020000-0000-0000-0000-00000000000b', 'Other Org', 'IDR'),
  ('32020000-0000-0000-0000-00000000000c', 'Parity Org', 'IDR');
insert into auth.users (id, email) select ('32020000-0000-0000-0000-0000000000' || k)::uuid, 'lin-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','b1','c1','c2','c3','c4']) k;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('32020000-0000-0000-0000-0000000000' || k)::uuid, ('32020000-0000-0000-0000-00000000000' || left(k, 1))::uuid, k, 'lin-' || k || '@example.com',
         (case when k in ('a1', 'b1', 'c1') then 'Admin' when k = 'a2' then 'Project Manager' else 'Engineer' end)::user_role, 'active'
    from unnest(array['a1','a2','a3','a4','a5','b1','c1','c2','c3','c4']) k;
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('32020000-0000-0000-0000-0000000000d1', '32020000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR', '32020000-0000-0000-0000-0000000000a2'),
  ('32020000-0000-0000-0000-0000000000d2', '32020000-0000-0000-0000-00000000000a', 'Two', 'Ongoing Project', 'IDR', '32020000-0000-0000-0000-0000000000a2'),
  ('32020000-0000-0000-0000-0000000000d3', '32020000-0000-0000-0000-00000000000c', 'P3', 'Ongoing Project', 'IDR', null),
  ('32020000-0000-0000-0000-0000000000d4', '32020000-0000-0000-0000-00000000000c', 'P4', 'Ongoing Project', 'IDR', null);
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('32020000-0000-0000-0000-000000000401', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-0000000000d1', 'W1', 'One', 'Issued', 1, 'exclusive', 0, 'IDR'),
  ('32020000-0000-0000-0000-000000000402', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-0000000000d2', 'W2', 'Two', 'Issued', 1, 'exclusive', 0, 'IDR'),
  ('32020000-0000-0000-0000-000000000403', '32020000-0000-0000-0000-00000000000c', '32020000-0000-0000-0000-0000000000d3', 'W3', 'Three', 'Issued', 1, 'exclusive', 0, 'IDR'),
  ('32020000-0000-0000-0000-000000000404', '32020000-0000-0000-0000-00000000000c', '32020000-0000-0000-0000-0000000000d4', 'W4', 'Four', 'Issued', 1, 'exclusive', 0, 'IDR');
insert into cost_disciplines (id, org_id, code, name) values ('32020000-0000-0000-0000-000000000501', '32020000-0000-0000-0000-00000000000c', 'CIV', 'Civil');
insert into crews (id, org_id, code, name, discipline_id) values
  ('32020000-0000-0000-0000-000000000c01', '32020000-0000-0000-0000-00000000000a', 'LA', 'A', null),
  ('32020000-0000-0000-0000-000000000c03', '32020000-0000-0000-0000-00000000000c', 'LC', 'C', '32020000-0000-0000-0000-000000000501');
insert into labour_cost_classes (id, org_id, code, name) values
  ('32020000-0000-0000-0000-000000000e01', '32020000-0000-0000-0000-00000000000a', 'hand', 'Helper'),
  ('32020000-0000-0000-0000-000000000e02', '32020000-0000-0000-0000-00000000000a', 'lead', 'Lead'),
  ('32020000-0000-0000-0000-000000000e11', '32020000-0000-0000-0000-00000000000c', 'c1', 'C1'),
  ('32020000-0000-0000-0000-000000000e12', '32020000-0000-0000-0000-00000000000c', 'c2', 'C2'),
  ('32020000-0000-0000-0000-000000000e13', '32020000-0000-0000-0000-00000000000c', 'c3', 'C3');
insert into labour_cost_settings (org_id, enabled) values ('32020000-0000-0000-0000-00000000000a', true), ('32020000-0000-0000-0000-00000000000c', true);

-- Generated rows of the parity organisation: 8 site workers and 3 logins, two projects, 42 days, every basis, gaps in every
-- rate, overtime over two projects, attendance beside a timesheet, and head counts. No own rate of a people row, no vendor.
set local session_replication_role = replica;
insert into people (id, org_id, code, name, profile_id)
  select ('32020000-0000-0000-0000-0000000c0f0' || n)::uuid, '32020000-0000-0000-0000-00000000000c', 'PC-' || n, 'W' || n,
         case when n = 9 then '32020000-0000-0000-0000-0000000000c2'::uuid end from generate_series(1, 9) n;
insert into labour_cost_rates (org_id, subject_kind, person_id, role_key, class_id, basis, amount, overtime_multiplier, day_hours, month_hours, effective_from, effective_to) values
  ('32020000-0000-0000-0000-00000000000c', 'class', null, null, '32020000-0000-0000-0000-000000000e11', 'hourly', 41333.33, 1.5, 8, 173, '2026-01-05', '2026-01-20'),
  ('32020000-0000-0000-0000-00000000000c', 'class', null, null, '32020000-0000-0000-0000-000000000e11', 'daily', 377777.77, 2, 7, 173, '2026-01-18', null),
  ('32020000-0000-0000-0000-00000000000c', 'class', null, null, '32020000-0000-0000-0000-000000000e12', 'monthly', 7654321.09, 1.25, 8.5, 171, '2026-01-01', '2026-01-31'),
  ('32020000-0000-0000-0000-00000000000c', 'role', null, 'Engineer', '32020000-0000-0000-0000-000000000e11', 'hourly', 61111.11, 1.5, 8, 173, '2026-01-04', '2026-01-25'),
  ('32020000-0000-0000-0000-00000000000c', 'role', null, 'Engineer', '32020000-0000-0000-0000-000000000e12', 'monthly', 9999999.99, 2, 8, 169, '2026-01-20', null),
  ('32020000-0000-0000-0000-00000000000c', 'person', '32020000-0000-0000-0000-0000000000c3', null, '32020000-0000-0000-0000-000000000e13', 'daily', 812345.67, 1.75, 7.5, 173, '2026-01-10', '2026-02-02');
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from, effective_to)
  select '32020000-0000-0000-0000-00000000000c', ('32020000-0000-0000-0000-0000000c0f0' || n)::uuid, ('32020000-0000-0000-0000-000000000e1' || (n % 3 + 1))::uuid,
         date '2026-01-01' + n, case when n % 2 = 0 then date '2026-01-28' end from generate_series(1, 7) n;
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from)
  select '32020000-0000-0000-0000-00000000000c', ('32020000-0000-0000-0000-0000000c0f0' || n)::uuid, '32020000-0000-0000-0000-000000000e12', '2026-01-15' from unnest(array[1, 3, 9]) n;
insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, overtime_hours, source, approved_at)
  select '32020000-0000-0000-0000-00000000000c', ('32020000-0000-0000-0000-0000000c0f0' || n)::uuid, ('32020000-0000-0000-0000-00000000040' || p)::uuid,
         ('32020000-0000-0000-0000-0000000000d' || p)::uuid, case when n % 4 > 0 then '32020000-0000-0000-0000-000000000c03'::uuid end,
         date '2026-01-01' + d, case when (n + d) % 11 = 0 then 'absent' else 'present' end, case when (n + d) % 11 > 0 then (n * d) % 9 + 0.25 end,
         case when (n + d) % 11 > 0 and d % 3 = 0 then 2.5 end, 'roster_tick', case when (n + d) % 7 > 0 then now() end
    from generate_series(1, 9) n, generate_series(0, 41) d, generate_series(3, 4) p where (n + d + p) % 4 > 0;
insert into timesheets (id, org_id, user_id, week_start_date, status)
  select md5('3202' || n || w)::uuid, '32020000-0000-0000-0000-00000000000c', ('32020000-0000-0000-0000-0000000000c' || n)::uuid, date '2025-12-29' + 7 * w,
         (case when (n + w) % 5 = 0 then 'Submitted' else 'Approved' end)::timesheet_status from generate_series(2, 4) n, generate_series(0, 5) w;
insert into timesheet_entries (org_id, timesheet_id, project_id, work_order_id, discipline_id, entry_date, hours)
  select '32020000-0000-0000-0000-00000000000c', md5('3202' || n || w)::uuid, ('32020000-0000-0000-0000-0000000000d' || p)::uuid,
         case when d % 2 = 0 then ('32020000-0000-0000-0000-00000000040' || p)::uuid end, case when d % 3 = 0 then '32020000-0000-0000-0000-000000000501'::uuid end,
         date '2025-12-29' + 7 * w + d, (n * d + p) % 8
    from generate_series(2, 4) n, generate_series(0, 5) w, generate_series(0, 6) d, generate_series(3, 4) p;
insert into headcount_days (org_id, work_order_id, crew_id, class_id, work_date, head_count, approved_by, approved_at)
  select '32020000-0000-0000-0000-00000000000c', ('32020000-0000-0000-0000-00000000040' || p)::uuid, '32020000-0000-0000-0000-000000000c03',
         ('32020000-0000-0000-0000-000000000e1' || k)::uuid, date '2026-01-01' + d, d + 1,
         case when d % 4 > 0 then '32020000-0000-0000-0000-0000000000c1'::uuid end, case when d % 4 > 0 then now() end
    from generate_series(3, 4) p, generate_series(1, 3) k, generate_series(0, 35) d;
set local session_replication_role = origin;

create function pg_temp.act_as(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '32020000-0000-0000-0000-0000000000' || p_k, 'role', 'authenticated')::text, true) $$;
select pg_temp.act_as('c1');
select is((select count(*)::int from pg_temp.old_labour_cost_priced_lines('32020000-0000-0000-0000-0000000000d3')) > 40
      and (select count(distinct class_id)::int from pg_temp.old_labour_cost_priced_lines('32020000-0000-0000-0000-0000000000d3')) = 3, true,
  'LIN-001 control: the generated timesheets hold many priced lines of all three rates');
select is((select count(*) filter (where amount is null)::int > 20 and count(*) filter (where amount is not null) > 60 and count(distinct source) = 2
             from pg_temp.old_labour_cost_class_lines('32020000-0000-0000-0000-0000000000d3')), true,
  'LIN-001 control: the generated attendance and head counts hold lines with and without a rate');
select bag_eq(format('select * from public.labour_cost_priced_lines(%L)', p), format('select * from pg_temp.old_labour_cost_priced_lines(%L)', p),
  'LIN-002 timesheet rows and amounts are equal to the old body on project ' || right(p, 2))
  from unnest(array['32020000-0000-0000-0000-0000000000d3', '32020000-0000-0000-0000-0000000000d4']) p;
select bag_eq(format('select * from public.labour_cost_class_lines(%L)', p), format('select * from pg_temp.old_labour_cost_class_lines(%L)', p),
  'LIN-002 attendance and head-count rows and amounts are equal to the old body on project ' || right(p, 2))
  from unnest(array['32020000-0000-0000-0000-0000000000d3', '32020000-0000-0000-0000-0000000000d4']) p;
select is((select count(*)::int from public.labour_cost_lines()),
  (select count(*)::int from public.labour_cost_lines(array['32020000-0000-0000-0000-0000000000d3', '32020000-0000-0000-0000-0000000000d4']::uuid[])),
  'LIN-003 no project list means every project of the organisation');
select is((select count(*)::int from public.labour_cost_lines() where source = 'timesheet_entry' and rate_id is null),
  (select count(*)::int from timesheet_entries e join timesheets t on t.id = e.timesheet_id and t.status = 'Approved' and t.org_id = '32020000-0000-0000-0000-00000000000c'
    where e.hours > 0 and not exists (select 1 from public.labour_rate_for(t.org_id, t.user_id, e.entry_date))), 'LIN-004 timesheet hours without a rate are listed too');
select is((select count(*)::int from public.labour_cost_lines() l where l.rate_id is distinct from
    case l.source when 'timesheet_entry' then (select x.id from public.labour_rate_for('32020000-0000-0000-0000-00000000000c', l.profile_id, l.work_date) x)
                  when 'attendance_day' then (select x.rate_id from public.labour_attendance_priced_by('32020000-0000-0000-0000-00000000000c', l.worker_id, l.work_date) x)
                  else (select x.id from headcount_days h, lateral public.labour_class_rate_for(h.org_id, h.class_id, h.work_date) x where h.id = l.record_id) end), 0,
  'LIN-005 every line takes the rate that the day lookups return');

-- ── part 2: own rates, by hand ──────────────────────────────────────────────────────────────────────────────
insert into people (id, org_id, kind, code, name, profile_id, archived_at) values
  ('32020000-0000-0000-0000-000000000f01', '32020000-0000-0000-0000-00000000000a', 'own', 'H-1', 'No class', null, null),
  ('32020000-0000-0000-0000-000000000f02', '32020000-0000-0000-0000-00000000000a', 'own', 'H-2', 'Class then own', null, null),
  ('32020000-0000-0000-0000-000000000f03', '32020000-0000-0000-0000-00000000000a', 'own', 'H-3', 'Monthly', null, null),
  ('32020000-0000-0000-0000-000000000f04', '32020000-0000-0000-0000-00000000000a', 'own', 'H-4', 'With login', '32020000-0000-0000-0000-0000000000a3', null),
  ('32020000-0000-0000-0000-000000000f05', '32020000-0000-0000-0000-00000000000a', 'vendor', 'H-5', 'Vendor worker', null, null),
  ('32020000-0000-0000-0000-000000000f06', '32020000-0000-0000-0000-00000000000a', 'own', 'H-6', 'Left', null, '2026-06-01');
insert into labour_cost_rates (id, org_id, subject_kind, worker_id, role_key, class_id, basis, amount, overtime_multiplier, day_hours, month_hours, effective_from, effective_to) values
  ('32020000-0000-0000-0000-000000000901', '32020000-0000-0000-0000-00000000000a', 'class', null, null, '32020000-0000-0000-0000-000000000e01', 'hourly', 10000, 1.5, 8, 173, '2026-01-01', null),
  ('32020000-0000-0000-0000-000000000902', '32020000-0000-0000-0000-00000000000a', 'role', null, 'Engineer', '32020000-0000-0000-0000-000000000e01', 'hourly', 20000, 2, 8, 173, '2026-01-01', null),
  ('32020000-0000-0000-0000-000000000903', '32020000-0000-0000-0000-00000000000a', 'person', '32020000-0000-0000-0000-000000000f01', null, '32020000-0000-0000-0000-000000000e02', 'hourly', 12500, 1.5, 8, 173, '2026-03-02', null),
  ('32020000-0000-0000-0000-000000000904', '32020000-0000-0000-0000-00000000000a', 'person', '32020000-0000-0000-0000-000000000f02', null, '32020000-0000-0000-0000-000000000e02', 'daily', 900000, 1, 9, 173, '2026-03-10', null),
  ('32020000-0000-0000-0000-000000000905', '32020000-0000-0000-0000-00000000000a', 'person', '32020000-0000-0000-0000-000000000f03', null, '32020000-0000-0000-0000-000000000e02', 'monthly', 1000000, 1, 8, 173, '2026-03-01', null),
  ('32020000-0000-0000-0000-000000000906', '32020000-0000-0000-0000-00000000000a', 'person', '32020000-0000-0000-0000-000000000f04', null, '32020000-0000-0000-0000-000000000e02', 'hourly', 30000, 2, 8, 173, '2026-03-01', null),
  ('32020000-0000-0000-0000-000000000907', '32020000-0000-0000-0000-00000000000a', 'person', '32020000-0000-0000-0000-000000000f06', null, '32020000-0000-0000-0000-000000000e02', 'hourly', 11000, 1, 8, 173, '2026-03-01', null);
-- An archived own rate prices nothing.
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from, archived_at) values
  ('32020000-0000-0000-0000-00000000000a', 'person', '32020000-0000-0000-0000-000000000f01', '32020000-0000-0000-0000-000000000e02', 'hourly', 99999, '2026-03-02', now()),
  ('32020000-0000-0000-0000-00000000000a', 'person', '32020000-0000-0000-0000-000000000f01', '32020000-0000-0000-0000-000000000e02', 'hourly', 99999, '2026-03-03', now());
insert into labour_class_assignments (id, org_id, worker_id, class_id, effective_from) values
  ('32020000-0000-0000-0000-000000000801', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000f02', '32020000-0000-0000-0000-000000000e01', '2026-01-01'),
  ('32020000-0000-0000-0000-000000000802', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000f05', '32020000-0000-0000-0000-000000000e01', '2026-01-01');
set local session_replication_role = replica;
create function pg_temp.att(p_no int, p_worker text, p_wo int, p_date date, p_hours numeric, p_over numeric default null, p_approved boolean default true) returns void language sql as $$
  insert into attendance_days (id, org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, overtime_hours, source, approved_at)
  values (('32020000-0000-0000-0000-000000000' || p_no)::uuid, '32020000-0000-0000-0000-00000000000a', ('32020000-0000-0000-0000-000000000' || p_worker)::uuid,
          ('32020000-0000-0000-0000-00000000040' || p_wo)::uuid, ('32020000-0000-0000-0000-0000000000d' || p_wo)::uuid, '32020000-0000-0000-0000-000000000c01',
          p_date, 'present', p_hours, p_over, 'roster_tick', case when p_approved then now() end) $$;
select pg_temp.att(100, 'f01', 1, '2026-03-01', 8);
select pg_temp.att(101, 'f01', 1, '2026-03-02', 8);
select pg_temp.att(102, 'f01', 1, '2026-03-03', 6);
select pg_temp.att(103, 'f01', 2, '2026-03-03', 4, 1);
select pg_temp.att(104, 'f02', 1, '2026-03-09', 8);
select pg_temp.att(105, 'f02', 1, '2026-03-10', 4);
select pg_temp.att(106, 'f03', 1, '2026-03-02', 1);
select pg_temp.att(107, 'f04', 1, '2026-03-02', 8);      -- the timesheet of the same project and day wins
select pg_temp.att(108, 'f04', 2, '2026-03-02', 2);
select pg_temp.att(109, 'f05', 1, '2026-03-02', 8);      -- vendor's worker, approved
select pg_temp.att(110, 'f05', 1, '2026-03-03', 8, null, false);   -- vendor's worker, not approved
select pg_temp.att(111, 'f06', 1, '2026-03-02', 8);
insert into crews (id, org_id, code, name, kind, vendor_company_id) values
  ('32020000-0000-0000-0000-000000000c02', '32020000-0000-0000-0000-00000000000a', 'LV', 'Vendor crew', 'vendor', '32020000-0000-0000-0000-000000000c99');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('32020000-0000-0000-0000-000000000701', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-0000000000a3', '2026-03-02', 'Approved'),
  ('32020000-0000-0000-0000-000000000702', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-0000000000a4', '2026-03-02', 'Approved');
insert into timesheet_entries (id, org_id, timesheet_id, project_id, work_order_id, entry_date, hours) values
  ('32020000-0000-0000-0000-000000000120', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000701', '32020000-0000-0000-0000-0000000000d1', '32020000-0000-0000-0000-000000000401', '2026-03-02', 7),
  ('32020000-0000-0000-0000-000000000121', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000701', '32020000-0000-0000-0000-0000000000d2', '32020000-0000-0000-0000-000000000402', '2026-03-03', 9),
  ('32020000-0000-0000-0000-000000000122', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000702', '32020000-0000-0000-0000-0000000000d1', '32020000-0000-0000-0000-000000000401', '2026-03-02', 9);
insert into headcount_days (id, org_id, work_order_id, crew_id, class_id, work_date, head_count, approved_by, approved_at) values
  ('32020000-0000-0000-0000-000000000130', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000401', '32020000-0000-0000-0000-000000000c01', '32020000-0000-0000-0000-000000000e01', '2026-03-02', 3, '32020000-0000-0000-0000-0000000000a1', now()),
  ('32020000-0000-0000-0000-000000000131', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000401', '32020000-0000-0000-0000-000000000c02', '32020000-0000-0000-0000-000000000e01', '2026-03-11', 2, '32020000-0000-0000-0000-0000000000a1', now()),
  ('32020000-0000-0000-0000-000000000132', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000401', '32020000-0000-0000-0000-000000000c02', '32020000-0000-0000-0000-000000000e02', '2026-03-03', 2, '32020000-0000-0000-0000-0000000000a1', now()),
  ('32020000-0000-0000-0000-000000000133', '32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000401', '32020000-0000-0000-0000-000000000c02', '32020000-0000-0000-0000-000000000e01', '2026-03-04', 2, null, null);   -- a vendor's crew: priced, without a rate, not approved
set local session_replication_role = origin;
select pg_temp.act_as('a1');
create temp table a as select right(record_id::text, 3)::int as n, * from public.labour_cost_lines();
create function pg_temp.line(p_n int) returns text language sql as $$
  select coalesce(amount::text, '-') || ' ' || coalesce(rate_source, '-') || ' ' || coalesce(right(class_id::text, 3), '-') || ' ' || hours::numeric(8,2) from a where n = p_n $$;

select is(pg_temp.line(100), '- - - 8.00', 'LIN-100 a day before the first own rate has hours and no amount');
select is(pg_temp.line(101), '100000.00 own e02 8.00', 'LIN-101 an own rate prices attendance without a class assignment: 8 x 12500, in the class of the rate');
select is(pg_temp.line(102), '75000.00 own e02 6.00', 'LIN-102 overtime over two projects: the first 6 h are regular, 6 x 12500');
select is(pg_temp.line(103), '81250.00 own e02 5.00', 'LIN-102 then 2 h regular and 3 h at 1.5: (2 + 4.5) x 12500');
select is(pg_temp.line(104), '80000.00 class e01 8.00', 'LIN-103 the day before the own rate keeps the class rate: 8 x 10000');
select is(pg_temp.line(105), '400000.00 own e02 4.00', 'LIN-103 the own rate starts in the middle of a priced period: 4 x 900000 / 9');
select is(pg_temp.line(106), '5780.35 own e02 1.00', 'LIN-104 a monthly own rate: 1000000 / 173, rounded to 2 decimals');
select is(pg_temp.line(120), '210000.00 own e02 7.00', 'LIN-105 the own rate prices the login''s timesheet: 7 x 30000');
select is(pg_temp.line(107), null, 'LIN-105 attendance on the same project and day gives no second line');
select is(pg_temp.line(108), '60000.00 own e02 2.00', 'LIN-105 attendance on another project that day takes the own rate: 2 x 30000');
select is(pg_temp.line(121), '300000.00 own e02 9.00', 'LIN-105 overtime on the timesheet: 8 x 30000 + 1 x 30000 x 2');
select is(pg_temp.line(122), '200000.00 role e01 9.00', 'LIN-107 a login without an own rate keeps the role rate: 8 x 20000 + 1 x 40000');
select is(pg_temp.line(111), '88000.00 own e02 8.00', 'LIN-108 a person who left keeps the price: 8 x 11000');
select is(pg_temp.line(130), '240000.00 class e01 24.00', 'LIN-109 a head count keeps the class rate: 3 x 8 x 10000');
select is((select count(*)::int from a where n between 131 and 133), 0, 'LIN-109 a head count of a vendor''s crew gives no line');
select is(public.labour_class_locked('32020000-0000-0000-0000-00000000000a', 'class', '32020000-0000-0000-0000-000000000e01', '2026-03-10'), false, 'LIN-109 and locks no class rate');
select is((select worker_id is null and profile_id is null from a where n = 130), true, 'LIN-109 and names no person');
select is((select right(worker_id::text, 3) || '/' || right(profile_id::text, 2) from a where n = 120) || ' ' || (select right(worker_id::text, 3) || '/' || right(profile_id::text, 2) from a where n = 108),
  'f04/a3 f04/a3', 'LIN-105 both lines name the person and the login');
select is((select amount::text from public.labour_cost_lines(array['32020000-0000-0000-0000-0000000000d2']::uuid[], array['32020000-0000-0000-0000-000000000f01']::uuid[], '2026-03-03', '2026-03-03')),
  '81250.00', 'LIN-106 one project, one person and one day cut the output, not the person''s day');
select is((select string_agg(right(record_id::text, 3), ',' order by record_id) from public.labour_cost_lines(p_workers => array['32020000-0000-0000-0000-000000000f04']::uuid[])),
  '108,120,121', 'LIN-106 a person''s lines hold their timesheets and attendance, and no head count');
select is((select count(*)::int from public.labour_cost_lines(p_sources => array['attendance_day', null]) where source = 'headcount_day'), 0, 'LIN-106 a list of sources without head counts gives none, also when it holds a null');
select is((select count(*)::int from public.labour_cost_lines(p_from => '2026-03-09')), 2, 'LIN-106 the window starts on the given day');
select is((select count(*)::int from public.labour_cost_lines(p_to => '2026-03-01')), 1, 'LIN-106 the window ends on the given day');
select is((select count(*)::int from a where worker_id = '32020000-0000-0000-0000-000000000f05') + (select count(*)::int from public.labour_cost_attendance_days where worker_id = '32020000-0000-0000-0000-000000000f05'), 0,
  'LIN-110 a vendor''s worker with a priced class gives no line');
select is((select string_agg(x->>'kind' || ':' || (x->>'count'), ',') from jsonb_array_elements(public.work_order_cost_left_out('32020000-0000-0000-0000-000000000401')->'items') x
            where x->>'kind' in ('unrated_labour', 'unapproved_labour')), 'unrated_labour:1',
  'LIN-111 left out of the direct cost: the one day without a rate; not the days with an own rate, and no day of a vendor''s worker');

-- The lock helpers follow the same order.
select is((select array_agg(coalesce(right(assignment_id::text, 3), '-') || ' ' || right(class_id::text, 3) || ' ' || right(rate_id::text, 3) order by d)
             from unnest(array['2026-03-09', '2026-03-10']::date[]) d, lateral public.labour_attendance_priced_by('32020000-0000-0000-0000-00000000000a', '32020000-0000-0000-0000-000000000f02', d)),
  array['801 e01 901', '- e02 904'], 'LIN-120 a day names its assignment only when the class rate prices it');
create function pg_temp.locked(p_kind text, p_id text, p_from date) returns boolean language sql as $$
  select public.labour_class_locked('32020000-0000-0000-0000-00000000000a', p_kind, ('32020000-0000-0000-0000-000000000' || p_id)::uuid, p_from) $$;
select is(array[pg_temp.locked('worker', 'f02', '2026-03-09'), pg_temp.locked('worker', 'f02', '2026-03-10'), pg_temp.locked('worker', 'f01', '2026-01-01')], array[true, false, false],
  'LIN-121 days priced by an own rate do not lock the class of the person');
select is(array[pg_temp.locked('assignment', '801', '2026-03-09'), pg_temp.locked('assignment', '801', '2026-03-10'), pg_temp.locked('assignment', '802', '2026-01-01')], array[true, false, false],
  'LIN-121 nor the assignment; a vendor''s worker locks nothing');
select is(array[pg_temp.locked('rate', '904', '2026-03-10'), pg_temp.locked('rate', '904', '2026-03-11'), pg_temp.locked('rate', '901', '2026-03-09'), pg_temp.locked('rate', '901', '2026-03-10')], array[true, false, true, false],
  'LIN-122 a rate is locked up to the last day it priced');
select is(array[pg_temp.locked('class', 'e01', '2026-03-09'), pg_temp.locked('class', 'e02', '2026-01-01')], array[true, false], 'LIN-122 a class rate is not locked by an own rate of that class');
select is(pg_temp.locked('other', 'f02', '2026-01-01'), true, 'LIN-122 an unknown kind locks');

-- Who gets rows.
update labour_cost_settings set enabled = false where org_id = '32020000-0000-0000-0000-00000000000a';
select is((select count(*)::int from public.labour_cost_lines()), 0, 'LIN-130 with the switch off there is no row');
select is((select count(*)::int from public.labour_cost_lines(p_lock_org => '32020000-0000-0000-0000-00000000000a')), (select count(*)::int from a), 'LIN-130 the history lock reads the same rows with the switch off');
update labour_cost_settings set enabled = true where org_id = '32020000-0000-0000-0000-00000000000a';
insert into labour_cost_settings (org_id, enabled) values ('32020000-0000-0000-0000-00000000000b', true);
select pg_temp.act_as('b1');
select is((select count(*)::int from public.labour_cost_lines()) + (select count(*)::int from public.labour_cost_lines(array['32020000-0000-0000-0000-0000000000d1']::uuid[], array['32020000-0000-0000-0000-000000000f01']::uuid[])), 0,
  'LIN-131 another organisation gets nothing, also when it names the project and the person');
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.labour_cost_lines()), 0, 'LIN-131 no signed-in user gets nothing');
select is((select count(*)::int from unnest(array['labour_hour_price(text,numeric,numeric,numeric)', 'labour_cost_lines(uuid[],uuid[],date,date,text[],uuid)', 'labour_cost_priced_lines(uuid)', 'labour_cost_class_lines(uuid)',
    'labour_attendance_priced_by(uuid,uuid,date)', 'labour_class_locked(uuid,text,uuid,date)', 'labour_rate_locked(uuid,uuid,text,uuid,text,date)']) f, unnest(array['anon', 'authenticated']) r
    where has_function_privilege(r, 'public.' || f, 'execute')), 0, 'LIN-132 no client role can call the pricing functions');
select is((select string_agg(proname, ',') from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ 'amount */ *([a-z]+\.|p_)(day|month)_hours'), 'labour_hour_price', 'LIN-133 no other function holds the rate formula');
select * from finish();
rollback;
