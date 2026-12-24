-- Labour cost by class finds each day's class and rate inside its own query, not with two function calls per attendance day.
-- No row or amount changes (3055_labour_cost_joins_class_once.test.sql).

CREATE OR REPLACE FUNCTION public.labour_cost_class_lines(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, class_id uuid, quantity numeric, quantity_unit text, amount numeric, worker_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with org as (select public.auth_org_id() as id),
  proj_days as (
    select distinct d.worker_id, d.work_date
      from public.labour_cost_attendance_days d, org
     where d.org_id = org.id and d.project_id = p_project_id and public.labour_cost_enabled(org.id)
  ), ent as (
    select d.* from public.labour_cost_attendance_days d
      join proj_days p on p.worker_id = d.worker_id and p.work_date = d.work_date, org
     where d.org_id = org.id
  ), rated as (
    select ent.*, x.class_id, r.basis, r.amount as rate_amount, r.overtime_multiplier, r.day_hours, r.month_hours
      from ent cross join org
     -- labour_class_for and labour_class_rate_for, written in place: one plan for all the days, not two calls per day.
     cross join lateral (
       select a.class_id from public.labour_class_assignments a
        where a.org_id = org.id and a.worker_id = ent.worker_id and a.archived_at is null and a.effective_from <= ent.work_date
          and (a.effective_to is null or a.effective_to >= ent.work_date)
        order by a.effective_from desc limit 1) x
     cross join lateral (
       select l.basis, l.amount, l.overtime_multiplier, l.day_hours, l.month_hours from public.labour_cost_rates l
        where l.org_id = org.id and l.subject_kind = 'class' and l.class_id = x.class_id and l.archived_at is null
          and l.effective_from <= ent.work_date and (l.effective_to is null or l.effective_to >= ent.work_date)
        order by l.effective_from desc limit 1) r
  ), cum as (
    select rated.*, coalesce(sum(rated.hours) over (partition by rated.worker_id, rated.work_date
             order by rated.project_id, rated.id rows between unbounded preceding and 1 preceding), 0) as prior
      from rated
  ), split as (
    select cum.*, greatest(0, least(cum.hours, cum.day_hours - cum.prior)) as regular_hours,
           case cum.basis when 'hourly' then cum.rate_amount when 'daily' then cum.rate_amount / cum.day_hours
                          else cum.rate_amount / cum.month_hours end as hourly
      from cum
  )
  select 'attendance_day'::text, s.id, s.work_order_id, c.discipline_id, s.work_date, s.class_id, s.hours, 'hours'::text,
         round(s.hourly * (s.regular_hours + (s.hours - s.regular_hours) * s.overtime_multiplier), 2), s.worker_id
    from split s left join public.crews c on c.id = s.crew_id
   where s.project_id = p_project_id
  union all
  select 'attendance_day'::text, e.id, e.work_order_id, c.discipline_id, e.work_date, null::uuid, e.hours, 'hours'::text,
         null::numeric, e.worker_id
    from ent e left join public.crews c on c.id = e.crew_id
   where e.project_id = p_project_id and e.id not in (select x.id from rated x)
  union all
  -- 1722: approved head-count lines (docs/specs/guard-headcount.spec.md FR-HC-005). Priced at count x the daily
  -- equivalent of the class rate in force on the date, no overtime; quantity is PERSON-HOURS (count x the rate's day
  -- length), so labour by class and idle hourly cost read it like any hourly labour row. No person (worker_id null).
  select 'headcount_day'::text, h.id, h.work_order_id, c.discipline_id, h.work_date, h.class_id,
         h.head_count * r.day_hours, 'hours'::text,
         round(h.head_count * case r.basis when 'daily' then r.amount when 'hourly' then r.amount * r.day_hours
                                           else r.amount / r.month_hours * r.day_hours end, 2), null::uuid
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id and w.project_id = p_project_id
    join org on org.id = h.org_id and public.labour_cost_enabled(org.id)
    left join public.crews c on c.id = h.crew_id
   cross join lateral public.labour_class_rate_for(org.id, h.class_id, h.work_date) r
   where h.approved_at is not null
  union all
  select 'headcount_day'::text, h.id, h.work_order_id, c.discipline_id, h.work_date, null::uuid, null::numeric, 'hours'::text,
         null::numeric, null::uuid
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id and w.project_id = p_project_id
    join org on org.id = h.org_id and public.labour_cost_enabled(org.id)
    left join public.crews c on c.id = h.crew_id
   where h.approved_at is not null
     and not exists (select 1 from public.labour_class_rate_for(org.id, h.class_id, h.work_date))
$function$;

-- drops: labour_cost_class_lines(uuid) | "cross join lateral public.labour_class_for(org.id, ent.worker_id, ent.work_date) x" | The same rule, written in place.
-- drops: labour_cost_class_lines(uuid) | "cross join lateral public.labour_class_rate_for(org.id, x.class_id, ent.work_date) r" | The same rule, written in place.
-- drops: labour_cost_class_lines(uuid) | "where e.project_id = p_project_id and not exists (select 1 from rated x where x.id = e.id)" | The same days, matched against one set so the read never compares every day with every other.
