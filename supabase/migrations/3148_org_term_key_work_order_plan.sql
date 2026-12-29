-- 3148_org_term_key_work_order_plan.sql — "work-order plan" is a nameable term (#2799).
-- The key list is the front-end registry (pmo-portal/src/lib/i18n/terms.registry.json); orgTerms.registry.test.ts fails
-- if the two differ. No policy, grant or existing row changes: the key table stays code-owned reference data.
-- Reversal: supabase/migrations/rollback/3148_org_term_key_work_order_plan_down.sql
insert into public.org_term_keys (term_key) values
  ('workOrderPlan')
on conflict (term_key) do nothing;
