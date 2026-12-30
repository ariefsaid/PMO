-- 3172: billing_unaccepted_progress reads all projects at the speed of one (#3071).
-- The old body joined its own subqueries to each other. Those joins have no index, and the planner expected about one row from
-- each, so it paired every measured item with every accepted item and every project: 500 projects with 20,000 items took minutes.
-- Now each project, work order and bill item is looked up by its key, and measured and accepted quantities meet in one grouping.
-- The caller's organisation, role and active state are read once. `offset 0` keeps each lookup by key when the tables have no
-- statistics yet. An acceptance is found through its work order, whose project never changes.
-- Rows, amounts, order, the 501-row limit, rights and grants do not change: 3172_billing_unaccepted_progress_speed.test.sql.
-- Reverse: rollback/3172_billing_unaccepted_progress_speed_down.sql.
-- drops: billing_unaccepted_progress(uuid) | "with tz as (" | the time zone is read inside local_period, and the organisation is asked once
-- drops: billing_unaccepted_progress(uuid) | "select coalesce((select o.default_timezone from public.organizations o where o.id = public.auth_org_id()), 'UTC') as name" | the time zone is read inside local_period, and the organisation is asked once
-- drops: billing_unaccepted_progress(uuid) | "), local_period as (" | the time zone is read inside local_period, and the organisation is asked once
-- drops: billing_unaccepted_progress(uuid) | "from tz" | the time zone is read inside local_period, and the organisation is asked once
-- drops: billing_unaccepted_progress(uuid) | "), projects_in_scope as (" | the same list, kept once as a materialized step
-- drops: billing_unaccepted_progress(uuid) | "where p.org_id = public.auth_org_id()" | the same check, asked once for the statement
-- drops: billing_unaccepted_progress(uuid) | "and public.is_active_member()" | the same check, asked once for the statement
-- drops: billing_unaccepted_progress(uuid) | "and public.auth_role() in ('Admin', 'Executive', 'Project Manager', 'Finance')" | the same check, asked once for the statement
-- drops: billing_unaccepted_progress(uuid) | "), latest_progress as (" | the latest month is read for each project by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "select distinct on (e.project_id) e.project_id, e.id" | the latest month is read for each project by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "join projects_in_scope p on p.id = e.project_id" | the latest month is read for each project by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "cross join local_period lp" | the month and the day are read once, by a scalar subquery
-- drops: billing_unaccepted_progress(uuid) | "where e.month <= lp.month" | the month and the day are read once, by a scalar subquery
-- drops: billing_unaccepted_progress(uuid) | "order by e.project_id, e.month desc" | the latest month is read for each project by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "), assessed as (" | the measured quantities are read by assessment key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "select lp.project_id, q.boq_item_id, q.quantity_to_date" | the measured quantities are read by assessment key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "from latest_progress lp" | the measured quantities are read by assessment key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "join public.progress_assessment_quantities q on q.entry_id = lp.id" | the measured quantities are read by assessment key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "), latest_acceptance as (" | the latest confirmed acceptance is read for each work order by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "select distinct on (a.work_order_id) a.work_order_id, a.id" | the latest confirmed acceptance is read for each work order by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "join projects_in_scope p on p.id = a.project_id" | the latest confirmed acceptance is read for each work order by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "where a.status = 'Confirmed'" | the latest confirmed acceptance is read for each work order by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "order by a.work_order_id, a.confirmed_at desc, a.id desc" | the latest confirmed acceptance is read for each work order by key, with limit 1
-- drops: billing_unaccepted_progress(uuid) | "), allocations as (" | the accepted quantities are read by key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "select wo.project_id, wl.boq_item_id, al.quantity" | the accepted quantities are read by key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "join public.work_orders wo on wo.project_id = p.id" | the accepted quantities are read by key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "join public.work_order_lines wl on wl.work_order_id = wo.id" | the accepted quantities are read by key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "and wl.org_id = public.auth_org_id()" | the same check, asked once for the statement
-- drops: billing_unaccepted_progress(uuid) | "left join latest_acceptance la on la.work_order_id = wo.id" | the accepted quantities are read by key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "left join public.work_order_acceptance_lines al" | the accepted quantities are read by key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "on al.acceptance_id = la.id and al.boq_item_id = wl.boq_item_id" | the accepted quantities are read by key, in quantities
-- drops: billing_unaccepted_progress(uuid) | "where wo.status <> 'Cancelled'" | the same condition, inside the lookup of the work orders
-- drops: billing_unaccepted_progress(uuid) | "), accepted as (" | measured and accepted quantities meet in one grouping, unaccepted
-- drops: billing_unaccepted_progress(uuid) | "select project_id, boq_item_id, sum(quantity) as quantity" | measured and accepted quantities meet in one grouping, unaccepted
-- drops: billing_unaccepted_progress(uuid) | "from allocations" | measured and accepted quantities meet in one grouping, unaccepted
-- drops: billing_unaccepted_progress(uuid) | "where quantity is not null" | measured and accepted quantities meet in one grouping, unaccepted
-- drops: billing_unaccepted_progress(uuid) | "group by project_id, boq_item_id" | measured and accepted quantities meet in one grouping, unaccepted
-- drops: billing_unaccepted_progress(uuid) | "select p.id," | the same value, carried through unaccepted
-- drops: billing_unaccepted_progress(uuid) | "p.name," | the same value, carried through unaccepted
-- drops: billing_unaccepted_progress(uuid) | "b.id," | the same value, carried through unaccepted
-- drops: billing_unaccepted_progress(uuid) | "(a.quantity_to_date - coalesce(ac.quantity, 0))::text," | the same difference, from the grouping unaccepted
-- drops: billing_unaccepted_progress(uuid) | "lp.today" | the month and the day are read once, by a scalar subquery
-- drops: billing_unaccepted_progress(uuid) | "from assessed a" | the same value, carried through unaccepted
-- drops: billing_unaccepted_progress(uuid) | "join projects_in_scope p on p.id = a.project_id" | the project name is carried through the grouping
-- drops: billing_unaccepted_progress(uuid) | "join public.boq_items b on b.id = a.boq_item_id" | the bill item is read by its key, with the same project and organisation check
-- drops: billing_unaccepted_progress(uuid) | "and b.project_id = a.project_id and b.org_id = public.auth_org_id()" | the bill item is read by its key, with the same project and organisation check
-- drops: billing_unaccepted_progress(uuid) | "left join accepted ac on ac.project_id = a.project_id and ac.boq_item_id = a.boq_item_id" | measured and accepted quantities meet in one grouping, unaccepted
-- drops: billing_unaccepted_progress(uuid) | "cross join local_period lp" | the day is read by a scalar subquery
-- drops: billing_unaccepted_progress(uuid) | "where a.quantity_to_date > coalesce(ac.quantity, 0)" | the same difference, from the grouping unaccepted
-- drops: billing_unaccepted_progress(uuid) | "order by (a.quantity_to_date - coalesce(ac.quantity, 0)) desc," | the same difference, from the grouping unaccepted
-- drops: billing_unaccepted_progress(uuid) | "p.name, b.line_no nulls last, b.created_at, b.id" | the same value, carried through unaccepted
CREATE OR REPLACE FUNCTION public.billing_unaccepted_progress(p_project uuid DEFAULT NULL::uuid)
 RETURNS TABLE(project_id uuid, project_name text, boq_item_id uuid, item_code text, description text, unit text, quantity text, today date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with local_period as (
    select public.org_current_month(tz.name, now()) as month,
           (now() at time zone tz.name)::date as today
      from (select coalesce((select o.default_timezone from public.organizations o where o.id = (select public.auth_org_id())), 'UTC') as name) tz
  ), projects_in_scope as materialized (
    select p.id, p.name
      from public.projects p
     where p.org_id = (select public.auth_org_id())
       and (select public.is_active_member())
       and (select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and p.archived_at is null
       and (p_project is null or p.id = p_project)
  ), quantities as (
    select p.id as project_id, p.name as project_name, q.boq_item_id, q.quantity_to_date as measured, null::numeric as accepted
      from projects_in_scope p
      cross join lateral (
        select e.id
          from public.project_progress_entries e
         where e.project_id = p.id and e.month <= (select lp.month from local_period lp)
         order by e.month desc
         limit 1) latest
      cross join lateral (
        select q.boq_item_id, q.quantity_to_date
          from public.progress_assessment_quantities q
         where q.entry_id = latest.id
        offset 0) q
    union all
    select p.id, p.name, al.boq_item_id, null::numeric, al.quantity
      from projects_in_scope p
      cross join lateral (
        select wo.id
          from public.work_orders wo
         where wo.project_id = p.id and wo.status <> 'Cancelled'
        offset 0) wo
      cross join lateral (
        select a.id
          from public.work_order_acceptances a
         where a.work_order_id = wo.id and a.project_id = p.id and a.status = 'Confirmed'
         order by a.confirmed_at desc, a.id desc
         limit 1) latest
      cross join lateral (
        select al.boq_item_id, al.quantity
          from public.work_order_acceptance_lines al
         where al.acceptance_id = latest.id
           and exists (select 1 from public.work_order_lines wl
                        where wl.work_order_id = wo.id and wl.boq_item_id = al.boq_item_id
                          and wl.org_id = (select public.auth_org_id()))
        offset 0) al
  ), unaccepted as (
    select q.project_id, q.project_name, q.boq_item_id, max(q.measured) - coalesce(sum(q.accepted), 0) as quantity
      from quantities q
     group by q.project_id, q.project_name, q.boq_item_id
    having max(q.measured) > coalesce(sum(q.accepted), 0)
  )
  select u.project_id,
         u.project_name,
         u.boq_item_id,
         b.item_code,
         b.description,
         b.unit,
         u.quantity::text,
         (select lp.today from local_period lp)
    from unaccepted u
    cross join lateral (
      select b.item_code, b.description, b.unit, b.line_no, b.created_at
        from public.boq_items b
       where b.id = u.boq_item_id and b.project_id = u.project_id
         and b.org_id = (select public.auth_org_id())
      offset 0) b
   order by u.quantity desc,
            u.project_name, b.line_no nulls last, b.created_at, u.boq_item_id
   limit 501
$function$;
