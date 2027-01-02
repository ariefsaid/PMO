-- Payment requests, second story: who holds each step, and the two Admin functions that name them.
-- documents, tax and finance: the people named in payment_request_step_people, or the active Finance members while nobody is named. fast_track: the
-- active Executives and the people of the Finance approval. project: payment_request_project_holders. The requester never holds a step.
-- Names that no longer pass payment_request_person_may_hold are left out, and they do not bring the default back: the step then has no holder and the
-- Admins are told.
-- New internal parts, no client role may call them: payment_request_step_team, payment_request_step_holders, payment_request_person_may_decide, payment_request_actor_reads,
-- payment_request_log, payment_request_notify, payment_request_notify_stuck, payment_request_refresh_readers, payment_request_open_step, payment_request_recompute_holders.
-- Test: supabase/tests/3240_payment_request_step_people.test.sql. Rollback: rollback/3240_payment_request_step_people_down.sql.
-- drops: payment_request_step_people_save(text,uuid[],uuid[]) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_step_holders(uuid,text) | "declare r public.payment_requests; v_ids uuid[]; v_from text := case p_step when 'fast_track' then 'finance' else p_step end;" | payment_request_step_team gives the people of a check now, with the overhead rule
-- drops: payment_request_step_holders(uuid,text) | "if p_step = 'project' then return public.payment_request_project_holders(p_request_id); end if;" | payment_request_step_team gives the people of a check now, with the overhead rule
-- drops: payment_request_step_holders(uuid,text) | "select * into r from public.payment_requests x where x.id = p_request_id;" | payment_request_step_team gives the people of a check now, with the overhead rule
-- drops: payment_request_step_holders(uuid,text) | "v_ids := array(select s.user_id from public.payment_request_step_people s where s.org_id = r.org_id and s.step = v_from);" | payment_request_step_team gives the people of a check now, with the overhead rule
-- drops: payment_request_step_holders(uuid,text) | "if cardinality(v_ids) = 0 then v_ids := array(select p.id from public.profiles p where p.org_id = r.org_id and p.role = 'Finance'); end if;" | payment_request_step_team gives the people of a check now, with the overhead rule
-- drops: payment_request_step_holders(uuid,text) | "if p_step = 'fast_track' then v_ids := v_ids || array(select p.id from public.profiles p where p.org_id = r.org_id and p.role = 'Executive'); end if;" | payment_request_step_team gives the people of a check now, with the overhead rule
-- drops: payment_request_step_holders(uuid,text) | "return array(select distinct x from unnest(v_ids) x where x is distinct from r.requester_id and public.payment_request_person_may_hold(x)" | payment_request_step_team gives the people of a check now, with the overhead rule
-- drops: payment_request_step_holders(uuid,text) | "and (r.project_id is not null or not exists (select 1 from public.profiles p where p.id = x and p.built_in_role = 'operational_manager')) order by x);" | payment_request_step_team gives the people of a check now, with the overhead rule
-- drops: payment_request_refresh_holders() | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body

-- ── who holds a step ───────────────────────────────────────────────────────────────────────────────
-- The people of documents, tax or finance in this organisation today.
create function public.payment_request_step_team(p_org uuid, p_step text) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with named as materialized (select sp.user_id from public.payment_request_step_people sp where sp.org_id = p_org and sp.step = p_step),
  team as (
    select user_id from named
    union all
    select p.id from public.profiles p where p.org_id = p_org and p.role = 'Finance' and not exists (select 1 from named))                 -- mut:pr_team_default
  select coalesce(array_agg(t.user_id order by t.user_id), '{}') from team t where public.payment_request_person_may_hold(t.user_id)
$$;
revoke all on function public.payment_request_step_team(uuid, text) from public, anon, authenticated, service_role;

-- The holders of one step, with the two rules of 3235: the requester never holds a step, and an Operational Manager holds no step of an overhead request.
create or replace function public.payment_request_step_holders(p_request_id uuid, p_step text) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; v uuid[];
begin
  select * into r from public.payment_requests where id = p_request_id;
  v := case p_step
    when 'project' then public.payment_request_project_holders(p_request_id)
    when 'fast_track' then public.payment_request_step_team(r.org_id, 'finance')
      || coalesce((select array_agg(p.id) from public.profiles p where p.org_id = r.org_id and p.role = 'Executive' and public.payment_request_person_may_hold(p.id)), '{}')
    else public.payment_request_step_team(r.org_id, p_step) end;
  return coalesce((select array_agg(distinct u order by u) from unnest(v) u where u is distinct from r.requester_id                                    -- mut:pr_holder_requester
             and (r.project_id is not null or not exists (select 1 from public.profiles p where p.id = u and p.built_in_role = 'operational_manager'))), '{}');   -- mut:pr_holder_overhead
end $$;
revoke all on function public.payment_request_step_holders(uuid, text) from public, anon, authenticated, service_role;

