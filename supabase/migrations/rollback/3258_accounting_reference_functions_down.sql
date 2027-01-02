-- Rollback of 3258: the three functions are the stubs of 3257 again, and the internal parts go. Stored references stay.
create or replace function public.accounting_reference_set(p_entity_type text, p_entity_id uuid, p_reference text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
create or replace function public.accounting_reference_import_preview(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
create or replace function public.accounting_reference_import_save(p_rows jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
drop function public.accounting_reference_rows(uuid, jsonb);
drop function public.accounting_reference_store(uuid, text, uuid, text);
