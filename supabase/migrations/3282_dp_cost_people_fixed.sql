-- 3282_dp_cost_people_fixed.sql — the place and the rate of each person on each day (daily profit). The monthly part of a day is here.
-- A home project and a rate hold for many days, so both are found once for each range of days on which nothing changes, never once for each day.
--   dp_people_homes: the home project of each person as date ranges, before the archive date. It reads no hours and no rate. person is the login,
--     or the people row without one, so a login with a former and a live people row is one person.
--   dp_person_spans: those ranges with the rate. day_part is the part of a monthly amount that a working day carries, and last_part is the part
--     of the last working day of the month. hourly is the price of one normal hour of a person paid by the day or hour. basis null: no rate. source: own, role
--     or class, because people cost prices a timesheet without the class rate and attendance without the role rate.
--   dp_people_worked: the projects with approved hours of each person and day, in the order of projects. amounts, priced and unpriced are those
--     of dp_people_lines (3281).
--   dp_people_places: each day of each person with the home project and the projects with approved hours.
--   dp_person_rows: the people row that stands for a person: the live row first, else the newest former one. Every list of people uses it.
--   dp_people_scope: who can cost a project something.
--   dp_person_days: the days of dp_person_spans with the projects with approved hours.
-- All are internal. Each names a person, so no client role may call them.
-- Test: supabase/tests/3281_dp_cost_people.test.sql and 3307_daily_profit_speed.test.sql. Rollback: rollback/3282_dp_cost_people_fixed_down.sql.

create function public.dp_people_homes(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, from_day date, to_day date, home_project_id uuid)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare v_zone text := coalesce((select o.default_timezone from public.organizations o where o.id = p_org), 'UTC');
begin
  return query
  with who as materialized (
    select w.id, coalesce(w.profile_id, w.id) as person, (w.archived_at at time zone v_zone)::date as ends_before
      from public.people w where w.org_id = p_org and w.id = any(p_workers) and w.kind = 'own'
  ), moves as materialized (
    select who.person, h.project_id, h.starts_on, who.ends_before
      from public.people_home_projects h join who on who.id = h.worker_id
     where h.org_id = p_org and h.starts_on <= p_to
  ), cuts as (   -- the days on which a home project starts or a people row ends
    select who.person, p_from as day from who
    union select m.person, m.starts_on from moves m where m.starts_on > p_from
    union select who.person, who.ends_before from who where who.ends_before > p_from and who.ends_before <= p_to
  ), ranges as materialized (
    select c.person, c.day as from_day, coalesce(lead(c.day) over (partition by c.person order by c.day) - 1, p_to) as to_day from cuts c where p_from <= p_to
  ), home as (
    select distinct on (r.person, r.from_day) r.person, r.from_day, m.project_id
      from ranges r join moves m on m.person = r.person and m.starts_on <= r.from_day and (m.ends_before is null or r.from_day < m.ends_before)
     order by r.person, r.from_day, m.starts_on desc, m.project_id                                                                       -- mut:dpp_home_latest
  ), present as (select who.person, max(coalesce(who.ends_before, 'infinity'::date)) as gone_on from who group by who.person)
  select r.person, r.from_day, r.to_day, h.project_id
    from ranges r join present p on p.person = r.person and r.from_day < p.gone_on                                                       -- mut:dpp_archive
    left join home h on h.person = r.person and h.from_day = r.from_day;
end $$;
comment on function public.dp_people_homes(uuid, uuid[], date, date) is 'The home project of each person as date ranges before the archive date. Internal.';

