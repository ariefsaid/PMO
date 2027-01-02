-- Rollback of 3241: the functions refuse again and the internal parts go. The requests, steps, match lines and bills stay. Roll back 3247 to 3242 first.
create or replace function public.payment_request_decide(p_step_id uuid, p_decision text, p_comment text default null, p_tax_type text default null, p_tax_amount numeric default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_record_match_lines(p_request_id uuid, p_lines jsonb, p_expected jsonb default null) returns void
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

-- The parts of 3235 that this migration restated.
create function public.payment_request_step_valid(p_request_id uuid, p_step text) returns boolean
  language plpgsql stable set search_path = public, pg_temp as $$
declare s public.payment_request_steps;
begin
  select * into s from public.payment_request_steps x where x.request_id = p_request_id and x.step = p_step and x.status not in ('not_used', 'cancelled')
   order by x.round desc, x.opened_at desc, x.decided_at desc nulls last limit 1;
  if s.status is distinct from 'done' or s.facts_hash is null then return false; end if;
  return coalesce(s.facts_hash = public.payment_request_step_facts(p_request_id, p_step), false);                                       -- mut:facts_changed
exception when feature_not_supported then return false;   -- the facts cannot be read: the step is decided again
end $$;
revoke all on function public.payment_request_step_valid(uuid, text) from public, anon, authenticated, service_role;
create or replace function public.payment_request_open_steps(p_request_id uuid) returns text[]
  language plpgsql volatile set search_path = public, pg_temp as $$
declare r public.payment_requests; s public.payment_request_settings; v_open text[]; v_want text[] := '{}'; v_done text[] := '{}'; v_step text; v_ids uuid[]; v_id uuid;
begin
  select * into r from public.payment_requests x where x.id = p_request_id;
  select * into s from public.payment_request_settings x where x.org_id = r.org_id;
  update public.payment_request_steps x set status = 'not_used' where x.request_id = r.id and x.status = 'waiting' and (x.step = 'fast_track') <> (r.handling = 'fast_track');
  v_open := array(select x.step from public.payment_request_steps x where x.request_id = r.id and x.status = 'waiting');
  if r.handling = 'fast_track' then
    v_want := array['fast_track'];
  elsif 'project' = any (v_open) then
    null;
  elsif not public.payment_request_step_valid(r.id, 'project') and not public.payment_request_project_skipped(r.id) then
    v_want := array['project'];
  else
    if not public.payment_request_step_valid(r.id, 'project')
       and not exists (select 1 from public.payment_request_steps x where x.request_id = r.id and x.round = r.round and x.step = 'project' and x.status = 'skipped') then
      insert into public.payment_request_steps (org_id, request_id, round, step, status) values (r.org_id, r.id, r.round, 'project', 'skipped');
    end if;
    if coalesce(s.documents_check_on, true) and not public.payment_request_step_valid(r.id, 'documents') then v_want := v_want || 'documents'::text; end if;
    if coalesce(s.tax_check_on, true) and not public.payment_request_step_valid(r.id, 'tax') then v_want := v_want || 'tax'::text; end if;
    if cardinality(v_want) = 0 and not v_open && array['documents', 'tax'] then v_want := array['finance']; end if;
  end if;
  foreach v_step in array v_want loop
    continue when v_step = any (v_open);
    v_ids := public.payment_request_step_holders(r.id, v_step);
    if cardinality(v_ids) = 0 then                                                                                                      -- mut:no_approver
      raise exception 'PR_NO_APPROVER: no other person can decide the step %', v_step using errcode = '23514', detail = jsonb_build_object('step', v_step)::text;
    end if;
    insert into public.payment_request_steps (org_id, request_id, round, step, holder_ids) values (r.org_id, r.id, r.round, v_step, v_ids);
    insert into public.payment_request_readers (org_id, request_id, user_id, reason) select r.org_id, r.id, x, 'holder' from unnest(v_ids) x on conflict do nothing;
    v_done := v_done || v_step;
  end loop;
  for v_id in select distinct h from public.payment_request_steps x, unnest(x.holder_ids) h where x.request_id = r.id and x.status = 'waiting' and x.step = any (v_done) loop
    perform public.notify_workflow_user(r.org_id, v_id, 'Payment request waiting for you', r.description, case r.handling when 'normal' then 'info' else 'warning' end,
      'payment_request', r.id, coalesce(r.number, r.description));
  end loop;
  return v_done;
end $$;
revoke all on function public.payment_request_open_steps(uuid) from public, anon, authenticated, service_role;
create or replace function public.payment_request_detail_checks(p_request_id uuid, p_paused boolean) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('match_lines', '[]'::jsonb, 'similar_bills', '[]'::jsonb, 'order_comparison', null,
    'may', jsonb_build_object('decide_step_id', null, 'record_match_lines', false, 'take_over', false, 'link_order', false, 'move_route', false, 'set_first_payment_tax', false))
$$;
revoke all on function public.payment_request_detail_checks(uuid, boolean) from public, anon, authenticated, service_role;
drop function public.payment_request_similar_bills(uuid);
drop function public.payment_request_assert_bill_fits(uuid, uuid);
drop function public.payment_request_assert_tax(text, numeric, numeric);
drop function public.payment_request_open_next(uuid, boolean);
drop function public.payment_request_current_steps(uuid);
drop function public.payment_request_lock(uuid);
