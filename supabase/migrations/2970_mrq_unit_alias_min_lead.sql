-- #3098: units match case- and alias-insensitively ("m" = "Meter"), and the earliest request day is a setting.
-- norm_unit folds a unit to one spelling. Matching in cus_plan_matches and cus_standard_match_counts uses it.
-- material_request_settings.min_lead_days: 0 (default) allows a request for today; mrq_submit refuses an earlier day.
-- drops: cus_plan_matches(uuid) | "and lower(btrim(s.work_unit)) = lower(btrim(b.unit))" | the unit match goes through norm_unit, so "m" matches "Meter"
-- drops: cus_standard_match_counts() | "on lower(btrim(m.unit)) = lower(btrim(s.work_unit))" | the unit match goes through norm_unit, so "m" matches "Meter"
-- mut:min_lead
create or replace function public.norm_unit(p_unit text) returns text
  language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case regexp_replace(lower(btrim(coalesce(p_unit, ''))), '[.\s]+$', '')
    when 'm' then 'm' when 'mtr' then 'm' when 'meter' then 'm' when 'metre' then 'm' when 'meters' then 'm' when 'metres' then 'm'
    when 'kg' then 'kg' when 'kgs' then 'kg' when 'kilogram' then 'kg' when 'kilograms' then 'kg'
    when 'm2' then 'm2' when 'sqm' then 'm2' when 'm²' then 'm2'
    when 'm3' then 'm3' when 'cbm' then 'm3' when 'm³' then 'm3'
    when 'pc' then 'pcs' when 'pcs' then 'pcs' when 'piece' then 'pcs' when 'pieces' then 'pcs'
    when 'ltr' then 'l' when 'l' then 'l' when 'liter' then 'l' when 'litre' then 'l' when 'liters' then 'l' when 'litres' then 'l'
    when 'ls' then 'ls' when 'lumpsum' then 'ls' when 'lump sum' then 'ls'
    else regexp_replace(lower(btrim(coalesce(p_unit, ''))), '[.\s]+$', '') end
$$;
revoke all on function public.norm_unit(text) from public, anon;
grant execute on function public.norm_unit(text) to authenticated;

alter table public.material_request_settings
  add column if not exists min_lead_days smallint not null default 0 constraint material_request_settings_lead_check check (min_lead_days between 0 and 30);

create or replace function public.mrq_set_min_lead(p_days integer) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_uid uuid := auth.uid();
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if public.auth_role() is distinct from 'Admin' then
    raise exception 'MRQ_ADMIN_ONLY: only an Admin can change the earliest request day' using errcode = '42501'; end if;
  if p_days is null or p_days < 0 or p_days > 30 then
    raise exception 'MRQ_INVALID: the earliest request day is 0 to 30 days ahead' using errcode = 'P0001'; end if;
  insert into public.material_request_settings (org_id, min_lead_days, updated_by, updated_at)
  values (v_org, p_days, v_uid, now())
  on conflict (org_id) do update set min_lead_days = excluded.min_lead_days, updated_by = excluded.updated_by, updated_at = now();
  perform public.log_audit('material_request.min_lead_set', v_org, v_uid, null, jsonb_build_object('min_lead_days', p_days));
end $$;
revoke all on function public.mrq_set_min_lead(integer) from public, anon;
grant execute on function public.mrq_set_min_lead(integer) to authenticated;

