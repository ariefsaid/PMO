-- 3282_dp_cost_people_fixed.sql — the daily cost of people paid by the month (daily profit, group people_monthly).
--   dp_people_places: for each person and day before the archive date, the projects with approved hours, and the home project. It holds no
--     rate. person is the login, or the people row without one, so a login with a former and a live people row is one person.
--   dp_cost_people: the monthly amount divided by the working days of the month. The projects with approved hours share the daily part by
--     hours. Without hours the home project carries it as unused capacity. Without a home project nobody carries it.
--     A person without a rate adds to missing_count on the projects that would carry them. A non-working day adds nothing.
--     Labour rates are in the currency of the organisation, so a project in another currency has its amounts left out and stated.
--     record_count is the number of people of the day, with and without hours.
-- Test: supabase/tests/3281_dp_cost_people.test.sql. Rollback: rollback/3282_dp_cost_people_fixed_down.sql.
-- drops: dp_cost_people(uuid,uuid[],date,date) | "begin return; end" | The empty contract body of 3271.

create function public.dp_people_places(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, work_date date, home_project_id uuid, projects uuid[], hours numeric[])
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare v_zone text := coalesce((select o.default_timezone from public.organizations o where o.id = p_org), 'UTC');
begin
  return query
  with who as materialized (
    select w.id, coalesce(w.profile_id, w.id) as person, (w.archived_at at time zone v_zone)::date as ends_before
      from public.people w where w.org_id = p_org and w.id = any(p_workers) and w.kind = 'own'
  ), days as materialized (
    select g.d::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g(d)
  ), present as (
    select distinct who.person, days.day from who join days on who.ends_before is null or days.day < who.ends_before                     -- mut:dpp_archive
  ), moves as (
    select who.person, h.project_id, h.starts_on, who.ends_before
      from public.people_home_projects h join who on who.id = h.worker_id
     where h.org_id = p_org and h.starts_on <= p_to
  ), home as (
    select distinct on (m.person, d.day) m.person, d.day, m.project_id
      from moves m join days d on d.day >= m.starts_on and (m.ends_before is null or d.day < m.ends_before)
     order by m.person, d.day, m.starts_on desc, m.project_id                                                                            -- mut:dpp_home_latest
  ), worked as (
    select x.person, x.work_date, array_agg(x.project_id order by x.project_id) as projects, array_agg(x.hours order by x.project_id) as hours
      from (select who.person, r.work_date, r.project_id, sum(r.hours) as hours
              from public.dp_people_hours(p_org, p_workers, p_from, p_to) r join who on who.id = r.worker_id
             group by who.person, r.work_date, r.project_id) x
     group by x.person, x.work_date
  )
  select p.person, p.day, h.project_id, w.projects, w.hours
    from present p
    left join home h on h.person = p.person and h.day = p.day
    left join worked w on w.person = p.person and w.work_date = p.day;
end $$;
comment on function public.dp_people_places(uuid, uuid[], date, date) is 'Where the day of each person goes: the projects with approved hours and the home project. It names a person and no rate. Internal.';
revoke all on function public.dp_people_places(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_people_places(uuid, uuid[], date, date) to service_role;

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
