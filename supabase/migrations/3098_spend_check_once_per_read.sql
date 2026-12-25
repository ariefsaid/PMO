-- The Operational Manager check on purchases and claims runs once per read, not once per row (#3757).
-- Two read rules and the five purchase views called actor_sees_spend or actor_sees_procurement for every row. At 5,000 purchases one
-- read took about 325 ms for that role. It takes about 2 ms now. The rule has already asked for the role, so only the row's own part is
-- left: the record has a project, or this person raised it. For the records of a purchase the views ask rule_project_or_own_procurements()
-- (3097), which returns the purchases that pass the same check and runs as the reader, as actor_sees_procurement does.
-- Who sees which row does not change: 3098_spend_check_once_per_read.test.sql. Rollback: rollback/3098_spend_check_once_per_read_down.sql.
alter policy opm_no_overhead on public.procurements using (
  (select public.actor_built_in_role()) is distinct from 'operational_manager'
  or project_id is not null or requested_by_id = (select auth.uid()));
alter policy opm_no_overhead on public.expense_claims using (
  (select public.actor_built_in_role()) is distinct from 'operational_manager'
  or project_id is not null or claimant_id = (select auth.uid()));
do $$
declare v text; d text; n text;
begin
  foreach v in array array['equipment_plan_lines_masked', 'procurement_items_masked', 'procurements_masked', 'purchase_orders_masked', 'purchase_requests_masked'] loop
    d := pg_get_viewdef(format('public.%I', v)::regclass);
    n := replace(d, 'actor_sees_spend(project_id, requested_by_id)', '((project_id IS NOT NULL) OR (requested_by_id = ( SELECT auth.uid() AS uid)))');
    n := replace(n, 'actor_sees_procurement(procurement_id)', '((procurement_id IS NULL) OR (procurement_id IN ( SELECT public.rule_project_or_own_procurements())))');
    if n = d or n ~ 'actor_sees_(spend|procurement)' then raise exception '% does not hold the expected check', v; end if;
    execute format('create or replace view public.%I with (security_invoker = false, security_barrier = true) as %s', v, n);
  end loop;
end $$;