create or replace function public.cus_plan_matches(p_work_order_id uuid)
  returns table (boq_item_id uuid, boq_code text, unit text, work_qty numeric, standard_id uuid, item_id uuid,
                 qty_per_unit numeric, margin_pct numeric, result numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct on (wl.boq_item_id, s.item_id)
         wl.boq_item_id, b.item_code, b.unit, wl.quantity, s.id, s.item_id, s.qty_per_unit, s.margin_pct,
         wl.quantity * s.qty_per_unit * (1 + s.margin_pct / 100)
    from public.work_order_lines wl
    join public.boq_items b on b.id = wl.boq_item_id and b.org_id = wl.org_id
    join public.consumable_usage_standards s
      on s.org_id = wl.org_id and s.archived_at is null
     and public.norm_unit(s.work_unit) = public.norm_unit(b.unit)
     and starts_with(lower(b.item_code), lower(btrim(coalesce(s.boq_code_prefix, ''))))
    join public.stock_items i on i.id = s.item_id and i.org_id = s.org_id and i.archived_at is null
   where wl.work_order_id = p_work_order_id
   order by wl.boq_item_id, s.item_id, length(btrim(coalesce(s.boq_code_prefix, ''))) desc, s.id
$$;

create or replace function public.cus_standard_match_counts() returns table (standard_id uuid, match_lines integer)
  language sql stable set search_path = public as $$
  select s.id, count(m.line_id)::integer
    from public.consumable_usage_standards s
    left join (select wl.id as line_id, b.unit, b.item_code
                 from public.work_order_lines wl
                 join public.work_orders w on w.id = wl.work_order_id and w.status in ('Draft', 'Issued')
                 join public.boq_items b on b.id = wl.boq_item_id) m
      on public.norm_unit(m.unit) = public.norm_unit(s.work_unit)
     and starts_with(lower(m.item_code), lower(btrim(coalesce(s.boq_code_prefix, ''))))
   where s.archived_at is null
   group by s.id
$$;

create or replace function public.mrq_submit(p_request_id uuid, p_client_request_id uuid default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_uid uuid := auth.uid(); r public.material_requests; v_wo_status public.work_order_status;
  v_cutoff time; v_tz text; v_earliest date; l record; v_plan numeric; v_src text; v_prior numeric; v_over boolean := false;
  v_splan numeric; v_sprior numeric;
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
  select w.status into v_wo_status from public.work_orders w where w.id = r.work_order_id;
  if v_wo_status not in ('Draft','Issued') then
    raise exception 'MRQ_WORK_ORDER: the work order is closed or cancelled' using errcode = 'P0001'; end if;

  select s.cutoff_time into v_cutoff from public.material_request_settings s where s.org_id = v_org;
  select o.default_timezone into v_tz from public.organizations o where o.id = v_org;
  v_earliest := public.mrq_cutoff_earliest(v_cutoff, v_tz, r.needed_by, now());
  if v_earliest is not null then
    raise exception 'MRQ_CUTOFF: requests for tomorrow close at %; the earliest date you can request is %',
      to_char(v_cutoff, 'HH24:MI'), v_earliest using errcode = 'P0001';
  end if;

  -- #3098: the earliest request day is a setting (0 = today allowed). Org-local today, as the cut-off reads it.
  if r.needed_by < (now() at time zone coalesce(v_tz, 'UTC'))::date
       + coalesce((select s.min_lead_days from public.material_request_settings s where s.org_id = v_org), 0) then
    raise exception 'MRQ_NEEDED_BY: the earliest date you can request is %',
      (now() at time zone coalesce(v_tz, 'UTC'))::date
        + coalesce((select s.min_lead_days from public.material_request_settings s where s.org_id = v_org), 0) using errcode = 'P0001';
  end if;

  -- Serialize submissions sharing a work order before reading prior quantities.
  perform pg_advisory_xact_lock(hashtextextended('mrq-plan:' || r.work_order_id::text, 0));
  for l in select * from public.material_request_lines x where x.request_id = r.id order by x.line_no for update loop
    select f.plan_qty, f.plan_source into v_plan, v_src from public.mrq_plan_figure(r.work_order_id, l.item_id) f;
    v_prior := public.mrq_prior_quantity(r.work_order_id, l.item_id, r.id);
    if v_prior + l.quantity > v_plan then
      v_over := true;
      if l.over_plan_reason is null then                                                               -- mut:over_plan
        if v_src = 'none' then                                                                         -- mut:no_plan
          raise exception 'MRQ_NO_PLAN_REASON: line % has no plan yet and needs a reason (1 to 500 characters)', l.line_no
            using errcode = '23514';
        end if;
        raise exception 'MRQ_OVER_PLAN_REASON: line % is over plan and needs a reason (1 to 500 characters)', l.line_no
          using errcode = '23514';
      end if;
    end if;
    -- #2576 FR-WOS-015: the section's own allocation, when one is set, is a second check beside the work order's;
    -- the stricter applies, and both ask for the one existing over-plan reason. A section with no allocation for the
    -- item is checked against the work order's plan only.
    v_splan := null; v_sprior := null;
    if r.section_id is not null then
      v_splan := public.mrq_section_plan_quantity(r.section_id, l.item_id);
      if v_splan is not null then
        v_sprior := public.mrq_section_prior_quantity(r.section_id, l.item_id, r.id);
        if v_sprior + l.quantity > v_splan then                                                          -- mut:section_plan
          v_over := true;
          if l.over_plan_reason is null then
            raise exception 'MRQ_OVER_PLAN_REASON: line % is over its section''s plan and needs a reason (1 to 500 characters)', l.line_no
              using errcode = '23514';
          end if;
        end if;
      end if;
    end if;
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
end $$;