create function public.dp_people_worked(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, work_date date, projects uuid[], hours numeric[], amounts numeric[], priced integer[], unpriced integer[])
  language sql stable as $$
  select x.person, x.work_date, array_agg(x.project_id order by x.project_id), array_agg(x.hours order by x.project_id),
         array_agg(x.amount order by x.project_id), array_agg(x.priced order by x.project_id), array_agg(x.unpriced order by x.project_id)
    from (select coalesce(w.profile_id, w.id) as person, r.work_date, r.project_id, sum(r.hours) as hours, sum(r.amount) as amount, sum(r.priced)::integer as priced, sum(r.unpriced)::integer as unpriced
            from public.dp_people_lines(p_org, p_workers, p_from, p_to) r join public.people w on w.id = r.worker_id and w.org_id = p_org and w.kind = 'own'
           group by coalesce(w.profile_id, w.id), r.work_date, r.project_id) x
   group by x.person, x.work_date
$$;
comment on function public.dp_people_worked(uuid, uuid[], date, date) is 'The projects with approved hours of each person and day. It names a person and an amount. Internal.';

create function public.dp_people_places(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, work_date date, home_project_id uuid, projects uuid[], hours numeric[], amounts numeric[], priced integer[], unpriced integer[])
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  select h.person, g.d::date, h.home_project_id, w.projects, w.hours, w.amounts, w.priced, w.unpriced
    from public.dp_people_homes(p_org, p_workers, p_from, p_to) h
    cross join lateral generate_series(h.from_day::timestamp, h.to_day::timestamp, interval '1 day') g(d)
    left join public.dp_people_worked(p_org, p_workers, p_from, p_to) w on w.person = h.person and w.work_date = g.d::date;
