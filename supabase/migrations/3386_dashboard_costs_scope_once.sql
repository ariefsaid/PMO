-- The cost of each work order on the boards asks the money right once for each project.
-- work_order_dashboard_costs asked project_money_in_scope for each work order, and that asked actor_money_projects, an SQL function that the database
-- prepares again for each question. 333 work orders cost a Project Manager about 0.25 s of 0.28 s in each read.
-- The right is now asked once for each project, and actor_money_projects keeps its plan on the connection, as 3054 and 3375 did for other shared reads.
-- Same answers, same rights, same callers: create or replace keeps the grants.
-- Proof: supabase/tests/3386_dashboard_costs_scope_once.test.sql and 3066. Rollback: rollback/3386_dashboard_costs_scope_once_down.sql.
-- drops: actor_money_projects() | "and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on))" | the same line, with the semicolon that PL/pgSQL needs
-- drops: work_order_dashboard_costs(uuid[]) | "and (p_project_ids is not null or public.project_money_in_scope(w.project_id));" | the same right, asked once for each project in v_in_scope

CREATE OR REPLACE FUNCTION public.actor_money_projects()
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
#variable_conflict use_column
begin
  return query
  select p.id from public.projects p
   where public.assert_not_light() and p.org_id = (select public.auth_org_id())
     and (p.project_manager_id = (select auth.uid())                                                         -- mut:pm_scope_own
          or p.deputy_manager_id = (select auth.uid())                                                       -- mut:pm_scope_deputy
          or p.project_manager_id in (
               select s.delegator_id from public.approval_stand_ins s
                where s.org_id = (select public.auth_org_id()) and s.stand_in_id = (select auth.uid()) and s.revoked_at is null
                  and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on)
          or p.deputy_manager_id in (
               select s.delegator_id from public.approval_stand_ins s
                where s.org_id = (select public.auth_org_id()) and s.stand_in_id = (select auth.uid()) and s.revoked_at is null and s.covers_spending
                  and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on));          -- mut:pm_scope_deputy_standin
end $function$;

CREATE OR REPLACE FUNCTION public.work_order_dashboard_costs(p_project_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  -- 3324: the orders, the projects with a cost, and the direct cost of each order and currency, one array for each column
  o_id uuid[]; o_project uuid[]; o_currency text[];
  v_projects uuid[];
  v_in_scope uuid[];   -- 3386
  c_project uuid[]; c_order uuid[]; c_currency text[]; c_complete boolean[]; c_amount numeric[];
begin
  if public.actor_is_light() or not public.is_active_member()
     or coalesce(public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager'), true) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- 3386: the money right is asked once for each project, not once for each of its orders.
  if p_project_ids is null then
    v_in_scope := array(select m.project_id from (select distinct w.project_id from public.work_orders w where w.org_id = (select public.auth_org_id())) m
                         where public.project_money_in_scope(m.project_id));                                     -- mut:dashboard_scope
  end if;

  -- 3324: one statement for each step. The cost read of each project ran inside the statement that reads the orders and the plan, on top of its memory.
  select array_agg(w.id), array_agg(w.project_id), array_agg(w.currency) into o_id, o_project, o_currency
        from public.work_orders w
       where w.org_id = (select public.auth_org_id()) and (p_project_ids is null or w.project_id = any(p_project_ids))
         and (p_project_ids is not null or array_position(v_in_scope, w.project_id) is not null);   -- not "= any", so that the orders are read in the same order as before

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
