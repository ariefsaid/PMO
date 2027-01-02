-- Rollback of 3241: the functions refuse again and the internal parts go. The requests, steps, match lines and bills stay. Roll back 3247 to 3242 first.
create or replace function public.payment_request_decide(p_step_id uuid, p_decision text, p_seen text, p_comment text default null, p_tax_type text default null, p_tax_amount numeric default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_record_match_lines(p_request_id uuid, p_lines jsonb, p_seen text) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_take_over(p_request_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_link_order(p_request_id uuid, p_procurement_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_make_bill(p_request_id uuid) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_received_value(p_procurement_id uuid) returns numeric
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_step_facts(p_request_id uuid, p_step text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

drop function public.payment_request_bill_push(uuid, boolean);
drop function public.payment_request_received_items(uuid);
drop function public.payment_request_similar_bills(uuid);
drop function public.payment_request_step_seen(uuid, text);
drop function public.payment_request_approves_purchase(boolean, numeric, numeric);
drop function public.payment_request_requested_by(uuid, uuid);
drop function public.payment_request_assert_bill_fits(uuid, uuid);
drop function public.payment_request_assert_tax(text, numeric, numeric);
drop function public.payment_request_open_next(uuid, boolean);
drop function public.payment_request_project_covered(uuid);
drop function public.payment_request_received_covers(uuid);
drop function public.payment_request_current_steps(uuid);
drop function public.payment_request_lock(uuid);

create or replace function public.payment_request_detail_checks(p_request_id uuid, p_paused boolean) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('match_lines', '[]'::jsonb, 'received_items', '[]'::jsonb, 'similar_bills', '[]'::jsonb, 'order_comparison', null,
    'bill_push', null, 'tax_choice', null, 'received_value_missing', false, 'seen', '{}'::jsonb,
    'may', jsonb_build_object('decide_step_id', null, 'fast_track_blocked', null, 'record_match_lines', false, 'take_over', false, 'link_order', false, 'move_route', false, 'set_first_payment_tax', false))
$$;
