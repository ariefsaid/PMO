-- 3283_dp_cost_people_day_hour.sql — the daily cost of people paid by the day or hour (daily profit, group people_day_hour).
--   dp_people_hours reads labour_cost_lines (3202), so which hours count is decided in one place.
--   dp_cost_people adds the amounts of labour_cost_lines of people whose rate of the day is by the day or hour, of head counts, and of
--     logins without a people row. Overtime and rounding are those of people cost. p_lock_org names the organisation, because the settle
--     run has no session, and reads the lines whatever the labour money switch of work orders says.
--     The lines of a person paid by the month never add a cost. The head counts of a vendor crew are no labour cost.
--     pending_amount: submitted hours times the hourly equivalent of the day's rate, without overtime. Hours that also wait in a timesheet,
--     or that are already approved on the same project and day, count once.
--     record_count is the number of people, with the head counts.
-- Test: supabase/tests/3283_dp_cost_people_day_hour.test.sql. Rollback: rollback/3283_dp_cost_people_day_hour_down.sql.
-- drops: dp_cost_people(uuid,uuid[],date,date) | "select s.worker_id, s.valid_from, s.valid_to, s.basis, s.amount from public.dp_person_rate_segments(p_org, v_workers, v_month_from, v_month_to) s" | The same line, with the columns of the day and hour group.
-- drops: dp_cost_people(uuid,uuid[],date,date) | "select distinct on (who.person, c.day) who.person, c.day, c.month, c.is_working, c.working_days_in_month, c.is_last_working_day, s.basis, s.amount" | The same line, with the columns of the day and hour group.
-- drops: dp_cost_people(uuid,uuid[],date,date) | "select m.project_id, m.work_date, 'people_monthly'::text as group_key, m.part, m.unused, 0::numeric as pending, 1 as people, m.hours from monthly m" | The same line, with the columns of the day and hour group.
-- drops: dp_cost_people(uuid,uuid[],date,date) | "count(*) filter (where p.part is null)::integer as missing, count(p.part)::integer as priced, sum(p.people)::integer as people, sum(p.hours) as hours" | The same line, with the columns of the day and hour group.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "with who as materialized (" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "select w.id, w.profile_id from public.people w where w.org_id = p_org and w.id = any(p_workers) and w.kind = 'own'" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "), sheets as materialized (" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "select t.user_id, e.project_id, e.entry_date, e.hours" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "from public.timesheets t join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = p_org" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "where t.org_id = p_org and t.status = 'Approved' and t.user_id in (select who.profile_id from who)" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "and e.hours > 0 and e.entry_date between p_from and p_to" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "), holder as (" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "select distinct on (w.profile_id) w.profile_id, w.id from public.people w" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "where w.org_id = p_org and w.profile_id in (select who.profile_id from who)" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "order by w.profile_id, (w.archived_at is null) desc, w.archived_at desc, w.id" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | ")" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "select x.id, x.project_id, x.work_date, sum(x.hours) from (" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "select h.id, s.project_id, s.entry_date as work_date, s.hours from sheets s join holder h on h.profile_id = s.user_id join who on who.id = h.id" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "union all" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "select a.worker_id, a.project_id, a.work_date, a.hours + coalesce(a.overtime_hours, 0)" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "from public.attendance_days a join who on who.id = a.worker_id" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "where a.org_id = p_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "and a.hours + coalesce(a.overtime_hours, 0) > 0 and a.work_date between p_from and p_to" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "and not exists (select 1 from sheets s where s.user_id = who.profile_id and s.project_id = a.project_id and s.entry_date = a.work_date)) x" | The same rule is in labour_cost_lines.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "group by x.id, x.project_id, x.work_date;" | The same rule is in labour_cost_lines.
create or replace function public.dp_people_hours(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, project_id uuid, work_date date, hours numeric)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  select l.worker_id, l.project_id, l.work_date, sum(l.hours)
    from public.labour_cost_lines(p_workers => p_workers, p_from => p_from, p_to => p_to, p_sources => array['timesheet_entry', 'attendance_day'], p_lock_org => p_org) l
   where l.worker_id = any(p_workers)
   group by l.worker_id, l.project_id, l.work_date;
end $$;

