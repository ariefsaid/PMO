-- 3386: work_order_dashboard_costs asks the money right once for each project, and actor_money_projects keeps its plan on a connection. Both answer the same.
-- 3324 proves the figures and 3066 the projects. Here the body of 3324 is kept word for word (_was_3386), and old = new for every role.
-- MUTATION NOTES: drop mut:dashboard_scope ... 'DSO-001 ...'; "language sql" again ... 'DSO-003 ...'; ask for w.project_id again ... 'DSO-002 ...'
\set pfx 3386
begin;
create extension if not exists pgtap;
select plan(6);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc

create function public._was_3386(p_project_ids uuid[])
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

grant execute on function public._was_3386(uuid[]) to authenticated;
-- a4 manages c1 to c4. c2 goes to a5 with a4 as the deputy, so each manager has a part of the orders. a5 gets an order of its own in c5.
set local session_replication_role = replica;
update projects set project_manager_id = pg_temp.lid('a5'), deputy_manager_id = pg_temp.lid('a4') where id = pg_temp.lid('c2');
update projects set project_manager_id = pg_temp.lid('a5') where id = pg_temp.lid('c3');
set local session_replication_role = origin;
create temp table seen as
  select u as who, a as list, (select string_agg(r, E'\n') from pg_temp.as_user(u, format('select public._was_3386(%s)::text', a)) r) as was,
         (select string_agg(r, E'\n') from pg_temp.as_user(u, format('select public.work_order_dashboard_costs(%s)::text', a)) r) as now
    from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'aa', 'b1']) u, unnest(array['null', quote_literal(array[pg_temp.lid('c1'), pg_temp.lid('c2')]) || '::uuid[]', $$'{}'::uuid[]$$]) a;
select is((select string_agg(who || ' ' || list, ', ') from seen where was is distinct from now), null, 'DSO-001 every role reads the same orders and figures in the same order, and the same refusals');
select is((select string_agg(who || ' ' || n, ', ' order by who) from (select who, (length(now) - length(replace(now, 'workOrderId', ''))) / length('workOrderId') as n from seen where list = 'null' and now like '[%') x),
  'a1 5, a2 5, a3 5, a4 4, a5 2, aa 5, b1 0', 'DSO-001 a Project Manager reads the orders of their own projects, and the office reads all');
select ok(pg_get_functiondef('public.work_order_dashboard_costs(uuid[])'::regprocedure) !~ 'project_money_in_scope\(w\.project_id\)', 'DSO-002 the right is not asked for each order');
select is((select count(*) from pg_backend_memory_contexts m where m.name = 'CachedPlanSource' and m.ident like '%mut:pm_scope_own%'), 1::bigint, 'DSO-003 the connection keeps one plan for the list of projects');
select ok((select p.prosecdef and p.provolatile = 's' and p.proretset from pg_proc p where p.oid = 'public.actor_money_projects()'::regprocedure), 'DSO-004 the list of projects keeps its security mode');
select is((select string_agg(r || ' ' || f, ', ' order by r, f) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['actor_money_projects()', 'work_order_dashboard_costs(uuid[])']) f
    where has_function_privilege(r, 'public.' || f, 'execute')), 'authenticated actor_money_projects(), authenticated work_order_dashboard_costs(uuid[]), service_role actor_money_projects(), service_role work_order_dashboard_costs(uuid[])',
  'DSO-004 the grants are the same');
select * from finish();
rollback;
