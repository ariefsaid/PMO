-- drops: cost_attribution_project_actuals_scoped(uuid,text) | "join public.budget_category_account_map m on m.org_id = ctx.org_id and m.erp_account = a.account" | The account map joins the materialized engine rows, so the planner cannot rescan the engine per map row.

-- S26d: after 351fb1056 the planner put cost_attribution_allocations on the inner side of the account-map join and
-- rescanned it per map row, so the attribution engine ran six times for one project (2789 test 23). The guards,
-- filters and formulas of 2894 are unchanged; the engine's rows are now materialized once before the map join.
create or replace function public.cost_attribution_project_actuals_scoped(p_project_id uuid, p_fiscal_year text) returns TABLE(category budget_category, n bigint, amount numeric, source_sum numeric, as_of timestamp with time zone)
  language sql stable security definer set search_path = public, pg_temp as $$
  with caller as materialized (
    select public.auth_org_id() as org_id,
           public.auth_role() as role,
           public.is_active_member() as active,
           public.project_money_in_scope(p_project_id) as in_scope
  ), allocated as materialized (   -- 2913: the engine runs once per call, never once per account-map row
    select ctx.org_id, a.account, a.amount, a.as_of
    from caller ctx cross join lateral public.cost_attribution_allocations(ctx.org_id, null, null, p_project_id) a
   where public.assert_not_light()   -- light refusal first, in the form the 2711 sweep requires
     and ctx.active and ctx.in_scope
     and (exists (select 1 from public.cost_attribution_rules r where r.org_id = ctx.org_id and r.is_current)   -- 0721
          or exists (select 1 from public.equipment_costing_settings s where s.org_id = ctx.org_id and s.basis = 'actual_cost')
          or exists (select 1 from public.erp_capture_invoice_assignments x where x.org_id = ctx.org_id and x.undone_at is null and x.decision = 'project'))   -- 0882
     and (p_fiscal_year is null or a.fiscal_year = p_fiscal_year)
     and (a.party_type is distinct from 'Employee' or coalesce(public.holds_spend_approval_authority(ctx.role), false))
     and exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = ctx.org_id)
  )
  select m.category, count(*),
         case when count(*) filter (where a.amount is null or a.amount::text in ('NaN','Infinity','-Infinity')) > 0
              then null else sum(a.amount) end,
         sum(a.amount), max(a.as_of)
    from allocated a
    join public.budget_category_account_map m on m.org_id = a.org_id and m.erp_account = a.account
   group by m.category
$$;
