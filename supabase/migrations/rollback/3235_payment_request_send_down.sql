-- Rollback of 3235: each function is the stub of 3231 again and refuses with PR_NOT_BUILT. Roll back the later migrations of the range first.
create or replace function public.payment_request_save_draft(p_fields jsonb, p_request_id uuid default null, p_client_request_id uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_attach(p_request_id uuid, p_path text, p_name text, p_size bigint, p_mime text, p_document_ids uuid[] default '{}', p_replaces_file_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_detach_from_document(p_document_id uuid, p_file_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_send(p_request_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_cancel(p_request_id uuid, p_reason text default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_requests_list(p_filter jsonb default '{}', p_cursor jsonb default null, p_limit integer default 200) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_detail(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_context(p_procurement_id uuid default null, p_project_id uuid default null, p_doc_kind text default null, p_amount numeric default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_may_cancel(p_request_id uuid, p_user uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_channels_shown(p_org uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_subcontract_capture_required(p_procurement_id uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_project_holders(p_request_id uuid) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

drop function public.payment_request_rank(text, text);
drop function public.payment_request_references(uuid);
drop function public.payment_request_detail_checks(uuid, boolean);
drop function public.payment_request_waiting(uuid[]);
drop function public.payment_request_cancel_unused_purchase(uuid, uuid);
drop function public.payment_request_erp_account(public.payment_requests);
drop function public.payment_request_supplier_has_tax_number(uuid);
drop function public.payment_request_supplier_tax_number(uuid);
drop function public.payment_list_open_amounts(uuid, uuid[]);
drop function public.payment_request_draft_answer(uuid);
drop function public.payment_request_take_purchase_facts(public.payment_requests, public.procurements);
drop function public.payment_request_assert_complete(public.payment_requests);
drop function public.payment_request_own_open(uuid);
drop function public.payment_request_follow_documents(uuid, text, numeric);
drop function public.payment_request_erp_one_bill_refusal(uuid, uuid, uuid, boolean);
drop function public.payment_request_live_bill_net(uuid);
drop function public.payment_request_net(numeric, text, numeric);
drop function public.payment_request_log(uuid, text, text, jsonb);
