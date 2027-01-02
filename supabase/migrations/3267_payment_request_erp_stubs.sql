-- Payment requests in an ERP organisation: the signature, the answer and the refusals of every function (stubs).
-- Each stub refuses with PR_NOT_BUILT. The part that builds a function restates it with create or replace, keeps the signature, the grants and the
-- three guard calls, and carries this line:
--   -- drops: <signature> | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- The shared rules (grants, error codes, details, purchase and request locks) are in the header of 3231.
-- The same shapes are TypeScript types in pmo-portal/src/lib/paymentRequests/contract.ts.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3267_payment_request_erp_stubs_down.sql.

-- ── payment_request_erp_bill_facts ─────────────────────────────────────────────────────────────────────────
-- Built by: ERP part, 3268.
-- Who: the person who gave the Finance approval.
-- The facts that the push command carries. The request id is the command key, so a retry gives the same ERP document.
-- Returns: PaymentRequestErpBillFacts: {request_id, procurement_id, amount, tax_treatment, tax_amount, withheld_type, withheld_amount,
--   invoice_number, invoice_date, currency, description, expense_account (the account of the one line of a request without an order)}.
-- Refuses: PR_NOT_HOLDER, PR_BAD_STATE (the request does not wait for a bill), PR_ERP_NO_ACCOUNT (as the send).
create function public.payment_request_erp_bill_facts(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_erp_bill_facts(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_erp_bill_facts(uuid) to authenticated;

-- ── payment_request_link_erp_bill ──────────────────────────────────────────────────────────────────────────
-- Built by: ERP part, 3268.
-- Called by: the ERP dispatch with the service role.
-- Links a mirrored bill to the approved request with bill_state to_push and sets bill_state done. A repeat of the same link changes
--   nothing.
-- Returns: nothing.
-- Refuses: PR_BILL_MISMATCH (another purchase or another amount), PR_BAD_STATE.
create function public.payment_request_link_erp_bill(p_request_id uuid, p_invoice_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_link_erp_bill(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_link_erp_bill(uuid, uuid) to service_role;

-- ── operator_set_payment_request_erp_ready ─────────────────────────────────────────────────────────────────
-- Built by: ERP part, 3268.
-- Called by: the service role only, run by a person after the proof for that kind passed.
-- Sets ready and proved_at of one ERP kind.
-- Returns: nothing.
-- Refuses: none of its own. Another kind is 23514.
create function public.operator_set_payment_request_erp_ready(p_kind text, p_ready boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.operator_set_payment_request_erp_ready(text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.operator_set_payment_request_erp_ready(text, boolean) to service_role;
