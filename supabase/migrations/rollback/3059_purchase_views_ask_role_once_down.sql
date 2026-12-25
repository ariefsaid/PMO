do $$
declare v text; d text; n text;
begin
  foreach v in array array['equipment_plan_lines_masked', 'procurement_items_masked', 'procurements_masked', 'purchase_orders_masked', 'purchase_requests_masked'] loop
    d := pg_get_viewdef(format('public.%I', v)::regclass);
    n := regexp_replace(d, '\(\(\( SELECT actor_built_in_role\(\) AS actor_built_in_role\) IS DISTINCT FROM ''operational_manager''::text\) OR (actor_sees_(?:spend|procurement)\([^)]*\))\)', '\1', 'g');
    if n = d then raise exception '% does not hold the expected check', v; end if;
    execute format('create or replace view public.%I with (security_invoker = false, security_barrier = true) as %s', v, n);
  end loop;
end $$;
