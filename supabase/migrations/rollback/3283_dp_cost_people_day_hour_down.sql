-- Rollback of 3283: dp_people_hours gets the body of 3281 back and dp_cost_people the body of 3282. No table changed.
create or replace function public.dp_people_hours(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, project_id uuid, work_date date, hours numeric)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  with who as materialized (
    select w.id, w.profile_id from public.people w where w.org_id = p_org and w.id = any(p_workers) and w.kind = 'own'
  ), sheets as materialized (
    select t.user_id, e.project_id, e.entry_date, e.hours
      from public.timesheets t join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = p_org
     where t.org_id = p_org and t.status = 'Approved' and t.user_id in (select who.profile_id from who)
       and e.hours > 0 and e.entry_date between p_from and p_to
  ), holder as (
    -- the hours of a login belong to its live people row, else to the newest former one
    select distinct on (w.profile_id) w.profile_id, w.id from public.people w
     where w.org_id = p_org and w.profile_id in (select who.profile_id from who)
     order by w.profile_id, (w.archived_at is null) desc, w.archived_at desc, w.id
  )
  select x.id, x.project_id, x.work_date, sum(x.hours) from (
    select h.id, s.project_id, s.entry_date as work_date, s.hours from sheets s join holder h on h.profile_id = s.user_id join who on who.id = h.id
    union all
    select a.worker_id, a.project_id, a.work_date, a.hours + coalesce(a.overtime_hours, 0)
      from public.attendance_days a join who on who.id = a.worker_id
     where a.org_id = p_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0 and a.work_date between p_from and p_to
       and not exists (select 1 from sheets s where s.user_id = who.profile_id and s.project_id = a.project_id and s.entry_date = a.work_date)) x  -- mut:dpp_sheet_wins
   group by x.id, x.project_id, x.work_date;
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
    select s.worker_id, s.valid_from, s.valid_to, s.basis, s.amount from public.dp_person_rate_segments(p_org, v_workers, v_month_from, v_month_to) s
  ), rated as materialized (
    -- one rate for each person and day of the whole months, so that the remainder does not depend on the period
    select distinct on (who.person, c.day) who.person, c.day, c.month, c.is_working, c.working_days_in_month, c.is_last_working_day, s.basis, s.amount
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
  ), parts as (
    select m.project_id, m.work_date, 'people_monthly'::text as group_key, m.part, m.unused, 0::numeric as pending, 1 as people, m.hours from monthly m
  )
  select t.project_id, t.work_date, t.group_key,
          case when t.home_currency then t.amount else 0 end, case when t.home_currency then t.unused else 0 end, 0::numeric,
          case when t.home_currency then t.pending else 0 end, t.missing, case when t.home_currency then 0 else t.priced end,
          case when t.home_currency or t.priced = 0 then '{}'::jsonb else jsonb_build_object(v_currency, t.amount) end, t.people, t.hours, false
    from (select p.project_id, p.work_date, p.group_key, j.currency is not distinct from v_currency as home_currency,                      -- mut:dpp_currency
                 coalesce(sum(p.part), 0) as amount, coalesce(sum(p.unused), 0) as unused, sum(p.pending) as pending,
                 count(*) filter (where p.part is null)::integer as missing, count(p.part)::integer as priced, sum(p.people)::integer as people, sum(p.hours) as hours
            from parts p join public.projects j on j.id = p.project_id
           where p.project_id = any(v_projects)
           group by p.project_id, p.work_date, p.group_key, j.currency) t;
end $$;