end $$;
comment on function public.dp_people_places(uuid, uuid[], date, date) is 'Where the day of each person goes: the projects with approved hours and the home project. It names a person and an amount. Internal.';
revoke all on function public.dp_people_homes(uuid, uuid[], date, date), public.dp_people_worked(uuid, uuid[], date, date), public.dp_people_places(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_people_homes(uuid, uuid[], date, date), public.dp_people_worked(uuid, uuid[], date, date), public.dp_people_places(uuid, uuid[], date, date) to service_role;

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

-- The ranges of dp_people_homes with the rate, cut at each month, because the part of a day depends on the working days of the month.
-- The cost, the records of a day, the unused people and the left-out list read it, so the rate of a day has one definition.
create function public.dp_person_spans(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, from_day date, to_day date, home_project_id uuid, basis text, hourly numeric, day_part numeric, last_part numeric, source text)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  v_zone text := coalesce((select o.default_timezone from public.organizations o where o.id = p_org), 'UTC');
  v_month_from date := date_trunc('month', p_from::timestamp)::date;
  v_month_to date := (date_trunc('month', p_to::timestamp) + interval '1 month - 1 day')::date;
begin
  -- $1 v_zone, $2 p_org, $3 p_workers, $4 v_month_from, $5 v_month_to, $6 p_to, $7 p_from
  return query execute $q$
  with who as materialized (
    select w.id, coalesce(w.profile_id, w.id) as person, (w.archived_at at time zone $1)::date as ends_before
      from public.people w where w.org_id = $2 and w.id = any($3) and w.kind = 'own'
  ), cal as materialized (   -- upto: the working days from the first month up to this day
    select c.day, c.is_working, c.working_days_in_month, date_trunc('month', c.day::timestamp)::date as month, count(*) filter (where c.is_working) over (order by c.day) as upto
      from public.org_working_days($2, $4, $5) c
  ), segments as materialized (
    select who.person, who.id, who.ends_before, s.valid_from, s.valid_to, s.basis, s.amount, s.day_hours, s.month_hours, s.source
      from public.dp_person_rate_segments($2, $3, $4, $5) s join who on who.id = s.worker_id
  ), cuts as (   -- whole months, so that the remainder does not depend on the period
    select w.person, m.month as day from (select distinct who.person from who) w cross join (select distinct cal.month from cal) m
    union select s.person, s.valid_from from segments s
    union select s.person, s.valid_to + 1 from segments s where s.valid_to < $5
    union select who.person, who.ends_before from who where who.ends_before between $4 and $5
  ), ranges as materialized (
    select c.person, c.day as from_day, coalesce(lead(c.day) over (partition by c.person order by c.day) - 1, $5) as to_day from cuts c
  ), rated as (
    select distinct on (r.person, r.from_day) r.person, r.from_day, s.basis, s.amount, s.day_hours, s.month_hours, s.source
      from ranges r join segments s on s.person = r.person and r.from_day between s.valid_from and s.valid_to and (s.ends_before is null or r.from_day < s.ends_before)
     order by r.person, r.from_day, s.ends_before, s.id
  ), counted as materialized (
    select r.person, r.from_day, r.to_day, a.month, a.working_days_in_month as working_days, t.basis, t.amount, t.day_hours, t.month_hours, t.source,
           b.upto - a.upto + a.is_working::integer as worked_days
      from ranges r join cal a on a.day = r.from_day join cal b on b.day = r.to_day left join rated t on t.person = r.person and t.from_day = r.from_day
  ), whole as (
    -- the months in which one monthly amount covers every working day
    select c.person, c.month from counted c where c.worked_days > 0 and c.basis = 'monthly'
     group by c.person, c.month having sum(c.worked_days) = max(c.working_days) and min(c.amount) = max(c.amount)                          -- mut:dpp_whole
  ), judged as materialized (
    select c.*, w.person is not null as whole from counted c left join whole w on w.person = c.person and w.month = c.month where c.from_day <= $6 and c.to_day >= $7
  ), part as materialized (   -- the part of a day is the same for everybody with the same amount, so it is computed once
    select k.*, public.dp_month_part(k.amount, k.working_days, false, k.whole) as day_part, public.dp_month_part(k.amount, k.working_days, true, k.whole) as last_part
      from (select distinct j.amount, j.working_days, j.whole from judged j where j.basis = 'monthly') k
  )
  select h.person, greatest(h.from_day, j.from_day), least(h.to_day, j.to_day), h.home_project_id, j.basis,
         case when j.basis in ('daily', 'hourly') then public.labour_hour_price(j.basis, j.amount, j.day_hours, j.month_hours) end, m.day_part, m.last_part, j.source
    from public.dp_people_homes($2, $3, $7, $6) h
    join judged j on j.person = h.person and j.from_day <= h.to_day and j.to_day >= h.from_day
    left join part m on j.basis = 'monthly' and m.amount = j.amount and m.working_days = j.working_days and m.whole = j.whole
$q$ using v_zone, p_org, p_workers, v_month_from, v_month_to, p_to, p_from;
end $$;
comment on function public.dp_person_spans(uuid, uuid[], date, date) is 'The home project and the rate of each person as date ranges. It names a person and a rate. Internal.';

create function public.dp_person_days(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (person uuid, work_date date, is_working boolean, home_project_id uuid, projects uuid[], hours numeric[], amounts numeric[],
                 priced integer[], unpriced integer[], basis text, hourly numeric, day_cost numeric)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  select s.person, c.day, c.is_working, s.home_project_id, w.projects, w.hours, w.amounts, w.priced, w.unpriced, s.basis, s.hourly,
         case when c.is_last_working_day then s.last_part else s.day_part end
    from public.dp_person_spans(p_org, p_workers, p_from, p_to) s
    join public.org_working_days(p_org, p_from, p_to) c on c.day between s.from_day and s.to_day
    left join public.dp_people_worked(p_org, p_workers, p_from, p_to) w on w.person = s.person and w.work_date = c.day;
end $$;
comment on function public.dp_person_days(uuid, uuid[], date, date) is 'The place and the rate of each person on each day. It names a person and a rate. Internal.';
revoke all on function public.dp_people_scope(uuid, uuid[], date, date), public.dp_person_spans(uuid, uuid[], date, date), public.dp_person_days(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_people_scope(uuid, uuid[], date, date), public.dp_person_spans(uuid, uuid[], date, date), public.dp_person_days(uuid, uuid[], date, date) to service_role;
