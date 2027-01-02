-- Payment request history, fifth story: the signature, the answer and the refusals of every function (stubs).
-- Each stub refuses with PR_NOT_BUILT. The part that builds a function restates it with create or replace, keeps the signature, the grants and the
-- three guard calls, and carries this line:
--   -- drops: <signature> | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- The shared rules (grants, error codes, details, purchase and request locks) are in the header of 3231.
-- The same shapes are TypeScript types in pmo-portal/src/lib/paymentRequests/contract.ts.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3262_payment_request_import_stubs_down.sql.

-- ── payment_request_import_preview ─────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3263.
-- Who: Admin.
-- Says what a save would do with each row and saves nothing. p_rows is [PaymentHistoryImportRow], at most 500 rows.
-- Returns: [{n, case: 'new' | 'unchanged' | 'refused' | 'left_out', reason, warning}]. The reasons are duplicate_in_file, number_taken,
--   status_unknown, date_unreadable, project_unknown, amount_invalid, currency_invalid, required_blank, text_too_long and already_entered.
--   warning is number_ahead_of_counter or null.
-- Refuses: none of its own.
create function public.payment_request_import_preview(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_import_preview(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_import_preview(jsonb) to authenticated;

-- ── payment_request_import_save ────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3263.
-- Who: Admin.
-- Saves each good row on its own. A null p_batch_id starts a batch; the next chunks of the file send the id of the answer.
-- Returns: {batch_id, rows: as the preview}.
-- Refuses: PR_OFF, PR_ERP_OWNED.
create function public.payment_request_import_save(p_rows jsonb, p_batch_id uuid default null, p_allowed_hosts text[] default '{}') returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_import_save(jsonb, uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_import_save(jsonb, uuid, text[]) to authenticated;

-- ── payment_request_import_result ──────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3264.
-- Who: Admin.
-- The outcome of every source row, the links that were not reached and the totals of each project.
-- Returns: PaymentHistoryImportResult: {batch_id, rows: [{n, source_row_id, outcome, reason, request_id}], links: [{request_id, number,
--   url, reason}], totals: [{project_code, currency, source_amount, stored_amount}]}.
-- Refuses: none of its own.
create function public.payment_request_import_result(p_batch_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_import_result(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_import_result(uuid) to authenticated;
