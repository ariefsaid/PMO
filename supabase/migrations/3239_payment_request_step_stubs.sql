-- Payment requests, second story: the signature, the answer and the refusals of every function (stubs).
-- Each stub refuses with PR_NOT_BUILT. The part that builds a function restates it with create or replace, keeps the signature, the grants and the
-- three guard calls, and carries this line:
--   -- drops: <signature> | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- The shared rules (grants, error codes, details, purchase and request locks) are in the header of 3231.
-- The same shapes are TypeScript types in pmo-portal/src/lib/paymentRequests/contract.ts.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3239_payment_request_step_stubs_down.sql.

-- ── payment_request_decide ─────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3241.
-- Who: a holder of the step who still passes payment_request_person_may_hold; for the project step an approver of the spend route, or an
--   Admin with an audit entry.
-- p_decision is approve or return. p_seen is the text that payment_request_detail gave with the step. It names the values that the person read.
-- p_tax_type (pph23, pph4_2 or null) and p_tax_amount belong to the tax step only. A return needs a
--   comment.
-- The Finance approval and the fast track check make the one bill in the same transaction. In an ERP organisation bill_state becomes
--   to_push. When the received value no longer covers a request whose project step was skipped, the Finance approval opens that step instead: the
--   status stays waiting and opened_steps names the project.
-- Returns: {request_id, status, bill_id, bill_state, opened_steps: [step]}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_SELF, PR_NOT_HOLDER, PR_SECOND_PERSON, PR_GATE, PR_PURCHASE_UNKNOWN, PR_ABOVE_APPROVED,
--   PR_COMMENT_REQUIRED (a return, or a supplier without a tax number), PR_BAD_STATE, PR_CHANGED (p_seen is not the text of now), PR_MISSING_DOCUMENT, PR_CURRENCY,
--   PR_SUBCONTRACT_CAPTURE, PR_NEEDS_SUPPLIER.
create function public.payment_request_decide(p_step_id uuid, p_decision text, p_seen text, p_comment text default null, p_tax_type text default null, p_tax_amount numeric default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_decide(uuid, text, text, text, text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_decide(uuid, text, text, text, text, numeric) to authenticated;

-- ── payment_request_record_match_lines ─────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3241.
-- Who: a holder of the documents step, or of the Finance step when the documents check is off.
-- Replaces the lines kept on the request. p_lines is [{item_id, quantity, rate}]. p_seen is the text of the step that the caller opened.
-- Returns: the text of the step with these lines, for the decision that follows.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_NOT_HOLDER, PR_BAD_STATE, PR_MATCH_OFF (match off, subcontract, record-only or ERP), PR_MATCH_LINE (an
--   item that is not on the purchase, or unreadable lines), PR_CHANGED.
create function public.payment_request_record_match_lines(p_request_id uuid, p_lines jsonb, p_seen text) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_record_match_lines(uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_record_match_lines(uuid, jsonb, text) to authenticated;

-- ── payment_request_step_people_save ───────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3240.
-- Who: Admin.
-- Names the people of documents, tax or finance. An empty list returns to the default: the active Finance members. p_expected_user_ids is
--   the list that the caller opened. It refreshes the holders of the waiting steps.
-- It does not need the switch to be on.
-- Returns: {step, user_ids, stuck_request_ids}.
-- Refuses: PR_CHANGED, PR_CANNOT_HOLD (a person who fails payment_request_person_may_hold; details {name}).
create function public.payment_request_step_people_save(p_step text, p_user_ids uuid[], p_expected_user_ids uuid[] default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_step_people_save(text, uuid[], uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_step_people_save(text, uuid[], uuid[]) to authenticated;

-- ── payment_request_refresh_holders ────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3240.
-- Who: Admin.
-- Computes the holders of every waiting step of the organisation again. The Admins get one notice for a request that has no holder left.
-- Returns: {updated, stuck_request_ids}.
-- Refuses: PR_OFF, PR_ERP_OWNED.
create function public.payment_request_refresh_holders() returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_refresh_holders() from public, anon, authenticated, service_role;
grant execute on function public.payment_request_refresh_holders() to authenticated;

-- ── payment_request_take_over ──────────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3241.
-- Who: Finance.
-- The caller becomes the requester of a returned request whose requester is no longer active. Each step that the caller decided is asked again at
--   the next send. An earlier requester stays barred from paying the bill.
-- Returns: nothing.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_BAD_STATE, PR_REQUESTER_ACTIVE.
create function public.payment_request_take_over(p_request_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_take_over(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_take_over(uuid) to authenticated;

-- ── payment_request_link_order ─────────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3241.
-- Who: Finance.
-- Moves the request from the purchase it made to the real order and repeats the check against the approved total. The purchase it made is cancelled
--   when payment_request_cancel would cancel it too. The project approval stays while its facts are the same, and the documents check repeats.
-- Returns: {request_id, procurement_id, previous_purchase: 'cancelled' | 'kept'}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_BAD_STATE, PR_ORDER_MISMATCH (another supplier or project), PR_ORDER_NOT_APPROVED, PR_NEEDS_SUPPLIER,
--   PR_ABOVE_APPROVED, PR_GATE, PR_PURCHASE_UNKNOWN, PR_SUBCONTRACT_CAPTURE, PR_CURRENCY, PR_ERP_ONE_BILL.
create function public.payment_request_link_order(p_request_id uuid, p_procurement_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_link_order(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_link_order(uuid, uuid) to authenticated;

-- ── payment_request_move_route ─────────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3242.
-- Who: a person who may do the fast track check.
-- Moves a waiting request to fast_track, or back to normal or urgent. Earlier decisions stay valid.
-- Returns: {request_id, handling, opened_steps: [step]}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_BAD_STATE, PR_REASON_REQUIRED, PR_FAST_OFF, PR_FAST_ERP, PR_NOT_HOLDER.
create function public.payment_request_move_route(p_request_id uuid, p_handling text, p_reason text) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_move_route(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_move_route(uuid, text, text) to authenticated;

-- ── payment_request_set_first_payment_tax ──────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3242.
-- Who: Finance and Admin.
-- Writes the withheld type (pph23, pph4_2 or null for none) and amount on a fast track bill and sets tax_confirmed_at. It can change them
--   while the bill has no payment. It does not need the switch to be on, so that a fast track bill can still be paid.
-- Returns: nothing.
-- Refuses: PR_ERP_OWNED, PR_BAD_STATE (not a fast track bill, or it has a payment), PR_TAX_TYPE, and the codes of
--   payment_request_payer_refusal except PR_TAX_NOT_CHOSEN.
create function public.payment_request_set_first_payment_tax(p_invoice_id uuid, p_withheld_type text default null, p_withheld_amount numeric default 0) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_set_first_payment_tax(uuid, text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_set_first_payment_tax(uuid, text, numeric) to authenticated;

-- ── payment_request_fast_track_bills ───────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3242.
-- Who: Finance, Executive and Admin.
-- The unpaid fast track bills, at most 1,001 rows. Payables asks it beside its own read. It does not need the switch to be on.
-- Returns: [{invoice_id, procurement_id, request_id, number, tax_confirmed, estimated_withheld, estimated_withheld_type}]. The estimate is
--   null when the supplier has no default rate.
-- Refuses: none of its own.
create function public.payment_request_fast_track_bills() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_fast_track_bills() from public, anon, authenticated, service_role;
grant execute on function public.payment_request_fast_track_bills() to authenticated;

-- ── payment_request_bill_files ─────────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3246.
-- Who: a reader of the purchase and of the request.
-- The files of the requests behind the bills of one purchase. They are read, not copied.
-- Returns: [{invoice_id, request_id, number, file_id, path, name, size, mime, uploaded_at}].
-- Refuses: none of its own.
create function public.payment_request_bill_files(p_procurement_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_bill_files(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_bill_files(uuid) to authenticated;

-- ── payment_request_payer_refusal ──────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3243.
-- Called by: the trigger on payments, the payment functions, and the ERP dispatch with the service role.
-- Whether p_actor may pay this bill. A null p_invoice_id means the payment covers every live bill of the purchase that has a request. A
--   bill with no request always answers null. Admin is not exempt and the switch is not read.
-- Returns: the refusal as CODE: sentence, or null.
-- Refuses: it returns PR_PAYER_REQUESTER, PR_PAYER_APPROVER, PR_TAX_NOT_CHOSEN or PR_BILL_PENDING. It raises none.
create function public.payment_request_payer_refusal(p_procurement_id uuid, p_invoice_id uuid, p_actor uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_payer_refusal(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_payer_refusal(uuid, uuid, uuid) to service_role;

-- ── payment_request_make_bill ──────────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3241.
-- Called by: payment_request_decide only.
-- Inserts the one bill of the request and its match lines, under the lock that the caller holds.
-- Returns: the id of the bill.
-- Refuses: PR_SUBCONTRACT_CAPTURE, PR_GATE, PR_PURCHASE_UNKNOWN, PR_BAD_STATE.
create function public.payment_request_make_bill(p_request_id uuid) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_make_bill(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_received_value ─────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3241.
-- Called by: the skip rule of the project approval and payment_request_detail.
-- Received quantity times item rate, over receipts that are not cancelled. A purchase without receipt lines answers 0.
-- Returns: the value in the currency of the purchase.
-- Refuses: none.
create function public.payment_request_received_value(p_procurement_id uuid) returns numeric
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_received_value(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_step_facts ─────────────────────────────────────────────────────────────────────────────
-- Built by: DB-2, 3241.
-- Called by: payment_request_send and payment_request_decide.
-- The hash of the facts that one step decides on.
-- Returns: the hash.
-- Refuses: none.
create function public.payment_request_step_facts(p_request_id uuid, p_step text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_step_facts(uuid, text) from public, anon, authenticated, service_role;
