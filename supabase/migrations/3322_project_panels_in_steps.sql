-- 3322_project_panels_in_steps.sql — the work order panels of a project read each part in its own statement. No part of the answer changes.
--   One statement built all the parts, so the memory of each part stayed until the last one was done: the cost rows, their list and the finances.
--   Highest private memory of a connection: from 58 MB to 32 MB for a Project Manager, and from 109 MB to 67 MB for a reader of every labour row (with 3320 to 3326).
--   About 35 MB of the last figure is the list of cost rows itself (8,800 rows), which the answer has to hold.
-- Proven by supabase/tests/3322_project_panels_in_steps.test.sql. Reverse: rollback/3322_project_panels_in_steps_down.sql.
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'workOrders', case when v_cost then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where w.project_id = p_project_id" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'billing', case when v_cost then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where b.project_id = p_project_id" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'costAmounts', case when v_cost then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "from public.work_order_cost_amounts(p_project_id) c" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'planLines', case when v_cost then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where p.project_id = p_project_id" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'sharedSplit', case when v_cost then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where s.project_id = p_project_id" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'finances', case when v_cost then (select public.get_project_finances(p_project_id)) end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'disciplines', case when v_disc then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where d.org_id = (select public.auth_org_id()) and d.archived_at is null" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'disciplineRevenue', case when v_disc then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "from public.project_discipline_revenue(p_project_id) r" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'earnedBilled', case when v_disc then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "from public.project_work_order_earned_billed(p_project_id) r" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'revenueSettings', case when v_rev then (" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where s.org_id = (select public.auth_org_id())" | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | ") end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'revenuePlan', case when v_rev then (select public.project_revenue_plan_vs_actual(p_project_id, null)) end," | the part is a statement of its own
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "'dailyTarget', case when v_rev then (select public.project_daily_target_vs_actual(p_project_id, null)) end" | the part is a statement of its own

create or replace function public.project_work_order_panels(p_project_id uuid, p_include_cost boolean DEFAULT false, p_include_discipline boolean DEFAULT false, p_include_revenue boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_cost boolean := coalesce(p_include_cost, false);
  v_disc boolean := coalesce(p_include_discipline, false);
  v_rev boolean := coalesce(p_include_revenue, false);
  -- 3322: one variable for each part that reads much
  v_orders jsonb; v_billing jsonb; v_amounts jsonb; v_plan jsonb; v_split jsonb; v_finances jsonb; v_disciplines jsonb; v_revenue jsonb; v_earned jsonb;
  v_settings jsonb; v_revenue_plan jsonb; v_target jsonb;
begin
  if p_project_id is null then
    raise exception 'project_work_order_panels: project is required' using errcode = '22004';
  end if;

  -- 3322: one statement for each part, in the order of the answer. In one statement the memory of every part stayed until the last one was done.
  if v_cost then
    -- The plan-versus-actual roll-up's own work-order rows: the same facts it reads off the record. Only a caller the
    -- plan panel reads for gets them (and the money rows below): every section here is money.
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.id, 'wo_number', w.wo_number, 'title', w.title, 'status', w.status, 'currency', w.currency
    ) order by w.id), '[]'::jsonb)
      into v_orders
    from public.work_orders w
    where w.project_id = p_project_id;
    -- The shipped per-work-order billing view (the page's own revenue read; the caller's RLS scopes it).
    select coalesce(jsonb_agg(to_jsonb(b) order by b.work_order_id), '[]'::jsonb)
      into v_billing
    from public.work_order_billing b
    where b.project_id = p_project_id;
    select coalesce(jsonb_agg(to_jsonb(c) order by c.record_id, c.source), '[]'::jsonb)
      into v_amounts
    from public.work_order_cost_amounts(p_project_id) c;
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'work_order_id', p.work_order_id, 'section_id', p.section_id, 'discipline_id', p.discipline_id,
      'category_id', p.category_id,
      'kind', p.kind, 'value', p.value::text, 'note', p.note
    ) order by p.id), '[]'::jsonb)
      into v_plan
    from public.work_order_plan_lines p
    where p.project_id = p_project_id;
    select coalesce(jsonb_agg(jsonb_build_object('work_order_id', s.work_order_id, 'percent', s.percent)
      order by s.work_order_id), '[]'::jsonb)
      into v_split
    from public.project_shared_cost_splits s
    where s.project_id = p_project_id;
    -- The project-finances projection the plan roll-up takes its project revenue from.
    select public.get_project_finances(p_project_id) into v_finances;
  end if;
  if v_disc then
    select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name)
      order by d.name, d.code), '[]'::jsonb)
      into v_disciplines
    from public.cost_disciplines d
    where d.org_id = (select public.auth_org_id()) and d.archived_at is null;
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      into v_revenue
    from public.project_discipline_revenue(p_project_id) r;
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      into v_earned
    from public.project_work_order_earned_billed(p_project_id) r;
  end if;
  if v_rev then
    select jsonb_build_object('enabled', s.enabled, 'working_weekdays', s.working_weekdays)
      into v_settings
    from public.org_revenue_plan_settings s
    where s.org_id = (select public.auth_org_id());
    select public.project_revenue_plan_vs_actual(p_project_id, null) into v_revenue_plan;
    select public.project_daily_target_vs_actual(p_project_id, null) into v_target;
  end if;

  return jsonb_build_object(
    'workOrders', v_orders, 'billing', v_billing, 'costAmounts', v_amounts, 'planLines', v_plan, 'sharedSplit', v_split, 'finances', v_finances,
    'disciplines', v_disciplines, 'disciplineRevenue', v_revenue, 'earnedBilled', v_earned,
    -- The organisation's own switches these panels gate on (the same rows and function their hooks read).
    'disciplineProfitEnabled', public.get_org_discipline_profit_enabled(),
    'revenueSettings', v_settings, 'revenuePlan', v_revenue_plan, 'dailyTarget', v_target
  );
end
$function$;
