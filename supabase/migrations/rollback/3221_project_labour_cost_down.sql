-- Reverse of 3221_project_labour_cost.sql: no labour cost of a project, and labour_cost_lines with its plan of before.
drop function public.project_labour_cost(uuid[], date, date);
drop function public.project_labour_cost_scoped(uuid[], date, date);
drop function public.project_labour_cost_core(uuid[], date, date);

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
begin
  if p_lock_org is null and not public.labour_cost_enabled(v_org) then return; end if;
  -- A person is their people row and their login: p_workers takes either one.
  if p_workers is not null then
    v_logins := p_workers || array(select w.profile_id from public.people w where w.org_id = v_org and w.id = any(p_workers) and w.profile_id is not null);
  end if;

  return query
  with sheet_days as materialized (
    select distinct t.user_id, e.entry_date
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id
     where e.org_id = v_org and t.org_id = v_org and t.status = 'Approved' and e.hours > 0
       and (p_sources is null or 'timesheet_entry' = any(p_sources))
       and (p_projects is null or e.project_id = any(p_projects)) and (p_workers is null or t.user_id = any(v_logins))
       and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)
  ), site_days as materialized (
    select distinct a.worker_id, a.work_date
      from public.attendance_days a
     where a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and (p_sources is null or 'attendance_day' = any(p_sources))
       and (p_projects is null or a.project_id = any(p_projects)) and (p_workers is null or a.worker_id = any(p_workers))
       and (p_from is null or a.work_date >= p_from) and (p_to is null or a.work_date <= p_to)
  ), booked as materialized (
    -- A timesheet wins over attendance on one project and day.
    select w.id, e.project_id, e.entry_date
      from public.people w
      join public.timesheets t on t.user_id = w.profile_id and t.status = 'Approved' and t.org_id = v_org
      join public.timesheet_entries e on e.timesheet_id = t.id and e.hours > 0 and e.org_id = v_org
     where w.id in (select d.worker_id from site_days d) and e.project_id is not null and e.entry_date is not null
  ), lines as materialized (
    -- Every project's line of a person's day, because overtime runs across projects. person = the login of a timesheet, the
    -- people row of an attendance day.
    select 'timesheet_entry'::text as source, e.id as record_id, e.project_id, e.work_order_id, e.discipline_id, e.entry_date as work_date,
           t.user_id as person, e.hours::numeric as hours
      from sheet_days d
      join public.timesheets t on t.user_id = d.user_id and t.org_id = v_org and t.status = 'Approved'
      join public.timesheet_entries e on e.timesheet_id = t.id and e.entry_date = d.entry_date and e.org_id = v_org and e.hours > 0
    union all
    select 'attendance_day', a.id, a.project_id, a.work_order_id, c.discipline_id, a.work_date,
           a.worker_id, a.hours + coalesce(a.overtime_hours, 0)
      from site_days d
      join public.attendance_days a on a.worker_id = d.worker_id and a.work_date = d.work_date
      left join public.crews c on c.id = a.crew_id
     where a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0
       and (a.worker_id, a.project_id, a.work_date) not in (select b.id, b.project_id, b.entry_date from booked b)
       and not exists (select 1 from public.people w where w.id = a.worker_id and w.kind = 'vendor')                         -- mut:vendor
  ), days as materialized (
    select distinct l.source, l.person, l.work_date from lines l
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
  ), classed as materialized (
    -- labour_class_for, for all the days at once: the newest class assignment in force on each day.
    select distinct on (d.person, d.work_date) d.person, d.work_date, a.class_id
      from days d
      join public.labour_class_assignments a on a.worker_id = d.person and a.org_id = v_org and a.archived_at is null
       and a.effective_from <= d.work_date and (a.effective_to is null or a.effective_to >= d.work_date)
     where d.source = 'attendance_day'
     order by d.person, d.work_date, a.effective_from desc
  ), priced as materialized (
    -- One rate for each person's day: the own rate, else the role rate (timesheet) or the class rate (attendance).
    select distinct on (x.source, x.person, x.work_date) x.source, x.person, x.work_date, x.rate_source, r.id, r.class_id,
           case r.basis when 'hourly' then r.amount when 'daily' then r.amount / r.day_hours else r.amount / r.month_hours end as hourly,
           r.overtime_multiplier, r.day_hours
      from (
        select d.source, d.person, d.work_date, 'own'::text as rate_source, o.rank, o.id, o.effective_from                 -- mut:own_first
          from days d join own o on o.person = d.person and o.effective_from <= d.work_date and (o.effective_to is null or o.effective_to >= d.work_date)
        union all
        select d.source, d.person, d.work_date, 'role', 5, r.id, r.effective_from
          from days d join public.profiles p on p.id = d.person and p.org_id = v_org
          join public.labour_cost_rates r on r.org_id = v_org and r.subject_kind = 'role' and r.role_key = p.role::text and r.archived_at is null
           and r.effective_from <= d.work_date and (r.effective_to is null or r.effective_to >= d.work_date)
         where d.source = 'timesheet_entry'
        union all
        select 'attendance_day', d.person, d.work_date, 'class', 5, r.id, r.effective_from
          from classed d
          join public.labour_cost_rates r on r.org_id = v_org and r.subject_kind = 'class' and r.class_id = d.class_id and r.archived_at is null
           and r.effective_from <= d.work_date and (r.effective_to is null or r.effective_to >= d.work_date)
      ) x join public.labour_cost_rates r on r.id = x.id
     order by x.source, x.person, x.work_date, x.rank, x.effective_from desc, x.id
  ), cum as (
    select l.*, coalesce(sum(l.hours) over (partition by l.source, l.person, l.work_date
             order by l.project_id, l.record_id rows between unbounded preceding and 1 preceding), 0) as prior
      from lines l
  )
  select c.source, c.record_id, c.project_id, c.work_order_id, c.discipline_id, c.work_date, r.class_id,
         case when c.source = 'attendance_day' then c.person else w.id end,
         case when c.source = 'timesheet_entry' then c.person else w.profile_id end, c.hours,
         round(r.hourly * (g.regular + (c.hours - g.regular) * r.overtime_multiplier), 2), r.id, r.rate_source
    from cum c
    left join priced r on r.source = c.source and r.person = c.person and r.work_date = c.work_date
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
