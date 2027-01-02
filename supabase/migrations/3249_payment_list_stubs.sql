-- Payment lists, third story: the signature, the answer and the refusals of every function (stubs).
-- Each stub refuses with PR_NOT_BUILT. The part that builds a function restates it with create or replace, keeps the signature, the grants and the
-- three guard calls, and carries this line:
--   -- drops: <signature> | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- The shared rules (grants, error codes, details, purchase and request locks) are in the header of 3231.
-- The same shapes are TypeScript types in pmo-portal/src/lib/paymentRequests/contract.ts.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3249_payment_list_stubs_down.sql.

-- ── payment_list_create ────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Makes an empty draft list.
-- Returns: the id of the list.
-- Refuses: PR_OFF, PR_ERP_OWNED.
create function public.payment_list_create(p_title text, p_planned_date date default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_create(text, date) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_create(text, date) to authenticated;

-- ── payment_list_add_from_purchases ────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Adds every live bill of the purchases that has an open amount and is on no other open list.
-- Returns: {added, purchases, skipped: [{invoice_id, procurement_id, title, number, reason: 'on_other_list' | 'nothing_open' | 'not_live',
--   list_title}]}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE.
create function public.payment_list_add_from_purchases(p_list_id uuid, p_purchase_ids uuid[]) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_add_from_purchases(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_add_from_purchases(uuid, uuid[]) to authenticated;

-- ── payment_list_add_items ─────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Adds the single bills and claims chosen in the picker. p_items is [{source_kind, source_id}].
-- Returns: {added, skipped: [{source_kind, source_id, title, number, reason, list_title}]}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE.
create function public.payment_list_add_items(p_list_id uuid, p_items jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_add_items(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_add_items(uuid, jsonb) to authenticated;

-- ── payment_list_remove ────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Takes a line off a draft or recalled list, so the bill can go on another list.
-- Returns: nothing.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE.
create function public.payment_list_remove(p_line_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_remove(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_remove(uuid) to authenticated;

-- ── payment_list_move ──────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Puts a line at a position. The other lines keep their order.
-- Returns: nothing.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE.
create function public.payment_list_move(p_line_id uuid, p_position integer) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_move(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_move(uuid, integer) to authenticated;

-- ── payment_list_set_date ──────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Sets or clears the planned date of one line.
-- Returns: nothing.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE.
create function public.payment_list_set_date(p_line_id uuid, p_planned_date date) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_set_date(uuid, date) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_set_date(uuid, date) to authenticated;

-- ── payment_list_set_planned_date ─────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Sets or clears the planned date of a list that is not sent.
-- Returns: nothing.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE.
create function public.payment_list_set_planned_date(p_list_id uuid, p_planned_date date) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_set_planned_date(uuid, date) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_set_planned_date(uuid, date) to authenticated;

-- ── payment_list_send ──────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Sends the list to one Executive or Admin, who decides it.
-- Returns: {list_id, status}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE, PR_LIST_EMPTY, PR_LIST_DECIDER (the sender, the requester of a line, or not Executive or
--   Admin).
create function public.payment_list_send(p_list_id uuid, p_decider_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_send(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_send(uuid, uuid) to authenticated;

-- ── payment_list_recall ────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: Finance.
-- Takes a sent list back before it is decided.
-- Returns: {list_id, status}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE.
create function public.payment_list_recall(p_list_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_recall(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_recall(uuid) to authenticated;

-- ── payment_list_decide ────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: the decider of the list.
-- p_decision is pay or not_now. A Not now line becomes inactive. The answer carries the status of the list after the decision.
-- Returns: {line_id, list_id, status, undecided}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE, PR_LIST_DECIDER.
create function public.payment_list_decide(p_line_id uuid, p_decision text, p_comment text default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_decide(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_decide(uuid, text, text) to authenticated;

-- ── payment_list_mark_rest_pay ─────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Who: the decider of the list.
-- Marks every undecided line Pay.
-- Returns: {list_id, status, marked}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE, PR_LIST_DECIDER.
create function public.payment_list_mark_rest_pay(p_list_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_mark_rest_pay(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_mark_rest_pay(uuid) to authenticated;

-- ── payment_list_record_payment ────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3252.
-- Who: Finance and Admin.
-- Pays one line, all or a part of it. It never uses the Paid transition of the purchase. The line stays active until nothing is open.
-- Returns: {payment_id, line_open_amount, list_status}. payment_id is null for a claim.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_LIST_STATE, PR_LIST_NOT_DECIDED, PR_LIST_NOT_PAY, PR_BILL_OVER_OPEN, PR_GATE, PR_PURCHASE_UNKNOWN, the
--   codes of payment_request_payer_refusal, and every refusal of create_payment or transition_expense_claim.
create function public.payment_list_record_payment(p_line_id uuid, p_date date, p_reference text, p_amount numeric) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_record_payment(uuid, date, text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_record_payment(uuid, date, text, numeric) to authenticated;

-- ── payment_list_candidates ────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3253.
-- Who: Finance.
-- The bills and approved claims that can go on the list, one row for each, at most 1000 rows in a page.
-- Returns: PaymentListCandidatePage: {rows: [PaymentListCandidate], next_cursor}. hold is held, sibling_held or null.
-- Refuses: none of its own.
create function public.payment_list_candidates(p_list_id uuid, p_search text default null, p_cursor jsonb default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_candidates(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_candidates(uuid, text, jsonb) to authenticated;

-- ── payment_list_index ─────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3253.
-- Who: Finance, Executive and Admin; the decider and the sender of a list.
-- One page of the lists, newest first.
-- Returns: PaymentListIndexPage: {rows: [PaymentListIndexRow], paused, next_cursor}.
-- Refuses: none of its own.
create function public.payment_list_index(p_cursor jsonb default null, p_limit integer default 200) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_index(jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_index(jsonb, integer) to authenticated;

-- ── payment_list_detail ────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3253.
-- Who: a reader of the list.
-- The list, its lines and its totals. Each amount is what the supplier still receives after withheld tax. Totals are for each currency,
--   project and channel.
-- Returns: PaymentListDetail: {list, lines: [PaymentListLine], totals, events, decider_choices, paused, may}.
-- Refuses: none of its own. Not a reader: P0002.
create function public.payment_list_detail(p_list_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_list_detail(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_list_detail(uuid) to authenticated;

-- ── payment_request_bill_open_amount ───────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3251.
-- Called by: the list functions.
-- Bill gross less withheld tax, less its Paid payments. A Paid payment without a bill applies to the oldest live bills of the purchase
--   first.
-- Returns: the open amount in the currency of the bill.
-- Refuses: none.
create function public.payment_request_bill_open_amount(p_invoice_id uuid) returns numeric
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_bill_open_amount(uuid) from public, anon, authenticated, service_role;
