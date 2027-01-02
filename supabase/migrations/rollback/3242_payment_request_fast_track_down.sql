-- Rollback of 3242: the three functions refuse again. Roll back 3247 first.
create or replace function public.payment_request_move_route(p_request_id uuid, p_handling text, p_reason text) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_set_first_payment_tax(p_invoice_id uuid, p_withheld_type text default null, p_withheld_amount numeric default 0) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_fast_track_bills() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_detail_checks(p_request_id uuid, p_paused boolean) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('match_lines', '[]'::jsonb, 'similar_bills', '[]'::jsonb, 'order_comparison', null,
    'may', jsonb_build_object('decide_step_id', null, 'record_match_lines', false, 'take_over', false, 'link_order', false, 'move_route', false, 'set_first_payment_tax', false))
$$;
