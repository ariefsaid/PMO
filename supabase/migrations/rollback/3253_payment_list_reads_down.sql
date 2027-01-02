-- Rollback of 3253: the three reads are the stubs of 3249 again, and the internal parts go.
create or replace function public.payment_list_candidates(p_list_id uuid, p_search text default null, p_cursor jsonb default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
create or replace function public.payment_list_index(p_cursor jsonb default null, p_limit integer default 200) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
create or replace function public.payment_list_detail(p_list_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
drop function public.payment_list_totals(uuid, uuid);
drop function public.payment_list_line_rows(uuid, uuid[]);
drop function public.payment_list_holds(uuid, uuid[]);
drop function public.payment_list_payable(jsonb, numeric, text, text, boolean, text);
