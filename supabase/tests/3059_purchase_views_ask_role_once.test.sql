-- 3059_purchase_views_ask_role_once.test.sql: each purchase view asks for the reader's job role once per request, keeps its row check
-- for the operational manager, and stays a barrier view. Which rows that role reads is proven by 2911_operational_manager_role.
begin;
create extension if not exists pgtap;
select plan(15);
select matches(pg_get_viewdef(('public.' || v)::regclass),
  'SELECT actor_built_in_role\(\) AS actor_built_in_role\) IS DISTINCT FROM ''operational_manager''::text\) OR \(\((project_id IS NOT NULL|procurement_id IS NULL)\) OR', v || ' asks once, then checks the row')
  from unnest(array['equipment_plan_lines_masked', 'procurement_items_masked', 'procurements_masked', 'purchase_orders_masked', 'purchase_requests_masked']) v;
select ok((select reloptions @> array['security_barrier=true', 'security_invoker=false'] from pg_class where oid = ('public.' || v)::regclass), v || ' is still a barrier view')
  from unnest(array['equipment_plan_lines_masked', 'procurement_items_masked', 'procurements_masked', 'purchase_orders_masked', 'purchase_requests_masked']) v;
select ok(not has_table_privilege('anon', 'public.' || v, 'select'), v || ' stays closed to visitors')
  from unnest(array['equipment_plan_lines_masked', 'procurement_items_masked', 'procurements_masked', 'purchase_orders_masked', 'purchase_requests_masked']) v;
select * from finish();
rollback;
