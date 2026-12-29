-- 3164_mrq_submit_named_checks.sql — #2744: mrq_submit calls one named function for each rule instead of holding the rules inline, so a
-- later change restates one small check and not the whole submit. No behaviour change: same refusals, codes, texts, order, locks, results.
-- An over-plan result is read with `if`, never with `or`: `or` may skip a call, and the call holds the refusal.
-- The check functions run only inside their hub: no app user can call them.
-- Reverse: rollback/3164_mrq_submit_named_checks_down.sql

-- A request is submitted only for an open work order.
create function public.mrq_check_work_order_open(p_work_order uuid) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare v_wo_status public.work_order_status;
begin
  select w.status into v_wo_status from public.work_orders w where w.id = p_work_order;
  if v_wo_status not in ('Draft','Issued') then
    raise exception 'MRQ_WORK_ORDER: the work order is closed or cancelled' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.mrq_check_work_order_open(uuid) from public, anon, authenticated, service_role;

-- The daily cut-off time of the organisation.
create function public.mrq_check_cutoff(p_cutoff time, p_tz text, p_needed_by date) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare v_earliest date;
begin
  v_earliest := public.mrq_cutoff_earliest(p_cutoff, p_tz, p_needed_by, now());
  if v_earliest is not null then
    raise exception 'MRQ_CUTOFF: requests for tomorrow close at %; the earliest date you can request is %',
      to_char(p_cutoff, 'HH24:MI'), v_earliest using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.mrq_check_cutoff(time, text, date) from public, anon, authenticated, service_role;

-- #3098: the earliest request day is a setting (0 = today allowed). Org-local today, as the cut-off reads it.  -- mut:min_lead
create function public.mrq_check_min_lead(p_org uuid, p_tz text, p_needed_by date) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  if p_needed_by < (now() at time zone coalesce(p_tz, 'UTC'))::date
       + coalesce((select s.min_lead_days from public.material_request_settings s where s.org_id = p_org), 0) then
    raise exception 'MRQ_NEEDED_BY: the earliest date you can request is %',
      (now() at time zone coalesce(p_tz, 'UTC'))::date
        + coalesce((select s.min_lead_days from public.material_request_settings s where s.org_id = p_org), 0) using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.mrq_check_min_lead(uuid, text, date) from public, anon, authenticated, service_role;

-- A line over the work order's plan needs a reason. True when the line is over plan; never null.
create function public.mrq_check_line_plan(p_line_no integer, p_quantity numeric, p_reason text, p_plan numeric, p_source text, p_prior numeric) returns boolean
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  if p_prior + p_quantity > p_plan then
    if p_reason is null then                                                                           -- mut:over_plan
      if p_source = 'none' then                                                                        -- mut:no_plan
        raise exception 'MRQ_NO_PLAN_REASON: line % has no plan yet and needs a reason (1 to 500 characters)', p_line_no
          using errcode = '23514';
      end if;
      raise exception 'MRQ_OVER_PLAN_REASON: line % is over plan and needs a reason (1 to 500 characters)', p_line_no
        using errcode = '23514';
    end if;
    return true;
  end if;
  return false;
end $$;
revoke all on function public.mrq_check_line_plan(integer, numeric, text, numeric, text, numeric) from public, anon, authenticated, service_role;

-- #2576 FR-WOS-015: the section's own allocation, when one is set, is a second check beside the work order's;
-- the stricter applies, and both ask for the one existing over-plan reason. A section with no allocation for the
-- item is checked against the work order's plan only (both figures null).
create function public.mrq_check_line_section_plan(p_line_no integer, p_item uuid, p_quantity numeric, p_reason text, p_section uuid, p_request uuid,
    out o_plan numeric, out o_prior numeric, out o_over boolean) returns record
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  o_over := false;
  if p_section is not null then
    o_plan := public.mrq_section_plan_quantity(p_section, p_item);
    if o_plan is not null then
      o_prior := public.mrq_section_prior_quantity(p_section, p_item, p_request);
      if o_prior + p_quantity > o_plan then                                                              -- mut:section_plan
        o_over := true;
        if p_reason is null then
          raise exception 'MRQ_OVER_PLAN_REASON: line % is over its section''s plan and needs a reason (1 to 500 characters)', p_line_no
            using errcode = '23514';
        end if;
      end if;
    end if;
  end if;
end $$;
revoke all on function public.mrq_check_line_section_plan(integer, uuid, numeric, text, uuid, uuid) from public, anon, authenticated, service_role;

