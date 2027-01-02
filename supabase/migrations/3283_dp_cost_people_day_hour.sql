-- 3283_dp_cost_people_day_hour.sql — the daily cost of people (daily profit, groups people_monthly and people_day_hour).
--   people_monthly: the projects with approved hours share the monthly part of the day by hours. Without hours the home project carries it as
--     unused capacity. Without a home project nobody carries it. A person without a rate adds to missing_count on the projects that would
--     carry them. A non-working day adds nothing.
--   people_day_hour: the amounts of people cost (dp_people_lines, 3281) of people whose rate of the day is by the day or hour, of head counts,
--     and of logins without a people row. The head counts of a vendor crew are no labour cost.
--     pending_amount: submitted hours times the hourly equivalent of the day's rate, without overtime. Hours that also wait in a timesheet,
--     or that are already approved on the same project and day, count once.
--   Labour rates are in the currency of the organisation, so a project in another currency has its amounts left out and stated.
--   record_count is the number of people of the day, with the head counts.
-- Test: supabase/tests/3281_dp_cost_people.test.sql and 3283_dp_cost_people_day_hour.test.sql. Rollback: rollback/3283_dp_cost_people_day_hour_down.sql.
-- drops: dp_cost_people(uuid,uuid[],date,date) | "begin return; end" | The empty contract body of 3271.

create or replace function public.dp_cost_people(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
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
  ), days as materialized (
    select d.* from public.dp_person_days(p_org, v_workers, p_from, p_to) d
  ), monthly as (
    select d.person, d.work_date, x.project_id, x.hours, x.part, 0::numeric as unused
      from days d cross join lateral unnest(d.projects, d.hours, case when cardinality(d.projects) > 1 then public.dp_split_amount(d.day_cost, d.hours) else array[d.day_cost] end) x(project_id, hours, part)
     where d.is_working and (d.basis is null or d.basis = 'monthly') and d.projects && v_projects                                          -- mut:dpp_working
    union all
    select d.person, d.work_date, d.home_project_id, 0, d.day_cost, d.day_cost
      from days d where d.is_working and (d.basis is null or d.basis = 'monthly') and d.projects is null and d.home_project_id = any(v_projects)
  ), day_lines as (
    -- The hours of a person whose rate of the day is by the day or hour, with their amount in people cost. The hours of a person paid by the
    -- month are left out, because the monthly part is that cost. So are hours without a rate on a working day: they are missing there already.
    select x.project_id, d.work_date, d.person, 0 as head_count, x.amount, x.hours, x.priced, x.unpriced
      from days d cross join lateral unnest(d.projects, d.hours, d.amounts, d.priced, d.unpriced) x(project_id, hours, amount, priced, unpriced)
     where d.projects && v_projects and (d.basis in ('daily', 'hourly') or (d.basis is null and not d.is_working))                        -- mut:dpd_basis, mut:dpd_no_rate
    union all
    select l.project_id, l.work_date, l.profile_id, 0, l.amount, l.hours, (l.amount is not null)::integer, (l.amount is null)::integer
      from public.labour_cost_lines(p_projects => v_projects, p_workers => v_bare, p_from => p_from, p_to => p_to, p_sources => array['timesheet_entry'], p_lock_org => p_org) l
     where cardinality(v_bare) > 0
    union all
    select l.project_id, l.work_date, null, h.head_count, l.amount, l.hours, (l.amount is not null)::integer, (l.amount is null)::integer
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
    select w.project_id, w.work_date, round(w.hours * d.hourly, 2) as pending
      from waits w join days d on d.person = w.person and d.work_date = w.work_date and d.hourly is not null
     where (w.project_id = any(d.projects)) is not true
       and (w.sheet or not exists (select 1 from waits s where s.sheet and s.person = w.person and s.project_id = w.project_id and s.work_date = w.work_date))  -- mut:dpd_wait_once
  ), parts as (
    select m.project_id, m.work_date, 'people_monthly'::text as group_key, m.person, 0 as heads, m.part, m.unused, 0::numeric as pending, (m.part is not null)::integer as priced, (m.part is null)::integer as missing, m.hours from monthly m
    union all
    select l.project_id, l.work_date, 'people_day_hour', l.person, l.head_count, l.amount, 0, 0, l.priced, l.unpriced, coalesce(l.hours, 0) from day_lines l
    union all
    select w.project_id, w.work_date, 'people_day_hour', null, 0, null, 0, w.pending, 0, 0, 0 from waiting w
  )
  select t.project_id, t.work_date, t.group_key,
          case when t.home_currency then t.amount else 0 end, case when t.home_currency then t.unused else 0 end, 0::numeric,
          case when t.home_currency then t.pending else 0 end, t.missing, case when t.home_currency then 0 else t.priced end,
          case when t.home_currency or t.priced = 0 then '{}'::jsonb else jsonb_build_object(v_currency, t.amount) end, t.people, t.hours, false
    from (select p.project_id, p.work_date, p.group_key, j.currency is not distinct from v_currency as home_currency,                      -- mut:dpp_currency
                 coalesce(sum(p.part), 0) as amount, coalesce(sum(p.unused), 0) as unused, sum(p.pending) as pending,
                 sum(p.missing)::integer as missing, sum(p.priced)::integer as priced, (count(distinct p.person) + sum(p.heads))::integer as people, sum(p.hours) as hours
            from parts p join public.projects j on j.id = p.project_id
           where p.project_id = any(v_projects)
           group by p.project_id, p.work_date, p.group_key, j.currency) t;
end $$;
