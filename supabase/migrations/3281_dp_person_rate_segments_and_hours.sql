-- 3281_dp_person_rate_segments_and_hours.sql — the rate and the approved hours of each person, as sets (daily profit).
--   dp_person_rate_segments: the rate of a person as date ranges. It decides no rate itself. It gathers the days on which a rate or a
--     class assignment that can apply starts or ends, and asks the people cost functions for each of those days: the own rate
--     (labour_own_rate_persons, the own rates of all people at once), then the role rate (labour_rate_for), then the class rate
--     (labour_class_for, labour_class_rate_for). The next one is asked only for a day on which the one before found nothing.
--     Between two of those days nothing starts or ends, so the answer cannot change. A day without a rate is in no range.
--     An archived person keeps the ranges: the reader stops the cost on the archive date.
--   dp_people_lines: the approved hours of each person, project and day, record by record, with the amount of people cost. It reads labour_cost_lines (3202), so
--     which hours count, overtime and rounding are decided in one place. p_lock_org names the organisation, because the settle run has no
--     session, and reads the lines whatever the labour money switch of work orders says.
--   dp_people_hours: the hours of each person, project and day without an amount.
-- All are internal. They name a person, so no client role may call them.
-- Test: supabase/tests/3281_dp_cost_people.test.sql. Rollback: rollback/3281_dp_person_rate_segments_and_hours_down.sql.
-- drops: dp_person_rate_segments(uuid,uuid[],date,date) | "begin return; end" | The empty contract body of 3271.
-- drops: dp_people_hours(uuid,uuid[],date,date) | "begin return; end" | The empty contract body of 3271.

