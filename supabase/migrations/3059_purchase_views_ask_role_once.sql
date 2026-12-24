-- The purchase reads asked for the reader's job role once per row. Each view now asks once per request, as the tables' own
-- policies already do, and runs the row check only for the one role it can refuse. Who may read which row is unchanged:
-- both row checks begin with this same condition and allow the row when it holds.
do $$
declare v text; d text; n text;
begin
  foreach v in array array['equipment_plan_lines_masked', 'procurement_items_masked', 'procurements_masked', 'purchase_orders_masked', 'purchase_requests_masked'] loop
    d := pg_get_viewdef(format('public.%I', v)::regclass);
    n := regexp_replace(d, '(actor_sees_(?:spend|procurement)\([^)]*\))', '((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM ''operational_manager''::text) OR \1)', 'g');
    if n = d then raise exception '% does not hold the expected check', v; end if;
    execute format('create or replace view public.%I with (security_invoker = false, security_barrier = true) as %s', v, n);
  end loop;
end $$;
