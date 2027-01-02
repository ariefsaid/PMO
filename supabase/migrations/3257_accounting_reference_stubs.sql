-- Accounting references, export and counts, fourth story: the signature, the answer and the refusals of every function (stubs).
-- Each stub refuses with PR_NOT_BUILT. The part that builds a function restates it with create or replace, keeps the signature, the grants and the
-- three guard calls, and carries this line:
--   -- drops: <signature> | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- The shared rules (grants, error codes, details, purchase and request locks) are in the header of 3231.
-- The same shapes are TypeScript types in pmo-portal/src/lib/paymentRequests/contract.ts.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3257_accounting_reference_stubs_down.sql.

-- ── accounting_reference_set ───────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3258.
-- Who: Finance and Admin.
-- Sets the reference of a request, bill or payment. A blank reference removes it. Each change writes an event.
-- Returns: nothing.
-- Refuses: PR_OFF, PR_ERP_OWNED. An id of another organisation is P0002.
create function public.accounting_reference_set(p_entity_type text, p_entity_id uuid, p_reference text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.accounting_reference_set(text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.accounting_reference_set(text, uuid, text) to authenticated;

-- ── accounting_reference_import_preview ────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3258.
-- Who: Finance and Admin.
-- Says what a save would do with each row and saves nothing. p_rows is [AccountingReferenceImportRow], at most 500 rows.
-- Returns: [{n, case: 'new' | 'changed' | 'unchanged' | 'refused', reason}]. The reasons are number_unknown, reference_blank,
--   reference_too_long and entity_unknown.
-- Refuses: none of its own.
create function public.accounting_reference_import_preview(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.accounting_reference_import_preview(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.accounting_reference_import_preview(jsonb) to authenticated;

-- ── accounting_reference_import_save ───────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3258.
-- Who: Finance and Admin.
-- Saves each good row on its own. A refused row changes nothing.
-- Returns: the same rows as the preview.
-- Refuses: PR_OFF, PR_ERP_OWNED.
create function public.accounting_reference_import_save(p_rows jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.accounting_reference_import_save(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.accounting_reference_import_save(jsonb) to authenticated;

-- ── payment_export_rows ────────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3259.
-- Who: Finance and Admin.
-- One row for each request, bill and payment of the period, at most 1000 rows in a page.
-- Returns: PaymentExportPage: {rows: [PaymentExportRow], next_cursor}. route is request, direct or imported.
-- Refuses: none of its own.
create function public.payment_export_rows(p_from date, p_to date, p_cursor jsonb default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_export_rows(date, date, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.payment_export_rows(date, date, jsonb) to authenticated;

-- ── payment_request_kr_counts ──────────────────────────────────────────────────────────────────────────────
-- Built by: DB-3, 3259.
-- Who: Finance, Executive and Admin.
-- Counts for the month that holds p_month. Imported requests are not counted.
-- Returns: {month, from_request, direct, direct_payments: [{payment_id, procurement_id, recorded_by, job_role, paid_on, amount, currency}],
--   paid_without_document}.
-- Refuses: none of its own.
create function public.payment_request_kr_counts(p_month date) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_kr_counts(date) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_kr_counts(date) to authenticated;
