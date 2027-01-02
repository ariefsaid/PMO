-- 3282_dp_cost_people_fixed.sql — the place and the rate of each person on each day (daily profit). The monthly part of a day is here.
--   dp_people_homes: the home project of each person on each day before the archive date. It reads no hours and no rate. person is the login,
--     or the people row without one, so a login with a former and a live people row is one person.
--   dp_people_places: those days with the projects with approved hours.
--     amounts, priced and unpriced are those of dp_people_lines (3281), in the order of projects.
--   dp_person_rows: the people row that stands for a person: the live row first, else the newest former one. Every list of people uses it.
--   dp_people_scope: who can cost a project something.
--   dp_person_days: the places with the rate of the day. A monthly amount is divided by the working days of the month.
-- All are internal. Each names a person, so no client role may call them.
-- Test: supabase/tests/3281_dp_cost_people.test.sql. Rollback: rollback/3282_dp_cost_people_fixed_down.sql.

create function public.dp_people_homes(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, work_date date, home_project_id uuid)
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
  )
  select p.person, p.day, h.project_id from present p left join home h on h.person = p.person and h.day = p.day;
end $$;
comment on function public.dp_people_homes(uuid, uuid[], date, date) is 'The home project of each person on each day before the archive date. Internal.';

create function public.dp_people_places(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, work_date date, home_project_id uuid, projects uuid[], hours numeric[], amounts numeric[], priced integer[], unpriced integer[])
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  with worked as (
    select x.person, x.work_date, array_agg(x.project_id order by x.project_id) as projects, array_agg(x.hours order by x.project_id) as hours,
           array_agg(x.amount order by x.project_id) as amounts, array_agg(x.priced order by x.project_id) as priced, array_agg(x.unpriced order by x.project_id) as unpriced
      from (select coalesce(w.profile_id, w.id) as person, r.work_date, r.project_id, sum(r.hours) as hours, sum(r.amount) as amount, sum(r.priced)::integer as priced, sum(r.unpriced)::integer as unpriced
              from public.dp_people_lines(p_org, p_workers, p_from, p_to) r join public.people w on w.id = r.worker_id and w.org_id = p_org and w.kind = 'own'
             group by coalesce(w.profile_id, w.id), r.work_date, r.project_id) x
     group by x.person, x.work_date
  )
  select h.person, h.work_date, h.home_project_id, w.projects, w.hours, w.amounts, w.priced, w.unpriced
    from public.dp_people_homes(p_org, p_workers, p_from, p_to) h left join worked w on w.person = h.person and w.work_date = h.work_date;
