-- 3281_dp_person_rate_segments_and_hours.sql — the rate and the approved hours of each person, as sets (daily profit).
--   dp_person_rate_segments: the rate of a person as date ranges. It decides no rate itself. It gathers the days on which a rate or a
--     class assignment that can apply starts or ends, and asks the people cost functions once for each of those days: the own rate
--     (labour_own_rate_for), then the role rate (labour_rate_for), then the class rate (labour_class_for, labour_class_rate_for).
--     Between two of those days nothing starts or ends, so the answer cannot change. A day without a rate is in no range.
--     An archived person keeps the ranges: the reader stops the cost on the archive date.
--   dp_people_hours: approved hours per person, project and day, with the rule that a timesheet wins over attendance (3076).
-- Both are internal. They name a person, so no client role may call them.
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
  ), won as materialized (
    select c.person, c.cut, x.rate_id, x.basis, x.amount, x.day_hours, x.month_hours, x.overtime_multiplier, x.source
      from cuts c join who on who.id = c.person
      left join lateral (
        select o.id as rate_id, o.basis, o.amount, o.day_hours, o.month_hours, o.overtime_multiplier, 'own'::text as source, 1 as sort
          from public.labour_own_rate_for(p_org, who.id, who.profile_id, c.cut) o
        union all
        select o.id, o.basis, o.amount, o.day_hours, o.month_hours, o.overtime_multiplier, 'role', 2
          from public.labour_rate_for(p_org, who.profile_id, c.cut) o where who.profile_id is not null and o.subject_kind = 'role'
        union all
        select o.id, o.basis, o.amount, o.day_hours, o.month_hours, o.overtime_multiplier, 'class', 3
          from public.labour_class_for(p_org, who.id, c.cut) a cross join lateral public.labour_class_rate_for(p_org, a.class_id, c.cut) o
         order by sort limit 1) x on true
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
