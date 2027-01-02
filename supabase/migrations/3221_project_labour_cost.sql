-- 3221_project_labour_cost.sql — the approved labour of a project, for project cost (ADR-0120, amendment).
--   project_labour_cost_core, _scoped and the chooser project_labour_cost: the paid claims trio of 3112 for labour. Same four roles,
--   same scope, same grants. The gate labour_project_cost_from is the first thing that the core reads: without it no labour code runs
--   and no row comes back. With it every asked project has one row.
--     hours: every approved hour of the window. unpriced_hours: the part of it without a rate. A head count without a rate has no
--     day length, so it counts people times 8 hours. as_of: the last day with an hour, null when there is none.
--     amount: null only when the project has another currency than the organisation, in which the rates are kept.
--   labour_cost_lines: the same lines, rates and formula, with a faster plan. It finds the rate of a person once for each day on which
--   a rate or a class can change, not once for each day worked. It reads the people before the hours, so that the plan uses the indexes.
-- Proven by supabase/tests/3221_project_labour_cost.test.sql and, for the lines, supabase/tests/3202_labour_cost_lines.test.sql.
-- Reverse: rollback/3221_project_labour_cost_down.sql.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "with sheet_days as materialized (" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select distinct t.user_id, e.entry_date" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "), site_days as materialized (" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select distinct a.worker_id, a.work_date" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "), booked as materialized (" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "where w.id in (select d.worker_id from site_days d) and e.project_id is not null and e.entry_date is not null" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "), lines as materialized (" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "from sheet_days d" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.timesheets t on t.user_id = d.user_id and t.org_id = v_org and t.status = 'Approved'" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.timesheet_entries e on e.timesheet_id = t.id and e.entry_date = d.entry_date and e.org_id = v_org and e.hours > 0" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "from site_days d" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.attendance_days a on a.worker_id = d.worker_id and a.work_date = d.work_date" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "where a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "and a.hours + coalesce(a.overtime_hours, 0) > 0" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select distinct l.source, l.person, l.work_date from lines l" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select distinct on (d.person, d.work_date) d.person, d.work_date, a.class_id" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select distinct on (x.source, x.person, x.work_date) x.source, x.person, x.work_date, x.rate_source, r.id, r.class_id," | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select d.source, d.person, d.work_date, 'own'::text as rate_source, o.rank, o.id, o.effective_from" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select d.source, d.person, d.work_date, 'role', 5, r.id, r.effective_from" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select 'attendance_day', d.person, d.work_date, 'class', 5, r.id, r.effective_from" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select l.*, coalesce(sum(l.hours) over (partition by l.source, l.person, l.work_date" | the same lines from a faster plan: people sets, and a rate for each day on which it can change
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "left join priced r on r.source = c.source and r.person = c.person and r.work_date = c.work_date" | the same lines from a faster plan: people sets, and a rate for each day on which it can change

CREATE OR REPLACE FUNCTION public.labour_cost_lines(p_projects uuid[] DEFAULT NULL::uuid[], p_workers uuid[] DEFAULT NULL::uuid[], p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_sources text[] DEFAULT NULL::text[], p_lock_org uuid DEFAULT NULL::uuid)
 RETURNS TABLE(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, work_date date, class_id uuid, worker_id uuid, profile_id uuid, hours numeric, amount numeric, rate_id uuid, rate_source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
#variable_conflict use_column
declare
  v_org uuid := coalesce(p_lock_org, public.auth_org_id());
  v_logins uuid[];
  v_sheet_people uuid[];
  v_site_people uuid[];
begin
  if p_lock_org is null and not public.labour_cost_enabled(v_org) then return; end if;
  -- A person is their people row and their login: p_workers takes either one.
  if p_workers is not null then
    v_logins := p_workers || array(select w.profile_id from public.people w where w.org_id = v_org and w.id = any(p_workers) and w.profile_id is not null);
  end if;

  -- The people who have a line to price. Two reads before the main one, so that its plan knows how many people there are.
  v_sheet_people := array(
    select distinct t.user_id
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id
     where e.org_id = v_org and t.org_id = v_org and t.status = 'Approved' and e.hours > 0
       and (p_sources is null or 'timesheet_entry' = any(p_sources))
       and (p_projects is null or e.project_id = any(p_projects)) and (p_workers is null or t.user_id = any(v_logins))
       and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)
  );
  v_site_people := array(
    select distinct a.worker_id
      from public.attendance_days a
     where a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and (p_sources is null or 'attendance_day' = any(p_sources))
       and (p_projects is null or a.project_id = any(p_projects)) and (p_workers is null or a.worker_id = any(p_workers))
       and (p_from is null or a.work_date >= p_from) and (p_to is null or a.work_date <= p_to)
       and not exists (select 1 from public.people w where w.id = a.worker_id and w.kind = 'vendor')                         -- mut:vendor
  );

  return query
  with booked as materialized (
    -- A timesheet wins over attendance on one project and day.
    select w.id, e.project_id, e.entry_date
      from public.people w
      join public.timesheets t on t.user_id = w.profile_id and t.status = 'Approved' and t.org_id = v_org
      join public.timesheet_entries e on e.timesheet_id = t.id and e.hours > 0 and e.org_id = v_org
     where w.id = any(v_site_people) and e.project_id is not null and e.entry_date is not null
  ), lines as (
    -- Every project's line of a person's day, because overtime runs across projects. person = the login of a timesheet, the
    -- people row of an attendance day.
    select 'timesheet_entry'::text as source, e.id as record_id, e.project_id, e.work_order_id, e.discipline_id, e.entry_date as work_date,
           t.user_id as person, e.hours::numeric as hours
      from public.timesheets t
      join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = v_org and e.hours > 0
     where t.user_id = any(v_sheet_people) and t.org_id = v_org and t.status = 'Approved'
       and e.entry_date is not null and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)
    union all
    select 'attendance_day', a.id, a.project_id, a.work_order_id, c.discipline_id, a.work_date,
           a.worker_id, a.hours + coalesce(a.overtime_hours, 0)
      from public.attendance_days a
      left join public.crews c on c.id = a.crew_id
     where a.worker_id = any(v_site_people)
       and a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0 and (p_from is null or a.work_date >= p_from) and (p_to is null or a.work_date <= p_to)
       and (a.worker_id, a.project_id, a.work_date) not in (select b.id, b.project_id, b.entry_date from booked b)
  ), own as materialized (
    -- labour_own_rate_for, for all the days at once: the same keys in the same order.
    select k.person, k.rank, r.id, r.effective_from, r.effective_to
      from public.labour_cost_rates r
     cross join lateral (
       select r.worker_id as person, 0 as rank where r.worker_id is not null
       union all select r.person_id, 1 where r.person_id is not null
       union all select w.profile_id, case when w.archived_at is null then 2 else 3 end
                   from public.people w where w.id = r.worker_id and w.profile_id is not null
       union all select o.id, case when w.archived_at is null then 2 else 3 end
                   from public.people w join public.people o on o.profile_id = w.profile_id and o.id <> w.id where w.id = r.worker_id
       union all select o.id, 4 from public.people o where o.profile_id = r.person_id) k
     where r.org_id = v_org and r.subject_kind = 'person' and r.archived_at is null
  ), asked as materialized (
    select 'timesheet_entry'::text as source, unnest(v_sheet_people) as person union all select 'attendance_day', unnest(v_site_people)
  ), days as materialized (
    -- The price of a person's hour changes only on a day when a rate or a class assignment starts, or on the day after it
    -- ends. So the rate is looked up once for each such day, and it holds until the next one.
    select x.source, x.person, x.on_day as work_date, lead(x.on_day) over (partition by x.source, x.person order by x.on_day) as until_day
      from (
        select k.source, k.person, d.on_day
          from asked k join own o on o.person = k.person cross join lateral (values (o.effective_from), (o.effective_to + 1)) d(on_day)
        union
        select k.source, k.person, d.on_day
          from asked k join public.labour_class_assignments a on a.worker_id = k.person and a.org_id = v_org and a.archived_at is null
         cross join lateral (values (a.effective_from), (a.effective_to + 1)) d(on_day)
         where k.source = 'attendance_day'
        union
        select k.source, k.person, d.on_day
          from asked k join public.labour_cost_rates r on r.org_id = v_org and r.archived_at is null
           and r.subject_kind = case k.source when 'timesheet_entry' then 'role' else 'class' end
         cross join lateral (values (r.effective_from), (r.effective_to + 1)) d(on_day)
      ) x where x.on_day is not null
  ), classed as materialized (
    -- labour_class_for, for all the days at once: the newest class assignment in force on each day.
    select distinct on (d.person, d.work_date) d.person, d.work_date, d.until_day, a.class_id
      from days d
      join public.labour_class_assignments a on a.worker_id = d.person and a.org_id = v_org and a.archived_at is null
       and a.effective_from <= d.work_date and (a.effective_to is null or a.effective_to >= d.work_date)
     where d.source = 'attendance_day'
     order by d.person, d.work_date, a.effective_from desc
  ), priced as materialized (
    -- One rate for each person's day: the own rate, else the role rate (timesheet) or the class rate (attendance).
    select distinct on (x.source, x.person, x.work_date) x.source, x.person, x.work_date, x.until_day, x.rate_source, r.id, r.class_id,
           case r.basis when 'hourly' then r.amount when 'daily' then r.amount / r.day_hours else r.amount / r.month_hours end as hourly,
           r.overtime_multiplier, r.day_hours
      from (
        select d.source, d.person, d.work_date, d.until_day, 'own'::text as rate_source, o.rank, o.id, o.effective_from                 -- mut:own_first
          from days d join own o on o.person = d.person and o.effective_from <= d.work_date and (o.effective_to is null or o.effective_to >= d.work_date)
        union all
        select d.source, d.person, d.work_date, d.until_day, 'role', 5, r.id, r.effective_from
          from days d join public.profiles p on p.id = d.person and p.org_id = v_org
          join public.labour_cost_rates r on r.org_id = v_org and r.subject_kind = 'role' and r.role_key = p.role::text and r.archived_at is null
           and r.effective_from <= d.work_date and (r.effective_to is null or r.effective_to >= d.work_date)
         where d.source = 'timesheet_entry'
        union all
        select 'attendance_day', d.person, d.work_date, d.until_day, 'class', 5, r.id, r.effective_from
          from classed d
          join public.labour_cost_rates r on r.org_id = v_org and r.subject_kind = 'class' and r.class_id = d.class_id and r.archived_at is null
           and r.effective_from <= d.work_date and (r.effective_to is null or r.effective_to >= d.work_date)
      ) x join public.labour_cost_rates r on r.id = x.id
     order by x.source, x.person, x.work_date, x.rank, x.effective_from desc, x.id
  ), cum as (
    select l.*, coalesce(sum(l.hours) over (partition by l.person, l.work_date, l.source
             order by l.project_id, l.record_id rows between unbounded preceding and 1 preceding), 0) as prior
      from lines l
  )
  select c.source, c.record_id, c.project_id, c.work_order_id, c.discipline_id, c.work_date, r.class_id,
         case when c.source = 'attendance_day' then c.person else w.id end,
         case when c.source = 'timesheet_entry' then c.person else w.profile_id end, c.hours,
         round(r.hourly * (g.regular + (c.hours - g.regular) * r.overtime_multiplier), 2), r.id, r.rate_source
    from cum c
    left join priced r on r.source = c.source and r.person = c.person and r.work_date <= c.work_date and (r.until_day is null or r.until_day > c.work_date)
   cross join lateral (select greatest(0, least(c.hours, r.day_hours - c.prior)) as regular) g
    left join (select distinct on (k.person) k.person, k.id, k.profile_id from (
                 select p.id as person, p.id, p.profile_id, p.archived_at from public.people p where p.org_id = v_org
                 union all select p.profile_id, p.id, p.profile_id, p.archived_at from public.people p where p.org_id = v_org and p.profile_id is not null) k
                order by k.person, (k.archived_at is null) desc, k.archived_at desc, k.id) w on w.person = c.person
   where p_projects is null or c.project_id = any(p_projects)
  union all
  -- 1722: approved head-count lines (docs/specs/guard-headcount.spec.md FR-HC-005), at count x the daily equivalent of the class
  -- rate of the date, no overtime. Hours are PERSON-HOURS (count x the rate's day length). No person. No hours without a rate.
  select 'headcount_day', h.id, w.project_id, h.work_order_id, c.discipline_id, h.work_date, r.class_id, null, null, h.head_count * r.day_hours,
         round(h.head_count * case r.basis when 'daily' then r.amount when 'hourly' then r.amount * r.day_hours
                                           else r.amount / r.month_hours * r.day_hours end, 2), r.id, case when r.id is not null then 'class' end
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id
    left join public.crews c on c.id = h.crew_id
    left join lateral public.labour_class_rate_for(v_org, h.class_id, h.work_date) r on true
   where h.org_id = v_org and h.approved_at is not null and c.kind is distinct from 'vendor' and p_workers is null and (p_sources is null or 'headcount_day' = any(p_sources))
     and (p_projects is null or w.project_id = any(p_projects))
     and (p_from is null or h.work_date >= p_from) and (p_to is null or h.work_date <= p_to);
end $function$;

create function public.project_labour_cost_core(p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, category public.budget_category, amount numeric, hours numeric, unpriced_hours numeric,
               as_of timestamptz, count_from date)
language plpgsql stable set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_org uuid := public.auth_org_id();
  v_from date := public.labour_project_cost_from(v_org);
begin
  if v_from is null then return; end if;                                                                                 -- mut:labour_gate
  return query
  select p.id, 'Labor'::public.budget_category,
         case when p.currency is distinct from o.default_currency and count(l.record_id) > 0 then null::numeric          -- mut:labour_currency
              else coalesce(sum(l.amount), 0) end,
         coalesce(sum(u.hours), 0), coalesce(sum(u.hours) filter (where l.amount is null), 0),
         max(l.work_date)::timestamp at time zone 'UTC', v_from
    from public.projects p
    join public.organizations o on o.id = p.org_id
    left join public.labour_cost_lines(p_projects => p_projects, p_from => greatest(p_from, v_from), p_to => p_to) l on l.project_id = p.id   -- mut:labour_window
    left join public.headcount_days h on l.source = 'headcount_day' and l.hours is null and h.id = l.record_id
   cross join lateral (select coalesce(l.hours, h.head_count * 8) as hours) u
   where p.org_id = v_org and p.id = any (p_projects)
   group by p.id, p.currency, o.default_currency;
end $$;

create function public.project_labour_cost_scoped(p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, category public.budget_category, amount numeric, hours numeric, unpriced_hours numeric,
               as_of timestamptz, count_from date)
language sql stable security definer set search_path = public, pg_temp as $$
  select k.* from public.project_labour_cost_core(
           array(select x.id from unnest(p_projects) as x(id) where public.project_money_in_scope(x.id)), p_from, p_to) k   -- mut:labour_scope
   where public.assert_not_light() and (select public.is_active_member())
     and coalesce((select public.auth_role()) in ('Admin', 'Executive', 'Finance', 'Project Manager'), false)   -- mut:labour_role
     -- the gate again, so that an organisation that does not count labour pays for no scope check of its projects
     and (select public.labour_project_cost_from((select public.auth_org_id()))) is not null
$$;

create function public.project_labour_cost(p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, category public.budget_category, amount numeric, hours numeric, unpriced_hours numeric,
               as_of timestamptz, count_from date)
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if public.money_read_is_internal() then
    return query select * from public.project_labour_cost_core(p_projects, p_from, p_to);
  else
    return query select * from public.project_labour_cost_scoped(p_projects, p_from, p_to);
  end if;
end $$;

revoke all on function public.project_labour_cost_core(uuid[], date, date) from public, anon, authenticated;
revoke all on function public.project_labour_cost_scoped(uuid[], date, date), public.project_labour_cost(uuid[], date, date) from public, anon;
grant execute on function public.project_labour_cost_core(uuid[], date, date) to service_role;
grant execute on function public.project_labour_cost_scoped(uuid[], date, date), public.project_labour_cost(uuid[], date, date) to authenticated, service_role;