-- Whether this person may still decide a step of this kind, asked at the moment of the decision. It does not say that they hold the step.
create function public.payment_request_person_may_decide(p_step text, p_user uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.payment_request_person_may_hold(p_user)
     and (p_step <> 'fast_track' or exists (
       select 1 from public.profiles p where p.id = p_user
          and (p.role = 'Executive' or p.id = any (public.payment_request_step_team(p.org_id, 'finance')))))                                -- mut:pr_fast_eligible
$$;
revoke all on function public.payment_request_person_may_decide(text, uuid) from public, anon, authenticated, service_role;

-- ── who reads a request ────────────────────────────────────────────────────────────────────────────
-- Whether the signed-in person reads this request: the rule of payment_request_readable (3232).
create function public.payment_request_actor_reads(p_request_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select p_request_id is not null and exists (select 1 from public.payment_request_readable(p_request_id))
$$;
revoke all on function public.payment_request_actor_reads(uuid) from public, anon, authenticated, service_role;

-- The readers that come from the request itself: the requester, the people who hold or held one of its steps, the people who decided, the project manager.
-- A person whom an Admin took off a step while it waited is no holder of it.
create function public.payment_request_refresh_readers(p_request_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.payment_requests;
begin
  select * into r from public.payment_requests where id = p_request_id;
  with wanted as materialized (
    select r.requester_id as user_id, 'requester' as reason where r.requester_id is not null
    union select h, 'holder' from public.payment_request_steps s cross join unnest(s.holder_ids) h where s.request_id = r.id                       -- mut:pr_reader_held
    union select s.decided_by, 'decider' from public.payment_request_steps s where s.request_id = r.id and s.decided_by is not null
    union select j.project_manager_id, 'project_manager' from public.projects j where j.id = r.project_id and j.project_manager_id is not null
  ), gone as (
    delete from public.payment_request_readers x where x.request_id = r.id
       and not exists (select 1 from wanted w where w.user_id = x.user_id and w.reason = x.reason)
  )
  insert into public.payment_request_readers (org_id, request_id, user_id, reason)
  select r.org_id, r.id, w.user_id, w.reason from wanted w on conflict do nothing;
end $$;
revoke all on function public.payment_request_refresh_readers(uuid) from public, anon, authenticated, service_role;

-- ── history and notices ────────────────────────────────────────────────────────────────────────────
-- payment_request_log of 3235 for a caller that has only the id.
create function public.payment_request_log(p_request_id uuid, p_kind text, p_comment text default null, p_data jsonb default '{}') returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  select public.payment_request_log(r, p_kind, p_comment, jsonb_strip_nulls(p_data)) from public.payment_requests r where r.id = p_request_id
$$;
revoke all on function public.payment_request_log(uuid, text, text, jsonb) from public, anon, authenticated, service_role;

create function public.payment_request_notify(p_request_id uuid, p_users uuid[], p_title text, p_body text default null, p_severity text default 'info') returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; v_label text; u uuid;
begin
  select * into r from public.payment_requests where id = p_request_id;
  v_label := concat_ws(' · ', r.number, r.description);
  for u in select distinct x from unnest(p_users) x where x is not null loop
    perform public.notify_workflow_user(r.org_id, u, p_title, coalesce(p_body, v_label), p_severity, 'payment_request', r.id, v_label);
  end loop;
end $$;
revoke all on function public.payment_request_notify(uuid, uuid[], text, text, text) from public, anon, authenticated, service_role;

-- The Admins hear once that nobody can decide a step.
create function public.payment_request_notify_stuck(p_request_id uuid) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  select public.payment_request_notify(r.id, (select array_agg(p.id) from public.profiles p where p.org_id = r.org_id and p.role = 'Admin'),
           'Payment request has no approver', null, 'warning')
    from public.payment_requests r where r.id = p_request_id
$$;
revoke all on function public.payment_request_notify_stuck(uuid) from public, anon, authenticated, service_role;

-- Opens one step of the current round and tells its holders. The caller holds the lock of the request.
create function public.payment_request_open_step(p_request_id uuid, p_step text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_holders uuid[] := public.payment_request_step_holders(p_request_id, p_step);
begin
  insert into public.payment_request_steps (org_id, request_id, round, step, status, holder_ids, opened_at)
  select r.org_id, r.id, greatest(r.round, 1), p_step, 'waiting', v_holders, clock_timestamp() from public.payment_requests r where r.id = p_request_id;
  if cardinality(v_holders) = 0 then
    perform public.payment_request_notify_stuck(p_request_id);
  else
    perform public.payment_request_notify(p_request_id, v_holders, 'Payment request waiting for you', null,
      (select case r.handling when 'normal' then 'info' else 'warning' end from public.payment_requests r where r.id = p_request_id));
  end if;
end $$;
revoke all on function public.payment_request_open_step(uuid, text) from public, anon, authenticated, service_role;

-- ── holders of the waiting steps ───────────────────────────────────────────────────────────────────
-- Computes the holders of the waiting steps again, of one request or of the whole organisation. A person who is new on a step is told. The Admins are
-- told when the last holder goes, and not again while the step stays without one.
create function public.payment_request_recompute_holders(p_org uuid, p_request_id uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_id uuid; s record; v_new uuid[]; v_updated integer := 0; v_stuck uuid[] := '{}';
begin
  for v_id in select distinct x.request_id from public.payment_request_steps x
               where x.org_id = p_org and x.status = 'waiting' and (p_request_id is null or x.request_id = p_request_id) order by 1 loop
    perform 1 from public.payment_requests r where r.id = v_id and r.status in ('waiting', 'returned') for update;
    continue when not found;
    for s in select x.id, x.step, x.holder_ids, r.status as request_status from public.payment_request_steps x join public.payment_requests r on r.id = x.request_id
              where x.request_id = v_id and x.status = 'waiting' loop
      v_new := public.payment_request_step_holders(v_id, s.step);
      if not (v_new @> s.holder_ids and v_new <@ s.holder_ids) then
        update public.payment_request_steps set holder_ids = v_new where id = s.id;
        v_updated := v_updated + 1;
        if s.request_status = 'waiting' then
          perform public.payment_request_notify(v_id, (select array_agg(u) from unnest(v_new) u where u <> all (s.holder_ids)), 'Payment request waiting for you');
          if cardinality(v_new) = 0 then perform public.payment_request_notify_stuck(v_id); end if;                                       -- mut:pr_stuck_once
        end if;
      end if;
      if cardinality(v_new) = 0 and s.request_status = 'waiting' and v_id <> all (v_stuck) then v_stuck := v_stuck || v_id; end if;
    end loop;
    perform public.payment_request_refresh_readers(v_id);
  end loop;
  return jsonb_build_object('updated', v_updated, 'stuck_request_ids', to_jsonb(v_stuck));
end $$;
revoke all on function public.payment_request_recompute_holders(uuid, uuid) from public, anon, authenticated, service_role;

-- ── payment_request_step_people_save ───────────────────────────────────────────────────────────────
create or replace function public.payment_request_step_people_save(p_step text, p_user_ids uuid[], p_expected_user_ids uuid[] default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_before uuid[]; v_new uuid[]; v_bad uuid; v_name text; v_result jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  v_org := public.auth_org_id();
  if (select public.auth_role()) is distinct from 'Admin' then raise exception 'not authorized' using errcode = '42501'; end if;            -- mut:pr_people_admin
  if p_step is null or p_step not in ('documents', 'tax', 'finance') then raise exception 'unknown step' using errcode = '22023'; end if;
  v_new := coalesce((select array_agg(distinct u order by u) from unnest(p_user_ids) u), '{}');
  perform pg_advisory_xact_lock(hashtextextended('payment-request-people:' || v_org::text || ':' || p_step, 0));
  v_before := coalesce((select array_agg(x.user_id order by x.user_id) from public.payment_request_step_people x where x.org_id = v_org and x.step = p_step), '{}');
  if p_expected_user_ids is not null and not (p_expected_user_ids @> v_before and p_expected_user_ids <@ v_before) then                     -- mut:pr_people_changed
    raise exception 'PR_CHANGED: this list changed since it was opened' using errcode = '23514'; end if;
  foreach v_bad in array v_new loop
    continue when public.payment_request_person_may_hold(v_bad);                                                                            -- mut:pr_people_hold
    select p.full_name into v_name from public.profiles p where p.id = v_bad and p.org_id = v_org;
    if not found then raise exception 'person not found' using errcode = 'P0002'; end if;
    raise exception 'PR_CANNOT_HOLD: this person may not hold the step' using errcode = '23514', detail = jsonb_build_object('name', v_name)::text;
  end loop;
  delete from public.payment_request_step_people x where x.org_id = v_org and x.step = p_step and x.user_id <> all (v_new);
  insert into public.payment_request_step_people (org_id, step, user_id) select v_org, p_step, u from unnest(v_new) u on conflict do nothing;
  perform public.log_audit('payment_request.step_people', v_org, auth.uid(), v_org, jsonb_build_object('step', p_step, 'from', to_jsonb(v_before), 'to', to_jsonb(v_new)));
  v_result := public.payment_request_recompute_holders(v_org);
  return jsonb_build_object('step', p_step, 'user_ids', to_jsonb(v_new), 'stuck_request_ids', v_result -> 'stuck_request_ids');
end $$;

-- ── payment_request_refresh_holders ────────────────────────────────────────────────────────────────
create or replace function public.payment_request_refresh_holders() returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if (select public.auth_role()) is distinct from 'Admin' then raise exception 'not authorized' using errcode = '42501'; end if;            -- mut:pr_refresh_admin
  perform public.payment_request_require_on();
  return public.payment_request_recompute_holders(public.auth_org_id());
end $$;
