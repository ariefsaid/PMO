-- Rollback of 3240: the two functions refuse again and the internal parts go. The named people stay in payment_request_step_people. Roll back 3247 to 3241 first.
create or replace function public.payment_request_step_people_save(p_step text, p_user_ids uuid[], p_expected_user_ids uuid[] default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_refresh_holders() returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

drop function public.payment_request_recompute_holders(uuid, uuid);
drop function public.payment_request_open_step(uuid, text);
drop function public.payment_request_notify_stuck(uuid);
drop function public.payment_request_notify(uuid, uuid[], text, text, text);
drop function public.payment_request_log(uuid, text, text, jsonb);
drop function public.payment_request_refresh_readers(uuid);
drop function public.payment_request_actor_reads(uuid);
drop function public.payment_request_person_may_decide(text, uuid);
drop function public.payment_request_step_holders(uuid, text);
drop function public.payment_request_step_team(uuid, text);
drop index public.payment_request_files_request_idx;
drop index public.payment_request_steps_waiting_idx;
drop index public.payment_request_steps_request_idx;
drop index public.payment_requests_procurement_idx;
