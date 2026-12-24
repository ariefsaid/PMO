-- 3085_board_cost_skips_projects_without_cost.sql: the work order board skips the projects that have no cost to add up.
-- work_order_dashboard_costs(null) called work_order_cost_amounts once for each visible project. Each call works out the
-- finances of the whole project, also when no cost document names one of its work orders. Such a project always adds
-- nothing to the board. The board now asks first which projects have such a document and calls only for those.
--
--   work_order_cost_projects()          new. The projects the caller may read money for, with at least one document that
--                                       names a work order. It lists every table that work_order_cost_amounts takes a work
--                                       order from. A new cost source must be added here (the test holds the list).
--   work_order_dashboard_costs(uuid[])  restated from 3042 with that change, on the every-project path only. It also asks for
--                                       the caller's organisation once instead of once per row.
--
-- The answer, the roles, the refusals and the grants are unchanged.
-- work_order_cost_projects is security definer because work_order_cost_amounts is: a Project Manager's own row rights can
-- hide a document whose cost that function counts. It returns project ids only, under the same role and project gates.
-- Rollback: supabase/migrations/rollback/3085_board_cost_skips_projects_without_cost_down.sql
-- Proven by supabase/tests/3085_board_cost_skips_projects_without_cost.test.sql.
-- drops: work_order_dashboard_costs(uuid[]) | "select distinct project_id from orders" | the same read stays for named projects; every-project calls keep only projects with a cost document (3085)
-- drops: work_order_dashboard_costs(uuid[]) | "where w.org_id = public.auth_org_id() and (p_project_ids is null or w.project_id = any(p_project_ids))" | the same filter asks for the organisation once (3085)

create function public.work_order_cost_projects()
returns table(project_id uuid)
language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  perform public.assert_not_light();
  if not public.is_active_member()
     or coalesce(public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager'), true) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
    with found as materialized (
      select distinct w.project_id
        from public.work_orders w
       where w.org_id = (select public.auth_org_id())
         and (
          exists (select 1 from public.purchase_requests x where x.work_order_id = w.id)
          or exists (select 1 from public.purchase_orders x where x.work_order_id = w.id)
          or exists (select 1 from public.procurement_receipts x where x.work_order_id = w.id)
          or exists (select 1 from public.procurement_invoices x where x.work_order_id = w.id)
          or exists (select 1 from public.stock_documents x where x.work_order_id = w.id)
          or exists (select 1 from public.equipment_usage_entries x where x.work_order_id = w.id)
          or exists (select 1 from public.expense_claims x where x.work_order_id = w.id)
          or exists (select 1 from public.timesheet_entries x where x.work_order_id = w.id)
          or exists (select 1 from public.headcount_days x where x.work_order_id = w.id)
          or exists (select 1 from public.attendance_days x where x.work_order_id = w.id))
    )
    select f.project_id from found f where public.project_money_in_scope(f.project_id);
end
$$;
revoke all on function public.work_order_cost_projects() from public, anon;
grant execute on function public.work_order_cost_projects() to authenticated;

create or replace function public.work_order_dashboard_costs(p_project_ids uuid[])
returns jsonb
language plpgsql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if public.actor_is_light() or not public.is_active_member()
     or coalesce(public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager'), true) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return (
    with orders as materialized (
      select w.id, w.project_id, w.currency
        from public.work_orders w
       where w.org_id = (select public.auth_org_id()) and (p_project_ids is null or w.project_id = any(p_project_ids))
         and (p_project_ids is not null or public.project_money_in_scope(w.project_id))
    ), projects as (
      -- 3085: every visible project: only those with a cost document on a work order. Named projects: all of them, so a
      -- project the caller may not read is still refused by work_order_cost_amounts.
      select distinct project_id from orders where p_project_ids is not null
      union
      select k.project_id from public.work_order_cost_projects() k
       where p_project_ids is null and k.project_id in (select project_id from orders)
    ), costs as materialized (
      select p.project_id, c.work_order_id, c.currency, c.amount
        from projects p
        cross join lateral public.work_order_cost_amounts(p.project_id) c
       where c.reason in ('counted', 'unresolved-direct') and c.work_order_id is not null
    ), direct as (
      select w.id,
             case when count(c.amount) = count(*) then sum(c.amount::numeric) end as amount
        from orders w
        join costs c on c.project_id = w.project_id and c.work_order_id = w.id and c.currency = w.currency
       group by w.id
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
$$;
