-- 3366_dp_revenue_waiting_lines_apart.sql — daily profit: the revenue of a day stores only the report lines that wait. No figure, no right and no caller changes.
--   dp_revenue_days   (3292) a validated line has its amount, and only a line that waits needs a rate. Before, all lines were stored and joined with
--                     the rates. Now the validated lines are added up as they are read. Which reports and lines count is stated once, in "lines".
-- Test: supabase/tests/3364_daily_profit_list_speed.test.sql, and 3292 and 3307. Rollback: rollback/3366_dp_revenue_waiting_lines_apart_down.sql.
-- drops: dp_revenue_days(uuid,uuid[],date,date) | "lines as materialized (" | the validated lines need no rate and are added up apart
-- drops: dp_revenue_days(uuid,uuid[],date,date) | "select k.*, r.rate from (select distinct x.work_order_line_id, x.sub_stage, x.variant_id, x.work_date, x.area_id from lines x where x.earns and not x.is_validated and not x.is_foreign) k" | the validated lines need no rate and are added up apart
-- drops: dp_revenue_days(uuid,uuid[],date,date) | "select x.project_id, x.work_date, x.is_validated, x.earns, x.is_foreign," | the validated lines need no rate and are added up apart
-- drops: dp_revenue_days(uuid,uuid[],date,date) | "case when not x.earns then 0 when x.is_foreign then null when x.is_validated then x.frozen_amount" | the validated lines need no rate and are added up apart
-- drops: dp_revenue_days(uuid,uuid[],date,date) | "else public.dsr_line_amount(x.quantity, lr.rate) end as amount" | the validated lines need no rate and are added up apart
-- drops: dp_revenue_days(uuid,uuid[],date,date) | "from lines x" | the validated lines need no rate and are added up apart
-- drops: dp_revenue_days(uuid,uuid[],date,date) | "left join rates lr on x.earns and not x.is_validated and not x.is_foreign and lr.work_order_line_id = x.work_order_line_id and lr.work_date = x.work_date" | the validated lines need no rate and are added up apart

create or replace function public.dp_revenue_days(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, validated numeric, waiting numeric, foreign_revenue_count integer, no_rate_count integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  -- $1 p_org, $2 p_projects, $3 p_from, $4 p_to
  return query execute $q$
  with org as materialized (select o.default_currency as currency from public.organizations o where o.id = $1),
  lines as not materialized (                                                      -- validated and waiting lines are read apart, and only the few that wait are stored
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
  waiting as materialized (select x.* from lines x where not x.is_validated),
  rates as materialized (                                                          -- the rate is looked up once for each distinct input, and only for a line that waits
    select k.*, r.rate from (select distinct x.work_order_line_id, x.sub_stage, x.variant_id, x.work_date, x.area_id from waiting x where x.earns and not x.is_foreign) k
      cross join lateral public.dsr_line_rate(k.work_order_line_id, k.sub_stage, k.variant_id, k.work_date, k.area_id) r
  ),
  priced as (
    select x.project_id, x.work_date, true as is_validated, x.earns, x.is_foreign, case when not x.earns then 0 when not x.is_foreign then x.frozen_amount end as amount
      from lines x where x.is_validated                                                                            -- mut:dpr_validated_apart
    union all
    select x.project_id, x.work_date, false, x.earns, x.is_foreign, case when not x.earns then 0 when not x.is_foreign then public.dsr_line_amount(x.quantity, lr.rate) end
      from waiting x
      left join rates lr on x.earns and not x.is_foreign and lr.work_order_line_id = x.work_order_line_id and lr.work_date = x.work_date
           and lr.sub_stage is not distinct from x.sub_stage and lr.variant_id is not distinct from x.variant_id and lr.area_id is not distinct from x.area_id
  )
  select x.project_id, x.work_date,
         sum(coalesce(x.amount, 0)) filter (where x.is_validated), sum(coalesce(x.amount, 0)) filter (where not x.is_validated),
         (count(*) filter (where x.earns and x.is_foreign))::integer,
         (count(*) filter (where x.earns and not x.is_foreign and x.amount is null))::integer                      -- mut:dpr_no_rate
    from priced x group by x.project_id, x.work_date
$q$ using p_org, p_projects, p_from, p_to;
end $$;
