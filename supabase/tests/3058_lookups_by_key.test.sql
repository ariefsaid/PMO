-- 3058_lookups_by_key.test.sql: a purchase's history is found by one index, and the statement batch updates a plan row by its number.
-- What the batch keeps and refetches is proven by 0321 and 0697, which run against the restated function.
begin;
create extension if not exists pgtap;
select plan(4);
select has_index('public', 'procurement_status_events', 'procurement_status_events_org_procurement_idx', array['org_id', 'procurement_id'], 'LBK-01 one index covers organisation and purchase');
select hasnt_index('public', 'procurement_status_events', 'procurement_status_events_org_id_idx', 'LBK-01 and the organisation-only index is gone');
select is((select count(*)::int from regexp_matches(pg_get_functiondef('public.open_erp_statement_report_batch(uuid,uuid,jsonb)'::regprocedure),
  'update public\.erp_financial_statement_report_pending[^;]*and ordinal=v_pair\.(prior_)?ordinal;', 'g')), 2, 'LBK-02 both copies address the row by its number');
select ok(not has_function_privilege('authenticated', 'public.open_erp_statement_report_batch(uuid,uuid,jsonb)', 'execute'), 'LBK-02 a signed-in person still cannot open a batch');
select * from finish();
rollback;