create or replace function public.dp_person_rate_segments(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, valid_from date, valid_to date, basis text, amount numeric, day_hours numeric, month_hours numeric,
                 overtime_multiplier numeric, source text)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  with who as materialized (
    select w.id, w.profile_id, pr.role::text as role_key
      from public.people w left join public.profiles pr on pr.id = w.profile_id and pr.org_id = p_org
     where w.org_id = p_org and w.id = any(p_workers)
  ), held as materialized (
    select a.worker_id, a.class_id, a.effective_from, a.effective_to
      from public.labour_class_assignments a join who on who.id = a.worker_id
     where a.org_id = p_org and a.archived_at is null
  ), subjects as (
    -- every key under which a rate can apply to the person: each people row of the login, the login, the role and the classes
    select who.id as person, 'person'::text as kind, who.id as worker_id, null::uuid as login, null::text as role_key, null::uuid as class_id from who
    union all select who.id, 'person', o.id, null, null, null from who join public.people o on o.profile_id = who.profile_id and o.id <> who.id and o.org_id = p_org
    union all select who.id, 'person', null, who.profile_id, null, null from who where who.profile_id is not null
    union all select who.id, 'role', null, null, who.role_key, null from who where who.role_key is not null
    union all select distinct held.worker_id, 'class', null::uuid, null::uuid, null::text, held.class_id from held                          -- mut:dpp_cuts_class
  ), rates as materialized (
    select r.id, r.subject_kind, r.worker_id, r.person_id, r.role_key, r.class_id, r.effective_from, r.effective_to
      from public.labour_cost_rates r where r.org_id = p_org and r.archived_at is null
  ), spans as (
    select s.person, r.effective_from, r.effective_to from subjects s join rates r on r.subject_kind = 'person' and r.worker_id = s.worker_id where s.kind = 'person'
    union all select s.person, r.effective_from, r.effective_to from subjects s join rates r on r.subject_kind = 'person' and r.person_id = s.login where s.kind = 'person'
    union all select s.person, r.effective_from, r.effective_to from subjects s join rates r on r.subject_kind = 'role' and r.role_key = s.role_key where s.kind = 'role'
    union all select s.person, r.effective_from, r.effective_to from subjects s join rates r on r.subject_kind = 'class' and r.class_id = s.class_id where s.kind = 'class'
    union all select held.worker_id, held.effective_from, held.effective_to from held
  ), cuts as (
    select distinct c.person, c.cut from (
      select who.id as person, p_from as cut from who
      union all select spans.person, spans.effective_from from spans
      union all select spans.person, spans.effective_to + 1 from spans where spans.effective_to < p_to) c
     where c.cut between p_from and p_to
  ), own as materialized (
    -- labour_own_rate_for for all the days at once: the lowest rank, then the newest start
    select distinct on (c.person, c.cut) c.person, c.cut, o.rate_id
      from cuts c join public.labour_own_rate_persons(p_org) o
        on o.person = c.person and o.effective_from <= c.cut and (o.effective_to is null or o.effective_to >= c.cut)
     order by c.person, c.cut, o.rank, o.effective_from desc, o.rate_id
  ), classed as materialized (
    select c.person, c.cut, a.class_id
      from cuts c left join own o on o.person = c.person and o.cut = c.cut cross join lateral public.labour_class_for(p_org, c.person, c.cut) a
     where o.rate_id is null and c.person in (select held.worker_id from held)
  ), class_rates as materialized (   -- asked once for each class and day, not once for each person
    select k.class_id, k.cut, r.id from (select distinct d.class_id, d.cut from classed d) k cross join lateral public.labour_class_rate_for(p_org, k.class_id, k.cut) r
  ), found as materialized (
    select c.person, c.cut, coalesce(o.rate_id, y.id, z.id) as rate_id, case when o.rate_id is not null then 'own' when y.id is not null then 'role' when z.id is not null then 'class' end as source
      from cuts c join who on who.id = c.person
      left join own o on o.person = c.person and o.cut = c.cut
      left join lateral (select r.id from public.labour_rate_for(p_org, who.profile_id, c.cut) r
                          where o.rate_id is null and who.profile_id is not null and r.subject_kind = 'role' offset 0) y on true
      left join classed d on d.person = c.person and d.cut = c.cut
      left join class_rates z on z.class_id = d.class_id and z.cut = d.cut
  ), won as materialized (
    select f.person, f.cut, f.rate_id, r.basis, r.amount, r.day_hours, r.month_hours, r.overtime_multiplier, f.source
      from found f left join public.labour_cost_rates r on r.id = f.rate_id
  ), runs as (
    -- neighbours with the same rate are one range
    select m.*, sum(case when m.same then 0 else 1 end) over (partition by m.person order by m.cut) as run
      from (select won.*, won.rate_id is not distinct from lag(won.rate_id) over w and lag(won.cut) over w is not null as same,
                   coalesce(lead(won.cut) over w - 1, p_to) as until
              from won window w as (partition by won.person order by won.cut)) m
  )
  select r.person, min(r.cut), max(r.until), r.basis, r.amount, r.day_hours, r.month_hours, r.overtime_multiplier, r.source
    from runs r where r.rate_id is not null
   group by r.person, r.run, r.rate_id, r.basis, r.amount, r.day_hours, r.month_hours, r.overtime_multiplier, r.source;
end $$;

-- One row for each record. amount is null without a rate, and then unpriced is 1, else priced is 1.
create function public.dp_people_lines(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, project_id uuid, work_date date, hours numeric, amount numeric, priced integer, unpriced integer)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  select l.worker_id, l.project_id, l.work_date, l.hours, l.amount, (l.amount is not null)::integer, (l.amount is null)::integer
    from public.labour_cost_lines(p_workers => p_workers, p_from => p_from, p_to => p_to, p_sources => array['timesheet_entry', 'attendance_day'], p_lock_org => p_org) l  -- mut:dpd_switch
   where l.worker_id = any(p_workers);
end $$;
comment on function public.dp_people_lines(uuid, uuid[], date, date) is 'The approved hours of each person, project and day with their amount in people cost. It names a person and an amount. Internal.';
revoke all on function public.dp_people_lines(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_people_lines(uuid, uuid[], date, date) to service_role;

create or replace function public.dp_people_hours(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, project_id uuid, work_date date, hours numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query select l.worker_id, l.project_id, l.work_date, sum(l.hours) from public.dp_people_lines(p_org, p_workers, p_from, p_to) l group by 1, 2, 3;
end $$;
