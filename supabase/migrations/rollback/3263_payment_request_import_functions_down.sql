-- Rollback of 3263: the two functions are the stubs of 3262 again, and the internal parts go. Loaded requests stay.
create or replace function public.payment_request_import_preview(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
create or replace function public.payment_request_import_save(p_rows jsonb, p_batch_id uuid default null, p_allowed_hosts text[] default '{}') returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
drop function public.payment_request_import_store(uuid, uuid, jsonb, uuid, uuid, text);
drop function public.payment_request_import_rows_judged(uuid, jsonb, uuid);
drop function public.payment_request_import_entered(uuid, text, text);
