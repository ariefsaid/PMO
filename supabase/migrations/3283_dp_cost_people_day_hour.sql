-- 3283_dp_cost_people_day_hour.sql — the daily cost of people (daily profit, groups people_monthly and people_day_hour).
--   people_monthly: the projects with approved hours share the monthly part of the day by hours. Without hours the home project carries it as
--     unused capacity. Without a home project nobody carries it. A person without a rate adds to missing_count on the projects that would
--     carry them. A non-working day adds nothing.
--   people_day_hour: the amounts of people cost (dp_people_lines, 3281) of people whose rate of the day is by the day or hour, of head counts,
--     and of logins without a people row. The head counts of a vendor crew are no labour cost.
--     pending_amount: submitted hours times the hourly equivalent of the day's rate, without overtime. Hours that also wait in a timesheet,
--     or that are already approved on the same project and day, count once. A head count that waits: its cost after the approval.
--   Labour rates are in the currency of the organisation, so a project in another currency has its amounts left out and stated.
--   record_count is the number of people of the day, with the head counts.
-- Test: supabase/tests/3281_dp_cost_people.test.sql and 3283_dp_cost_people_day_hour.test.sql. Rollback: rollback/3283_dp_cost_people_day_hour_down.sql.
-- drops: dp_cost_people(uuid,uuid[],date,date) | "begin return; end" | The empty contract body of 3271.

