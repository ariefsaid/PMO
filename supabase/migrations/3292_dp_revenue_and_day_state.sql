-- 3292_dp_revenue_and_day_state.sql — daily profit: the revenue of a day and whether the day is complete. Both functions are internal.
-- They replace the empty bodies of 3271 and keep its signatures and grants.
--
-- dp_revenue_days reads the reports that daily_sales_page and daily_sales_totals list (3189): not archived, not replaced, in one of the four
-- listed states, and a correction only when it is validated. So the validated revenue of a period equals daily_sales_totals (INV-5).
-- validated is null on a day without a validated report. waiting is null on a day without a listed report that waits.
-- A work order in another currency than the organisation adds to foreign_revenue_count and to no amount.
--
-- dp_day_state counts the records that wait. A waiting field record counts for the project it names and for the home project of that person or
-- machine on that day, because the home project pays until the record is approved (REQ-14, REQ-33). Each record counts once in each project.
-- A day on which nothing is validated and nothing waits gives no row.
--
-- Test: supabase/tests/3292_dp_reads.test.sql. Rollback: rollback/3292_dp_revenue_and_day_state_down.sql.
--
-- The empty body of 3271 goes:
-- drops: dp_day_state(uuid,uuid[],date,date) | "begin return; end" | the empty answer is replaced by the figures
-- drops: dp_revenue_days(uuid,uuid[],date,date) | "begin return; end" | the empty answer is replaced by the figures

