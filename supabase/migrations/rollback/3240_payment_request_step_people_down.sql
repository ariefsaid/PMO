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
create or replace function public.payment_request_step_holders(p_request_id uuid, p_step text) returns uuid[]
  language plpgsql stable set search_path = public, pg_temp as $$
declare r public.payment_requests; v_ids uuid[]; v_from text := case p_step when 'fast_track' then 'finance' else p_step end;
begin
  if p_step = 'project' then return public.payment_request_project_holders(p_request_id); end if;
  select * into r from public.payment_requests x where x.id = p_request_id;
  v_ids := array(select s.user_id from public.payment_request_step_people s where s.org_id = r.org_id and s.step = v_from);
  if cardinality(v_ids) = 0 then v_ids := array(select p.id from public.profiles p where p.org_id = r.org_id and p.role = 'Finance'); end if;
  if p_step = 'fast_track' then v_ids := v_ids || array(select p.id from public.profiles p where p.org_id = r.org_id and p.role = 'Executive'); end if;
  return array(select distinct x from unnest(v_ids) x where x is distinct from r.requester_id and public.payment_request_person_may_hold(x)   -- mut:check_holder
                  and (r.project_id is not null or not exists (select 1 from public.profiles p where p.id = x and p.built_in_role = 'operational_manager')) order by x);  -- mut:check_overhead
end $$;
revoke all on function public.payment_request_step_holders(uuid, text) from public, anon, authenticated, service_role;
drop function public.payment_request_step_team(uuid, text);