create or replace function public.dp_cost_people(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan
  set jit = off set work_mem = '32MB' as $$
declare
  v_projects uuid[] := array(select p.id from public.projects p where p.org_id = p_org and p.id = any(p_projects));
  v_workers uuid[] := public.dp_people_scope(p_org, v_projects, p_from, p_to);
  v_bare uuid[] := array(       -- the logins with approved hours here and without a people row
    select distinct t.user_id from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id and t.org_id = p_org
     where e.org_id = p_org and e.project_id = any(v_projects) and e.entry_date between p_from and p_to and t.status = 'Approved'
       and not exists (select 1 from public.people w where w.org_id = p_org and w.profile_id = t.user_id));
  v_heads boolean := exists (select 1 from public.headcount_days h join public.work_orders w on w.id = h.work_order_id and w.project_id = any(v_projects)
                              where h.org_id = p_org and h.approved_at is not null and h.work_date between p_from and p_to);
  v_currency text;
begin
  select o.default_currency into v_currency from public.organizations o where o.id = p_org;
  return query
  with who as materialized (
    select w.id, coalesce(w.profile_id, w.id) as person from public.people w where w.org_id = p_org and w.id = any(v_workers) and w.kind = 'own'
  ), cal as materialized (
    select c.day, c.is_working, c.is_last_working_day as is_last from public.org_working_days(p_org, p_from, p_to) c
  ), spans as materialized (
    select s.* from public.dp_person_spans(p_org, v_workers, p_from, p_to) s
  ), lines as materialized (
    select who.person, l.work_date, l.project_id, l.hours, l.amount, l.priced, l.unpriced from public.dp_people_lines(p_org, v_workers, p_from, p_to) l join who on who.id = l.worker_id
  ), worked as materialized (   -- one row for each person and day. Nearly every day has one record, so only the other days are put together by project
    select l.person, l.work_date, count(*) as n, any_value(l.project_id) as project_id, sum(l.hours) as hours, sum(l.amount) as amount, sum(l.priced)::integer as priced, sum(l.unpriced)::integer as unpriced
      from lines l group by l.person, l.work_date
  ), placed as materialized (
    select w.*, s.basis, c.is_working, case when c.is_last then s.last_part else s.day_part end as day_cost
      from worked w join spans s on s.person = w.person and w.work_date between s.from_day and s.to_day join cal c on c.day = w.work_date
  ), shared as (
    select x.person, x.work_date, array_agg(x.project_id order by x.project_id) as projects, array_agg(x.hours order by x.project_id) as hours,
           array_agg(x.amount order by x.project_id) as amounts, array_agg(x.priced order by x.project_id) as priced, array_agg(x.unpriced order by x.project_id) as unpriced
      from (select l.person, l.work_date, l.project_id, sum(l.hours) as hours, sum(l.amount) as amount, sum(l.priced)::integer as priced, sum(l.unpriced)::integer as unpriced
              from lines l join worked w on w.person = l.person and w.work_date = l.work_date and w.n > 1 group by l.person, l.work_date, l.project_id) x
     group by x.person, x.work_date
  ), here as (   -- the hours of each person, project and day, with the share of the monthly part
    select p.person, p.work_date, p.project_id, p.hours, p.amount, p.priced, p.unpriced, p.basis, p.is_working, p.day_cost as part from placed p where p.n = 1
    union all
    select p.person, p.work_date, x.project_id, x.hours, x.amount, x.priced, x.unpriced, p.basis, p.is_working, x.part
      from placed p join shared h on h.person = p.person and h.work_date = p.work_date
      cross join lateral unnest(h.projects, h.hours, h.amounts, h.priced, h.unpriced, case when cardinality(h.projects) > 1 then public.dp_split_amount(p.day_cost, h.hours) else array[p.day_cost] end) x(project_id, hours, amount, priced, unpriced, part)
     where p.n > 1 and h.projects && v_projects
  ), monthly as (
    select h.project_id, h.work_date, count(*) as people, sum(h.part) as part, 0::numeric as unused, count(h.part) as priced, count(*) - count(h.part) as missing, sum(h.hours) as hours
      from here h where h.is_working and (h.basis is null or h.basis = 'monthly') and h.project_id = any(v_projects) group by h.project_id, h.work_date       -- mut:dpp_working
    union all
    select s.home_project_id, c.day, count(*), sum(x.day_cost), sum(x.day_cost), count(x.day_cost), count(*) - count(x.day_cost), 0
      from spans s join cal c on c.is_working and c.day between s.from_day and s.to_day cross join lateral (select case when c.is_last then s.last_part else s.day_part end as day_cost) x
     where (s.basis is null or s.basis = 'monthly') and s.home_project_id = any(v_projects) and not exists (select 1 from worked w where w.person = s.person and w.work_date = c.day)
     group by s.home_project_id, c.day
  ), day_lines as (
    -- The hours of a person whose rate of the day is by the day or hour, with their amount in people cost. The hours of a person paid by the
    -- month are left out, because the monthly part is that cost. So are hours without a rate on a working day: they are missing there already.
    select h.project_id, h.work_date, count(*) as people, sum(h.amount) as amount, sum(h.hours) as hours, sum(h.priced) as priced, sum(h.unpriced) as unpriced
      from here h
     where h.project_id = any(v_projects) and (h.basis in ('daily', 'hourly') or (h.basis is null and not h.is_working)) group by h.project_id, h.work_date   -- mut:dpd_basis, mut:dpd_no_rate
    union all
    select l.project_id, l.work_date, count(distinct l.profile_id), sum(l.amount), sum(l.hours), count(l.amount), count(*) - count(l.amount)
      from public.labour_cost_lines(p_projects => v_projects, p_workers => v_bare, p_from => p_from, p_to => p_to, p_sources => array['timesheet_entry'], p_lock_org => p_org) l
     where cardinality(v_bare) > 0 group by l.project_id, l.work_date
    union all
    select l.project_id, l.work_date, h.head_count, l.amount, l.hours, (l.amount is not null)::integer, (l.amount is null)::integer
      from public.labour_cost_lines(p_projects => v_projects, p_from => p_from, p_to => p_to, p_sources => array['headcount_day'], p_lock_org => p_org) l
      join public.headcount_days h on h.id = l.record_id left join public.crews k on k.id = h.crew_id
     where v_heads and k.kind is distinct from 'vendor'                                                                                      -- mut:dpd_vendor_crew
  ), waits as materialized (
    select t.user_id as person, e.project_id, e.entry_date as work_date, e.hours, true as sheet
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id and t.org_id = p_org
     where e.org_id = p_org and e.project_id = any(v_projects) and e.entry_date between p_from and p_to and t.status = 'Submitted' and e.hours > 0
    union all
    select who.person, a.project_id, a.work_date, a.hours + coalesce(a.overtime_hours, 0), false
      from public.attendance_days a join who on who.id = a.worker_id
     where a.org_id = p_org and a.project_id = any(v_projects) and a.work_date between p_from and p_to and a.status = 'present'
       and a.submitted_at is not null and a.approved_at is null and a.timesheet_entry_id is null and a.hours + coalesce(a.overtime_hours, 0) > 0
  ), waiting as (
    -- hours of a person, project and day that are approved, or wait in a timesheet too, are the same hours
    select w.project_id, w.work_date, round(w.hours * s.hourly, 2) as pending
      from waits w join spans s on s.person = w.person and w.work_date between s.from_day and s.to_day and s.hourly is not null
     where not exists (select 1 from lines l where l.person = w.person and l.work_date = w.work_date and l.project_id = w.project_id)
       and (w.sheet or not exists (select 1 from waits s where s.sheet and s.person = w.person and s.project_id = w.project_id and s.work_date = w.work_date))  -- mut:dpd_wait_once
  ), parts as (
    select m.project_id, m.work_date, 'people_monthly'::text as group_key, m.people, m.part, m.unused, 0::numeric as pending, m.priced, m.missing, m.hours from monthly m
    union all
    select l.project_id, l.work_date, 'people_day_hour', l.people, l.amount, 0, 0, l.priced, l.unpriced, coalesce(l.hours, 0) from day_lines l
    union all
    select w.project_id, w.work_date, 'people_day_hour', 0, null, 0, w.pending, 0, 0, 0 from waiting w
    union all
    select w.project_id, h.work_date, 'people_day_hour', 0, null, 0, round(h.head_count * public.labour_hour_price(r.basis, r.amount, r.day_hours, r.month_hours) * r.day_hours, 2), 0, 0, 0
      from public.work_orders w join public.headcount_days h on h.work_order_id = w.id and h.org_id = p_org left join public.crews k on k.id = h.crew_id
      cross join lateral public.labour_class_rate_for(p_org, h.class_id, h.work_date) r
     where w.org_id = p_org and w.project_id = any(v_projects) and h.work_date between p_from and p_to and h.approved_at is null and k.kind is distinct from 'vendor'  -- mut:dpd_heads_wait
  )
  select t.project_id, t.work_date, t.group_key,
          case when t.home_currency then t.amount else 0 end, case when t.home_currency then t.unused else 0 end, 0::numeric,
          case when t.home_currency then t.pending else 0 end, t.missing, case when t.home_currency then 0 else t.priced end,
          case when t.home_currency or t.priced = 0 then '{}'::jsonb else jsonb_build_object(v_currency, t.amount) end, t.people, t.hours, false
    from (select p.project_id, p.work_date, p.group_key, j.currency is not distinct from v_currency as home_currency,                      -- mut:dpp_currency
                 coalesce(sum(p.part), 0) as amount, coalesce(sum(p.unused), 0) as unused, sum(p.pending) as pending,
                 sum(p.missing)::integer as missing, sum(p.priced)::integer as priced, sum(p.people)::integer as people, sum(p.hours) as hours
            from parts p join public.projects j on j.id = p.project_id
           where p.project_id = any(v_projects)
           group by p.project_id, p.work_date, p.group_key, j.currency) t;
end $$;
