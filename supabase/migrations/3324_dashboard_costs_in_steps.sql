-- 3324_dashboard_costs_in_steps.sql — the cost of the work order board is read in steps. No figure and no refusal changes.
--   The cost read of each project ran inside the statement that reads the orders and the plan lines, and every cost row of every project was kept.
--   Now the orders are read once, and the cost is one row for each work order and currency.
--   Highest private memory of a connection: from 49 MB to 37 MB (with 3320 to 3326).
-- Proven by supabase/tests/3324_dashboard_costs_in_steps.test.sql. Reverse: rollback/3324_dashboard_costs_in_steps_down.sql.
-- drops: work_order_dashboard_costs(uuid[]) | "select w.id, w.project_id, w.currency" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "and (p_project_ids is not null or public.project_money_in_scope(w.project_id))" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "), projects as (" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "select distinct project_id from orders where p_project_ids is not null" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "union" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "select k.project_id from public.work_order_cost_projects() k" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "where p_project_ids is null and k.project_id in (select project_id from orders)" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "), costs as materialized (" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "select p.project_id, c.work_order_id, c.currency, c.amount" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "from projects p" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "case when count(c.amount) = count(*) then sum(c.amount::numeric) end as amount" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "join costs c on c.project_id = w.project_id and c.work_order_id = w.id and c.currency = w.currency" | the orders and costs come from arrays
-- drops: work_order_dashboard_costs(uuid[]) | "group by w.id" | the orders and costs come from arrays

create or replace function public.work_order_dashboard_costs(p_project_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  -- 3324: the orders, the projects with a cost, and the direct cost of each order and currency, one array for each column
  o_id uuid[]; o_project uuid[]; o_currency text[];
  v_projects uuid[];
  c_project uuid[]; c_order uuid[]; c_currency text[]; c_complete boolean[]; c_amount numeric[];
begin
  if public.actor_is_light() or not public.is_active_member()
     or coalesce(public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager'), true) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- 3324: one statement for each step. The cost read of each project ran inside the statement that reads the orders and the plan, on top of its memory.
  select array_agg(w.id), array_agg(w.project_id), array_agg(w.currency) into o_id, o_project, o_currency
        from public.work_orders w
       where w.org_id = (select public.auth_org_id()) and (p_project_ids is null or w.project_id = any(p_project_ids))
         and (p_project_ids is not null or public.project_money_in_scope(w.project_id));

  -- 3085: every visible project: only those with a cost document on a work order. Named projects: all of them, so a
  -- project the caller may not read is still refused by work_order_cost_amounts.
  if p_project_ids is not null then
    select array_agg(distinct x.project_id) into v_projects from unnest(o_project) x(project_id);
  else
    select array_agg(k.project_id) into v_projects from public.work_order_cost_projects() k where k.project_id = any (o_project);
  end if;

  select array_agg(x.project_id), array_agg(x.work_order_id), array_agg(x.currency), array_agg(x.complete), array_agg(x.amount)
    into c_project, c_order, c_currency, c_complete, c_amount
    from (
      select p.project_id, c.work_order_id, c.currency, count(c.amount) = count(*) as complete, sum(c.amount::numeric) as amount
        from unnest(v_projects) p(project_id)
        cross join lateral public.work_order_cost_amounts(p.project_id) c
       where c.reason in ('counted', 'unresolved-direct') and c.work_order_id is not null and not c.before_start   -- mut:dashboard_start
       group by p.project_id, c.work_order_id, c.currency
    ) x;

  return (
    with orders as materialized (
      select w.id, w.project_id, w.currency from unnest(o_id, o_project, o_currency) as w(id, project_id, currency)
    ), direct as (
      select w.id,
             case when c.complete then c.amount end as amount
        from orders w
        join unnest(c_project, c_order, c_currency, c_complete, c_amount) as c(project_id, work_order_id, currency, complete, amount)
          on c.project_id = w.project_id and c.work_order_id = w.id and c.currency = w.currency
    ), plan as (
      select w.id, sum(l.value) as amount
        from orders w
        join public.work_order_plan_lines l on l.project_id = w.project_id and l.work_order_id = w.id
       where l.kind = 'direct_budget'
         and l.category_id is null
       group by w.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'workOrderId', w.id,
      'currency', w.currency,
      'direct', case when d.id is null then '0.00' else round(d.amount, 2)::text end,
      'plan', round(p.amount, 2)::text
    )), '[]'::jsonb)
      from orders w
      left join direct d on d.id = w.id
      left join plan p on p.id = w.id
  );
end
$function$;
