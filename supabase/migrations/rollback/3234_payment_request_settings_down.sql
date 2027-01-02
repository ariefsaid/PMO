-- Rollback of 3234: each function is the stub of 3231 again and refuses with PR_NOT_BUILT. Roll back the later migrations of the range first.
create or replace function public.set_payment_request_settings(p_enabled boolean default null, p_number_prefix text default null, p_number_width integer default null, p_next_number bigint default null, p_skip_project_approval boolean default null, p_documents_check_on boolean default null, p_tax_check_on boolean default null, p_fast_track_enabled boolean default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_required_document_save(p_kind text, p_name text, p_min_amount numeric default null, p_note text default '', p_tax_document boolean default false, p_sort integer default 0, p_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_required_document_archive(p_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_settings_read() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_mint_number(p_org uuid) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

drop function public.payment_request_highest_number(uuid, text);