end $$;
comment on function public.dp_people_places(uuid, uuid[], date, date) is 'Where the day of each person goes: the projects with approved hours and the home project. It names a person and an amount. Internal.';
revoke all on function public.dp_people_homes(uuid, uuid[], date, date), public.dp_people_places(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_people_homes(uuid, uuid[], date, date), public.dp_people_places(uuid, uuid[], date, date) to service_role;

create function public.dp_person_rows(p_org uuid) returns table (person uuid, worker_id uuid, name text, code text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct on (coalesce(w.profile_id, w.id)) coalesce(w.profile_id, w.id), w.id, w.name, w.code
    from public.people w where w.org_id = p_org and w.kind = 'own'
   order by coalesce(w.profile_id, w.id), (w.archived_at is null) desc, w.archived_at desc, w.id
$$;
comment on function public.dp_person_rows(uuid) is 'The people row that stands for each own person, who is a login or a people row without one. It names a person. Internal.';
revoke all on function public.dp_person_rows(uuid) from public, anon, authenticated;
grant execute on function public.dp_person_rows(uuid) to service_role;

-- Who can cost these projects something in the period: a record or a home project here, with every people row of the same login.
create function public.dp_people_scope(p_org uuid, p_projects uuid[], p_from date, p_to date) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_logins uuid[] := array(
    select distinct t.user_id from public.timesheets t join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = p_org
     where t.org_id = p_org and t.status in ('Submitted', 'Approved')
       and e.project_id = any(p_projects) and e.entry_date between p_from and p_to);
begin
  return array(
    with hit as materialized (
      select a.worker_id as id from public.attendance_days a
       where a.org_id = p_org and a.project_id = any(p_projects) and a.status = 'present' and a.work_date between p_from and p_to
      union
      select w.id from public.people w where w.org_id = p_org and w.profile_id = any(v_logins)
      union
      select h.worker_id from public.people_home_projects h where h.org_id = p_org and h.project_id = any(p_projects) and h.starts_on <= p_to
    )
    select hit.id from hit
    union
    select o.id from hit join public.people w on w.id = hit.id join public.people o on o.profile_id = w.profile_id and o.org_id = p_org);      -- mut:dpp_siblings
end $$;

-- The days of dp_people_places with the rate of the day: hourly is the price of one normal hour of a person paid by the day or hour, and
-- day_cost is the part of the monthly amount that the day carries. basis null: no rate. A person is a login, or a people row without one.
-- The cost, the records of a day, the unused people and the left-out list read it, so the rate of a day has one definition.
create function public.dp_person_days(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, work_date date, is_working boolean, home_project_id uuid, projects uuid[], hours numeric[], amounts numeric[],
                 priced integer[], unpriced integer[], basis text, hourly numeric, day_cost numeric)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  v_zone text := coalesce((select o.default_timezone from public.organizations o where o.id = p_org), 'UTC');
  v_month_from date := date_trunc('month', p_from::timestamp)::date;
  v_month_to date := (date_trunc('month', p_to::timestamp) + interval '1 month - 1 day')::date;
begin
  return query
  with who as materialized (
    select w.id, coalesce(w.profile_id, w.id) as person, (w.archived_at at time zone v_zone)::date as ends_before
      from public.people w where w.org_id = p_org and w.id = any(p_workers) and w.kind = 'own'
  ), cal as materialized (
    select c.day, c.is_working, c.working_days_in_month, c.is_last_working_day, date_trunc('month', c.day::timestamp) as month
      from public.org_working_days(p_org, v_month_from, v_month_to) c
  ), segments as materialized (
    select s.worker_id, s.valid_from, s.valid_to, s.basis, s.amount, s.day_hours, s.month_hours from public.dp_person_rate_segments(p_org, p_workers, v_month_from, v_month_to) s
  ), rated as materialized (
    -- one rate for each person and day of the whole months, so that the remainder does not depend on the period
    select distinct on (who.person, c.day) who.person, c.day, c.month, c.is_working, c.working_days_in_month, c.is_last_working_day, s.basis, s.amount, s.day_hours, s.month_hours
      from who
      join segments s on s.worker_id = who.id
      join cal c on c.day between s.valid_from and s.valid_to and (who.ends_before is null or c.day < who.ends_before)
     order by who.person, c.day, who.ends_before, who.id
  ), whole as (
    -- the months in which one monthly amount covers every working day
    select r.person, r.month from rated r where r.is_working and r.basis = 'monthly'
     group by r.person, r.month having count(*) = max(r.working_days_in_month) and min(r.amount) = max(r.amount)                            -- mut:dpp_whole
  ), judged as materialized (
    select r.*, w.person is not null as whole from rated r left join whole w on w.person = r.person and w.month = r.month where r.day between p_from and p_to
  ), part as materialized (   -- the part of a day is the same for everybody with the same amount, so it is computed once
    select k.*, public.dp_month_part(k.amount, k.working_days_in_month, k.is_last_working_day, k.whole) as day_cost
      from (select distinct j.amount, j.working_days_in_month, j.is_last_working_day, j.whole from judged j where j.basis = 'monthly') k
  )
  select p.person, p.work_date, c.is_working, p.home_project_id, p.projects, p.hours, p.amounts, p.priced, p.unpriced, r.basis,
         case when r.basis in ('daily', 'hourly') then public.labour_hour_price(r.basis, r.amount, r.day_hours, r.month_hours) end,
         m.day_cost
    from public.dp_people_places(p_org, p_workers, p_from, p_to) p
    join cal c on c.day = p.work_date
    left join judged r on r.person = p.person and r.day = p.work_date
    left join part m on r.basis = 'monthly' and m.amount = r.amount and m.working_days_in_month = r.working_days_in_month
     and m.is_last_working_day = r.is_last_working_day and m.whole = r.whole;
end $$;
comment on function public.dp_person_days(uuid, uuid[], date, date) is 'The place and the rate of each person on each day. It names a person and a rate. Internal.';
revoke all on function public.dp_people_scope(uuid, uuid[], date, date), public.dp_person_days(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_people_scope(uuid, uuid[], date, date), public.dp_person_days(uuid, uuid[], date, date) to service_role;