create or replace function public.dp_revenue_days(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, validated numeric, waiting numeric, foreign_revenue_count integer, no_rate_count integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  -- $1 p_org, $2 p_projects, $3 p_from, $4 p_to
  return query execute $q$
  with org as materialized (select o.default_currency as currency from public.organizations o where o.id = $1),
  lines as materialized (
    select d.project_id, d.work_date, d.status = 'validated' as is_validated, d.variant_id, d.area_id, l.sub_stage, l.work_order_line_id, l.quantity, l.frozen_amount,
           coalesce(l.quantity > 0 and l.work_order_line_id is not null, false) as earns, w.currency is distinct from org.currency as is_foreign
      from public.daily_site_reports d
      cross join org
      join public.projects p on p.id = d.project_id and p.org_id = $1
      join public.work_orders w on w.id = d.work_order_id and w.org_id = $1
      left join public.dsr_progress_lines l on l.report_id = d.id and l.org_id = $1
     where d.org_id = $1 and d.project_id = any ($2) and d.work_date between $3 and $4            -- mut:dpr_org
       and d.archived_at is null and d.superseded_at is null
       and d.status in ('waiting_check', 'submitted', 'returned', 'validated')
       and not (d.supersedes_id is not null and d.status <> 'validated')                                           -- mut:dpr_correction
  ),
  rates as materialized (                                                          -- the rate is looked up once for each distinct input, and only for a line that waits
    select k.*, r.rate from (select distinct x.work_order_line_id, x.sub_stage, x.variant_id, x.work_date, x.area_id from lines x where x.earns and not x.is_validated and not x.is_foreign) k
      cross join lateral public.dsr_line_rate(k.work_order_line_id, k.sub_stage, k.variant_id, k.work_date, k.area_id) r
  ),
  priced as (
    select x.project_id, x.work_date, x.is_validated, x.earns, x.is_foreign,
           case when not x.earns then 0 when x.is_foreign then null when x.is_validated then x.frozen_amount
                else public.dsr_line_amount(x.quantity, lr.rate) end as amount
      from lines x
      left join rates lr on x.earns and not x.is_validated and not x.is_foreign and lr.work_order_line_id = x.work_order_line_id and lr.work_date = x.work_date
           and lr.sub_stage is not distinct from x.sub_stage and lr.variant_id is not distinct from x.variant_id and lr.area_id is not distinct from x.area_id
  )
  select x.project_id, x.work_date,
         sum(coalesce(x.amount, 0)) filter (where x.is_validated), sum(coalesce(x.amount, 0)) filter (where not x.is_validated),
         (count(*) filter (where x.earns and x.is_foreign))::integer,
         (count(*) filter (where x.earns and not x.is_foreign and x.amount is null))::integer                      -- mut:dpr_no_rate
    from priced x group by x.project_id, x.work_date
$q$ using p_org, p_projects, p_from, p_to;
end $$;

create or replace function public.dp_day_state(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, has_validated boolean, pending_reports integer, pending_attendance integer,
                 pending_timesheets integer, pending_machine_use integer, complete boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  -- $1 p_org, $2 p_from, $3 p_to, $4 p_projects
  return query execute $q$
  with field as materialized (
    select 'attendance' as kind, a.id, a.project_id, a.worker_id, null::uuid as asset_id, a.work_date
      from public.attendance_days a
     where a.org_id = $1 and a.work_date between $2 and $3 and a.status = 'present' and a.submitted_at is not null and a.approved_at is null
    union all
    -- a head count is the attendance of an own crew, and it costs money from its approval on
    select 'attendance', h.id, w.project_id, null, null, h.work_date
      from public.work_orders w join public.headcount_days h on h.work_order_id = w.id and h.org_id = $1 left join public.crews k on k.id = h.crew_id
     where w.org_id = $1 and w.project_id = any ($4) and h.work_date between $2 and $3 and h.approved_at is null and k.kind is distinct from 'vendor'  -- mut:dpr_heads_wait
    union all
    -- a login names its person: the live row first, as the own rate does (3200)
    select 'timesheet', e.id, e.project_id,
           (select w.id from public.people w where w.profile_id = t.user_id and w.org_id = $1 order by w.archived_at is null desc, w.archived_at desc limit 1),
           null, e.entry_date
      from public.timesheets t join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = $1
     where t.org_id = $1 and t.status = 'Submitted' and t.week_start_date between $2 - 6 and $3
       and e.entry_date between $2 and $3 and e.hours > 0
    union all
    select 'machine', u.id, u.project_id, null, u.asset_id, u.work_date
      from public.equipment_usage_entries u
     where u.org_id = $1 and u.work_date between $2 and $3 and u.status = 'Submitted' and u.archived_at is null
  ),
  touched as (                                                                       -- union: a record in its own home project counts once
    select f.kind, f.id, f.project_id, f.work_date from field f
    union
    select f.kind, f.id, h.project_id, f.work_date from field f                                                     -- mut:dpr_home_waits
      cross join lateral (
        (select x.project_id from public.people_home_projects x
          where f.worker_id is not null and x.org_id = $1 and x.worker_id = f.worker_id and x.starts_on <= f.work_date order by x.starts_on desc limit 1)
        union all
        (select x.project_id from public.equipment_home_projects x
          where f.asset_id is not null and x.org_id = $1 and x.asset_id = f.asset_id and x.starts_on <= f.work_date order by x.starts_on desc limit 1)) h
  ),
  counts as (
    select r.project_id, r.work_date, r.status = 'validated' as is_validated, 'report' as kind
      from public.daily_site_reports r
     where r.org_id = $1 and r.project_id = any ($4) and r.work_date between $2 and $3 and r.archived_at is null
       and r.status in ('waiting_check', 'submitted', 'returned', 'validated')
    union all
    select t.project_id, t.work_date, false, t.kind from touched t where t.project_id = any ($4)
  ),
  days as (
    select c.project_id, c.work_date, bool_or(c.is_validated) as validated,
           (count(*) filter (where c.kind = 'report' and not c.is_validated))::integer as reports,
           (count(*) filter (where c.kind = 'attendance'))::integer as attendance,
           (count(*) filter (where c.kind = 'timesheet'))::integer as timesheets,
           (count(*) filter (where c.kind = 'machine'))::integer as machines
      from counts c group by c.project_id, c.work_date
  )
  select d.project_id, d.work_date, d.validated, d.reports, d.attendance, d.timesheets, d.machines,
         d.validated and d.reports + d.attendance + d.timesheets + d.machines = 0
    from days d
$q$ using p_org, p_from, p_to, p_projects;
end $$;