-- drops: mrq_submit(uuid,uuid) | "v_org uuid; v_uid uuid := auth.uid(); r public.material_requests; v_wo_status public.work_order_status;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "v_cutoff time; v_tz text; v_earliest date; l record; v_plan numeric; v_src text; v_prior numeric; v_over boolean := false;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "v_splan numeric; v_sprior numeric;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "select w.status into v_wo_status from public.work_orders w where w.id = r.work_order_id;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if v_wo_status not in ('Draft','Issued') then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "raise exception 'MRQ_WORK_ORDER: the work order is closed or cancelled' using errcode = 'P0001'; end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "v_earliest := public.mrq_cutoff_earliest(v_cutoff, v_tz, r.needed_by, now());" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if v_earliest is not null then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "raise exception 'MRQ_CUTOFF: requests for tomorrow close at %; the earliest date you can request is %'," | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "to_char(v_cutoff, 'HH24:MI'), v_earliest using errcode = 'P0001';" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if r.needed_by < (now() at time zone coalesce(v_tz, 'UTC'))::date" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "+ coalesce((select s.min_lead_days from public.material_request_settings s where s.org_id = v_org), 0) then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "raise exception 'MRQ_NEEDED_BY: the earliest date you can request is %'," | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "(now() at time zone coalesce(v_tz, 'UTC'))::date" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "+ coalesce((select s.min_lead_days from public.material_request_settings s where s.org_id = v_org), 0) using errcode = 'P0001';" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if v_prior + l.quantity > v_plan then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "v_over := true;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if l.over_plan_reason is null then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if v_src = 'none' then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "raise exception 'MRQ_NO_PLAN_REASON: line % has no plan yet and needs a reason (1 to 500 characters)', l.line_no" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "using errcode = '23514';" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "raise exception 'MRQ_OVER_PLAN_REASON: line % is over plan and needs a reason (1 to 500 characters)', l.line_no" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "using errcode = '23514';" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "v_splan := null; v_sprior := null;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if r.section_id is not null then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "v_splan := public.mrq_section_plan_quantity(r.section_id, l.item_id);" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if v_splan is not null then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "v_sprior := public.mrq_section_prior_quantity(r.section_id, l.item_id, r.id);" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if v_sprior + l.quantity > v_splan then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "v_over := true;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "if l.over_plan_reason is null then" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "raise exception 'MRQ_OVER_PLAN_REASON: line % is over its section''s plan and needs a reason (1 to 500 characters)', l.line_no" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "using errcode = '23514';" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
-- drops: mrq_submit(uuid,uuid) | "end if;" | moved into the named check functions above, or a variable they replace
CREATE OR REPLACE FUNCTION public.mrq_submit(p_request_id uuid, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); r public.material_requests;
  v_cutoff time; v_tz text; l record; v_plan numeric; v_src text; v_prior numeric; v_over boolean := false;
  v_splan numeric; v_sprior numeric; v_sover boolean;
  v_round integer; v_steps integer;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  perform public.assert_feature_on(v_org, 'stock');
  select * into r from public.material_requests x where x.id = p_request_id and x.org_id = v_org for update;
  if not found then raise exception 'MRQ_NOT_FOUND: the request is not in your organisation' using errcode = 'P0001'; end if;
  if r.created_by <> v_uid then
    raise exception 'MRQ_NOT_AUTHOR: only the person who raised the request can change or submit it' using errcode = '42501'; end if;
  if p_client_request_id is not null and exists (
    select 1 from public.material_request_events e where e.request_id = r.id and e.action = 'submitted'
      and e.client_request_id = p_client_request_id
  ) then
    return;                                                                 -- FR-MRQ-004 replay, including earlier rounds
  end if;
  if r.status <> 'draft' then
    raise exception 'MRQ_NOT_DRAFT: only a draft request can be changed or submitted' using errcode = 'P0001'; end if;
  perform public.mrq_check_work_order_open(r.work_order_id);

  select s.cutoff_time into v_cutoff from public.material_request_settings s where s.org_id = v_org;
  select o.default_timezone into v_tz from public.organizations o where o.id = v_org;
  perform public.mrq_check_cutoff(v_cutoff, v_tz, r.needed_by);
  perform public.mrq_check_min_lead(v_org, v_tz, r.needed_by);

  -- Serialize submissions sharing a work order before reading prior quantities.
  perform pg_advisory_xact_lock(hashtextextended('mrq-plan:' || r.work_order_id::text, 0));
  for l in select * from public.material_request_lines x where x.request_id = r.id order by x.line_no for update loop
    select f.plan_qty, f.plan_source into v_plan, v_src from public.mrq_plan_figure(r.work_order_id, l.item_id) f;
    v_prior := public.mrq_prior_quantity(r.work_order_id, l.item_id, r.id);
    if public.mrq_check_line_plan(l.line_no, l.quantity, l.over_plan_reason, v_plan, v_src, v_prior) then v_over := true; end if;
    select c.o_plan, c.o_prior, c.o_over into v_splan, v_sprior, v_sover
      from public.mrq_check_line_section_plan(l.line_no, l.item_id, l.quantity, l.over_plan_reason, r.section_id, r.id) c;
    if v_sover then v_over := true; end if;
    update public.material_request_lines set plan_qty = v_plan, plan_source = v_src, prior_qty = v_prior,
           section_plan_qty = v_splan, section_prior_qty = v_sprior where id = l.id;
  end loop;

  perform public.mrq_usage_check(r.id);                                    -- 1332 carried: #2686 warns only; a no-op while both thresholds are unset

  v_round := r.round + 1;
  insert into public.material_request_steps (org_id, request_id, round, position, role, job_role, label, status)
  select v_org, r.id, v_round, row_number() over (order by c.position), c.role, c.job_role, c.label, 'waiting'   -- mut:snapshot_job_role
    from public.approval_chain_steps c
   where c.org_id = v_org and (not c.only_over_plan or v_over);
  get diagnostics v_steps = row_count;
  if v_steps = 0 then
    raise exception 'MRQ_NO_CHAIN: no approval chain is set up for material requests; ask an Admin' using errcode = 'P0001'; end if;
  update public.material_request_steps set status = 'open' where request_id = r.id and round = v_round and position = 1;
  update public.material_requests
     set status = 'pending', round = v_round, submitted_at = now(), submit_request_id = p_client_request_id,
         decided_at = null, updated_at = now()
   where id = r.id;
  insert into public.material_request_events (org_id, request_id, action, from_status, to_status, actor_id, client_request_id)
  values (v_org, r.id, 'submitted', 'draft', 'pending', v_uid, p_client_request_id);
end $function$;
