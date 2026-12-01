-- 2957_project_work_order_panels.sql — one caller-scoped read for the money panels under a project's Orders table.
-- Reversal: rollback/2957_project_work_order_panels_down.sql.
-- Acceptance: AC-PERF-3249-A (parity per role) · -B (flags) · -C (refusals/tenancy) · -D (invoker, grant) · -E (one read,
-- fallback) · -F (fallback path) — owner: this file's pgTAP suite and the Orders-tab unit tests.
--
-- The Orders tab renders plan-versus-actual, profit per discipline, the revenue plan, earned-versus-billed and the daily
-- target under its table. Each panel used to fan out for itself: plan versus actual alone read the work orders, the
-- work-order billing view, the cost amounts function, the project finances function, the plan lines and the shared
-- split, and the other panels added the discipline list, the discipline revenue, the earned/billed roll-up, the revenue
-- settings, the revenue plan and the daily target — thirteen data reads before a panel painted (#3249, "less work per
-- open"). This function answers them in ONE call.
--
-- Security: `security invoker`, no definer. Every section calls the SAME function or reads the SAME table/view the page
-- reads today, under the caller's own role and RLS; nothing is re-implemented and no row is filtered that the source does
-- not filter. A section whose inner function refuses the caller fails the whole call, and the client falls back to the
-- per-panel reads it made before, so a refused reader loses nothing; the panels also ask the same right before they start
-- this call, so a role the inner guards refuse is never one request worse. The flags only SKIP work the panels skip too,
-- and cannot widen access because every inner gate re-checks the caller. `org_id` is never taken from the client.
--
-- The composition is only as narrow as its weakest inner gate, and this function adds no gate of its own: the money
-- sections are exactly as narrow as `get_project_finances` (2894: `project_money_in_scope`) and the two discipline reads
-- plus both revenue reads (`dsr_may_see_revenue`, 1041). A future restatement of either guard must be reviewed against
-- this function, because it inherits their verdict by calling them and never by re-deriving it.

create or replace function public.project_work_order_panels(
  p_project_id uuid,
  p_include_cost boolean default false,
  p_include_discipline boolean default false,
  p_include_revenue boolean default false
) returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public, pg_temp
as $fn$
declare
  v_cost boolean := coalesce(p_include_cost, false);
  v_disc boolean := coalesce(p_include_discipline, false);
  v_rev boolean := coalesce(p_include_revenue, false);
begin
  if p_project_id is null then
    raise exception 'project_work_order_panels: project is required' using errcode = '22004';
  end if;

  return jsonb_build_object(
    -- The plan-versus-actual roll-up's own work-order rows: the same facts it reads off the record. Only a caller the
    -- plan panel reads for gets them (and the money rows below): every section here is money.
    'workOrders', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', w.id, 'wo_number', w.wo_number, 'title', w.title, 'status', w.status, 'currency', w.currency
      ) order by w.id), '[]'::jsonb)
      from public.work_orders w
      where w.project_id = p_project_id
    ) end,
    -- The shipped per-work-order billing view (the page's own revenue read; the caller's RLS scopes it).
    'billing', case when v_cost then (
      select coalesce(jsonb_agg(to_jsonb(b) order by b.work_order_id), '[]'::jsonb)
      from public.work_order_billing b
      where b.project_id = p_project_id
    ) end,
    'costAmounts', case when v_cost then (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.record_id, c.source), '[]'::jsonb)
      from public.work_order_cost_amounts(p_project_id) c
    ) end,
    'planLines', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'work_order_id', p.work_order_id, 'section_id', p.section_id, 'discipline_id', p.discipline_id,
        'kind', p.kind, 'value', p.value::text, 'note', p.note
      ) order by p.id), '[]'::jsonb)
      from public.work_order_plan_lines p
      where p.project_id = p_project_id
    ) end,
    'sharedSplit', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object('work_order_id', s.work_order_id, 'percent', s.percent)
        order by s.work_order_id), '[]'::jsonb)
      from public.project_shared_cost_splits s
      where s.project_id = p_project_id
    ) end,
    -- The project-finances projection the plan roll-up takes its project revenue from.
    'finances', case when v_cost then (select public.get_project_finances(p_project_id)) end,
    'disciplines', case when v_disc then (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name)
        order by d.name, d.code), '[]'::jsonb)
      from public.cost_disciplines d
      where d.org_id = public.auth_org_id() and d.archived_at is null
    ) end,
    'disciplineRevenue', case when v_disc then (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from public.project_discipline_revenue(p_project_id) r
    ) end,
    'earnedBilled', case when v_disc then (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from public.project_work_order_earned_billed(p_project_id) r
    ) end,
    -- The organisation's own switches these panels gate on (the same rows and function their hooks read).
    'disciplineProfitEnabled', public.get_org_discipline_profit_enabled(),
    'revenueSettings', case when v_rev then (
      select jsonb_build_object('enabled', s.enabled, 'working_weekdays', s.working_weekdays)
      from public.org_revenue_plan_settings s
      where s.org_id = public.auth_org_id()
    ) end,
    'revenuePlan', case when v_rev then (select public.project_revenue_plan_vs_actual(p_project_id, null)) end,
    'dailyTarget', case when v_rev then (select public.project_daily_target_vs_actual(p_project_id, null)) end
  );
end
$fn$;

revoke all on function public.project_work_order_panels(uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.project_work_order_panels(uuid, boolean, boolean, boolean) to authenticated;
