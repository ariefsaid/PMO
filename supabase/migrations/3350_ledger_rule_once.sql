-- One rule says whether an organisation takes its project cost from an accounting system: org_has_erp_ledger (3220).
-- org_reads_erp_ledger held a second copy. It keeps its check of the active caller, and then it asks the rule for the organisation of that caller.
-- Same answers and access as before. A signed-in person still cannot call org_has_erp_ledger, which takes any organisation.
-- Proof: supabase/tests/3350_ledger_rule_once.test.sql. Rollback: rollback/3350_ledger_rule_once_down.sql.
-- drops: org_reads_erp_ledger() | "return (" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "select public.is_active_member()" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "and exists (" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "select 1 from public.external_org_bindings b" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "where b.org_id = public.auth_org_id()" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "and b.status = 'active'" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "and (b.external_tier = 'erpnext'" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "or (b.external_tier = 'odoo' and b.activated_at is not null and nullif(b.config->>'ledger_basis_at', '') is not null))" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | ")" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | ");" | the same rule, now in the one function that holds it

CREATE OR REPLACE FUNCTION public.org_reads_erp_ledger()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return public.is_active_member() and public.org_has_erp_ledger(public.auth_org_id());                    -- mut:one_ledger_rule
end $function$;
