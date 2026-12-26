-- Restores the rules from before 3098: one function call for every row.
alter policy opm_no_overhead on public.procurements using (
  (select public.actor_built_in_role()) is distinct from 'operational_manager'
  or public.actor_sees_spend(project_id, requested_by_id));
alter policy opm_no_overhead on public.expense_claims using (
  (select public.actor_built_in_role()) is distinct from 'operational_manager'
  or public.actor_sees_spend(project_id, claimant_id));
do $$
declare v text; d text; n text;
begin
  foreach v in array array['equipment_plan_lines_masked', 'procurement_items_masked', 'procurements_masked', 'purchase_orders_masked', 'purchase_requests_masked'] loop
    d := pg_get_viewdef(format('public.%I', v)::regclass);
    n := regexp_replace(d, '(''operational_manager''::text\) OR )\(\(project_id IS NOT NULL\) OR \(requested_by_id = \( SELECT (auth\.)?uid\(\) AS uid\)\)\)', '\1actor_sees_spend(project_id, requested_by_id)');
    n := regexp_replace(n, '\(\(procurement_id IS NULL\) OR \(procurement_id IN \( SELECT (public\.)?rule_project_or_own_procurements\(\) AS rule_project_or_own_procurements\)\)\)', 'actor_sees_procurement(procurement_id)');
    if n = d then raise exception '% does not hold the expected check', v; end if;
    execute format('create or replace view public.%I with (security_invoker = false, security_barrier = true) as %s', v, n);
  end loop;
end $$;