create or replace function public.dp_cost_people(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_projects uuid[] := array(select p.id from public.projects p where p.org_id = p_org and p.id = any(p_projects));
  v_workers uuid[];
  v_currency text; v_zone text;
  v_month_from date := date_trunc('month', p_from::timestamp)::date;
  v_month_to date := (date_trunc('month', p_to::timestamp) + interval '1 month - 1 day')::date;
begin
  select o.default_currency, coalesce(o.default_timezone, 'UTC') into v_currency, v_zone from public.organizations o where o.id = p_org;
  -- Who can cost these projects something: a record or a home project here, with every people row of the same login.
  v_workers := array(
    with hit as materialized (
      select a.worker_id as id from public.attendance_days a
       where a.org_id = p_org and a.project_id = any(v_projects) and a.status = 'present' and a.work_date between p_from and p_to
      union
      select w.id from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id and t.org_id = p_org
        join public.people w on w.profile_id = t.user_id and w.org_id = p_org
       where e.org_id = p_org and e.project_id = any(v_projects) and e.entry_date between p_from and p_to and t.status in ('Submitted', 'Approved')
      union
      select h.worker_id from public.people_home_projects h where h.org_id = p_org and h.project_id = any(v_projects) and h.starts_on <= p_to
    )
    select hit.id from hit
    union
    select o.id from hit join public.people w on w.id = hit.id join public.people o on o.profile_id = w.profile_id and o.org_id = p_org);      -- mut:dpp_siblings

  return query
  with who as materialized (
    select w.id, coalesce(w.profile_id, w.id) as person, (w.archived_at at time zone v_zone)::date as ends_before
      from public.people w where w.org_id = p_org and w.id = any(v_workers) and w.kind = 'own'
  ), cal as materialized (
    select c.day, c.is_working, c.working_days_in_month, c.is_last_working_day, date_trunc('month', c.day::timestamp) as month
      from public.org_working_days(p_org, v_month_from, v_month_to) c
  ), segments as materialized (
    select s.worker_id, s.valid_from, s.valid_to, s.basis, s.amount, s.day_hours from public.dp_person_rate_segments(p_org, v_workers, v_month_from, v_month_to) s
  ), rated as materialized (
    -- one rate for each person and day of the whole months, so that the remainder does not depend on the period
    select distinct on (who.person, c.day) who.person, c.day, c.month, c.is_working, c.working_days_in_month, c.is_last_working_day, s.basis, s.amount, s.day_hours
      from who
      join segments s on s.worker_id = who.id
      join cal c on c.day between s.valid_from and s.valid_to and (who.ends_before is null or c.day < who.ends_before)
     order by who.person, c.day, who.ends_before, who.id
  ), whole as (
    -- the months in which one monthly amount covers every working day
    select r.person, r.month from rated r where r.is_working and r.basis = 'monthly'
     group by r.person, r.month having count(*) = max(r.working_days_in_month) and min(r.amount) = max(r.amount)                            -- mut:dpp_whole
  ), days as materialized (
    select p.person, p.work_date, p.home_project_id, p.projects, p.hours, r.basis, c.is_working,
           case r.basis when 'hourly' then r.amount when 'daily' then r.amount / r.day_hours end as hourly,
           case when r.basis = 'monthly' then public.dp_month_part(r.amount, c.working_days_in_month, c.is_last_working_day, w.person is not null) end as daily
      from public.dp_people_places(p_org, v_workers, p_from, p_to) p
      join cal c on c.day = p.work_date
      left join rated r on r.person = p.person and r.day = p.work_date
      left join whole w on w.person = p.person and w.month = c.month
  ), monthly as (
    select d.person, d.work_date, x.project_id, x.hours, x.part, 0::numeric as unused
      from days d cross join lateral unnest(d.projects, d.hours, public.dp_split_amount(d.daily, d.hours)) x(project_id, hours, part)
     where d.is_working and (d.basis is null or d.basis = 'monthly') and d.projects && v_projects                                          -- mut:dpp_working
    union all
    select d.person, d.work_date, d.home_project_id, 0, d.daily, d.daily
      from days d where d.is_working and (d.basis is null or d.basis = 'monthly') and d.projects is null and d.home_project_id = any(v_projects)
  ), day_lines as (
    -- Each approved line with the amount that people cost gives it, whatever the labour money switch says. A line of a person paid by the
    -- month is left out, because the monthly part is that cost. So is a line without a rate on a working day: it is missing there already.
    select l.project_id, l.work_date, case when l.source <> 'headcount_day' then coalesce(l.profile_id, l.worker_id) end as person,
           h.head_count, l.amount, l.hours
      from public.labour_cost_lines(p_projects => v_projects, p_from => p_from, p_to => p_to, p_lock_org => p_org) l                       -- mut:dpd_switch
      left join public.headcount_days h on h.id = l.record_id and l.source = 'headcount_day'
      left join public.crews k on k.id = h.crew_id
      left join days d on d.person = coalesce(l.profile_id, l.worker_id) and d.work_date = l.work_date
     where k.kind is distinct from 'vendor'                                                                                               -- mut:dpd_vendor_crew
       and (l.worker_id is null                                           -- a head count, or a login without a people row
            or d.basis in ('daily', 'hourly')                                                                                             -- mut:dpd_basis
            or (d.person is not null and d.basis is null and not d.is_working))                                                           -- mut:dpd_no_rate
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
    select m.project_id, m.work_date, 'people_monthly'::text as group_key, m.person, 0 as heads, m.part, m.unused, 0::numeric as pending, m.part is null as missing, m.hours from monthly m
    union all
    select l.project_id, l.work_date, 'people_day_hour', l.person, coalesce(l.head_count, 0), l.amount, 0, 0, l.amount is null, coalesce(l.hours, 0) from day_lines l
    union all
    select w.project_id, w.work_date, 'people_day_hour', null, 0, null, 0, w.pending, false, 0 from waiting w
  )
  select t.project_id, t.work_date, t.group_key,
          case when t.home_currency then t.amount else 0 end, case when t.home_currency then t.unused else 0 end, 0::numeric,
          case when t.home_currency then t.pending else 0 end, t.missing, case when t.home_currency then 0 else t.priced end,
          case when t.home_currency or t.priced = 0 then '{}'::jsonb else jsonb_build_object(v_currency, t.amount) end, t.people, t.hours, false
    from (select p.project_id, p.work_date, p.group_key, j.currency is not distinct from v_currency as home_currency,                      -- mut:dpp_currency
                 coalesce(sum(p.part), 0) as amount, coalesce(sum(p.unused), 0) as unused, sum(p.pending) as pending,
                 count(*) filter (where p.missing)::integer as missing, count(p.part)::integer as priced, (count(distinct p.person) + sum(p.heads))::integer as people, sum(p.hours) as hours
            from parts p join public.projects j on j.id = p.project_id
           where p.project_id = any(v_projects)
           group by p.project_id, p.work_date, p.group_key, j.currency) t;
end $$;
