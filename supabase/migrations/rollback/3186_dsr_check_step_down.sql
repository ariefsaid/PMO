-- Rollback of 3186: the earlier function bodies, then the check step columns and the new functions.
-- Reports that wait for a check move to validation, and the history entries of the check step go with the status value that held them.
update public.daily_site_reports set status = 'submitted' where status = 'waiting_check';
delete from public.dsr_events where action in ('checked', 'moved_to_check', 'moved_to_validation', 'returned_to_check');
drop function public.count_daily_reports_by_status(uuid);
create function public.count_daily_reports_by_status(p_crew_id uuid default null)
returns table (draft bigint, submitted bigint, returned bigint, validated bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  select count(*) filter (where r.status = 'draft'),
         count(*) filter (where r.status = 'submitted'),
         count(*) filter (where r.status = 'returned'),
         count(*) filter (where r.status = 'validated')
    from public.daily_site_reports r
   where r.archived_at is null and (p_crew_id is null or r.crew_id = p_crew_id)
$$;
revoke all on function public.count_daily_reports_by_status(uuid) from public, anon;
grant execute on function public.count_daily_reports_by_status(uuid) to authenticated;

create or replace function public.dsr_may_enter(p_project uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_active_member() and exists (
    select 1 from public.projects p
     where p.id = p_project and p.org_id = public.auth_org_id()
       and (public.auth_role() in ('Admin','Engineer')
            or (public.auth_role() = 'Project Manager' and p.project_manager_id = auth.uid()))), false)
$$;

create or replace function public.dsr_submit(p_report uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.daily_site_reports; v_missing text[] := array[]::text[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status = 'submitted' then return; end if;
  if r.status not in ('draft','returned') then raise exception 'only a draft or returned report can be submitted' using errcode = '42501'; end if;
  if r.author_id <> (select auth.uid()) and not public.dsr_may_enter(r.project_id) then
    raise exception 'you cannot submit this report' using errcode = '42501';
  end if;
  -- An empty report is refused, and the answer names what a report can carry. The screen words it in the reader's language
  -- from the missing-part tokens after the colon; the message itself is never shown.
  if not exists (select 1 from public.dsr_progress_lines where report_id = r.id and not removed)
     and (r.start_time is null or r.end_time is null)
     and not exists (select 1 from public.dsr_photos where report_id = r.id)
     and not exists (select 1 from public.dsr_consumables where report_id = r.id)
     and not exists (select 1 from public.dsr_idle_periods where report_id = r.id) then
    v_missing := array['progress', 'hours', 'photo'];
    raise exception 'dsr_empty: %', array_to_string(v_missing, ',') using errcode = 'DS001';
  end if;
  -- The first submit of a line stores its quantity as the reported quantity. A line sent before keeps the first one, so a resubmit changes nothing here.
  update public.dsr_progress_lines set reported_quantity = quantity, reported_unit = unit, reported_at = now()   -- mut:dsr_submit_stamp
   where report_id = r.id and origin = 'author' and reported_at is null;
  update public.daily_site_reports set status = 'submitted', submitted_at = now(), updated_at = now() where id = r.id;
  perform public.dsr_log(r.id, v_org, 'submitted', null);
end $$;

create or replace function public.dsr_withdraw(p_report uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.daily_site_reports;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status = 'draft' then return; end if;
  if r.status <> 'submitted' then raise exception 'only a sent report can be withdrawn' using errcode = '42501'; end if;
  if r.author_id <> auth.uid() then raise exception 'only the author can withdraw this report' using errcode = '42501'; end if;
  update public.daily_site_reports set status = 'draft', submitted_at = null, updated_at = now() where id = r.id;
  perform public.dsr_log(r.id, v_org, 'withdrawn', null);
end $$;

create or replace function public.dsr_return(p_report uuid, p_reason text) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.daily_site_reports; v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if char_length(v_reason) not between 1 and 500 then raise exception 'a reason is required to return a report' using errcode = '22023'; end if;
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status <> 'submitted' then raise exception 'only a submitted report can be returned' using errcode = '42501'; end if;
  -- INV-3: the named foreman is refused exactly where the author is.
  if exists (select 1 from public.people fp where fp.id = r.foreman_person_id and fp.profile_id = (select auth.uid())) then raise exception 'you cannot return this report' using errcode = '42501'; end if;   -- mut:dsr_return_foreman
  if r.author_id = (select auth.uid()) or not (public.dsr_may_validate(r.project_id)
                                      or public.dsr_supervisor_validates_wo(v_org, auth.uid(), r.work_order_id)) then   -- mut:ss_dsr_return
    raise exception 'you cannot return this report' using errcode = '42501';
  end if;
  update public.daily_site_reports set status = 'returned', returned_reason = v_reason, updated_at = now() where id = r.id;
  perform public.dsr_log(r.id, v_org, 'returned', v_reason);
end $$;

create or replace function public.dsr_validate(p_report uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare v_org uuid; v_uid uuid := auth.uid(); r public.daily_site_reports; l record; v record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status <> 'submitted' then raise exception 'only a submitted report can be validated' using errcode = '42501'; end if;
  -- FR-DSR-015: separation of duties, no sole-user exception.
  if not public.daily_report_may_decide(r.id) then
    if r.author_id = v_uid then
      raise exception 'the author of a report cannot validate it' using errcode = '42501';
    end if;
    -- INV-3: the foreman named on the report never validates it, whatever right they hold.
    if exists (select 1 from public.people fp where fp.id = r.foreman_person_id and fp.profile_id = v_uid) then
      raise exception 'the foreman named on a report cannot validate it' using errcode = '42501';   -- mut:dsr_validate_foreman
    end if;
    raise exception 'you cannot validate site reports on this project' using errcode = '42501';
  end if;
  -- OD-DSR-4: the paper form's photo is the evidence.
  if not exists (select 1 from public.dsr_photos ph where ph.report_id = r.id and ph.kind = 'paper_form'
                 and public.dsr_photo_stored(ph.file_path)) then
    raise exception 'a photo of the paper form is required to validate' using errcode = '23514';
  end if;
  -- FR-DSR-011: freeze the rate in force on the work date.
  -- REQ-20: a quantity with no contract item earns nothing and blocks validation. The refusal names the line.
  for l in select * from public.dsr_progress_lines where report_id = r.id and work_order_line_id is null and coalesce(quantity, 0) > 0 order by position limit 1 loop   -- mut:dsr_validate_item_needed
    raise exception 'DSR_LINE_NEEDS_ITEM: progress line % has a quantity and no contract item', l.position using errcode = '23514',
      detail = jsonb_build_object('line', l.position::text, 'name', coalesce(l.description, ''))::text;
  end loop;
  for l in select * from public.dsr_progress_lines where report_id = r.id loop
    if l.work_order_line_id is null or coalesce(l.quantity, 0) = 0 then
      -- An activity line or a removed line earns 0, so no reader counts it as unrated.
      update public.dsr_progress_lines set frozen_rate = null, frozen_rate_id = null, frozen_rate_source = null, frozen_amount = 0, frozen_at = now()
       where id = l.id;
      continue;
    end if;
    select * into v from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, r.variant_id, r.work_date, r.area_id);
    update public.dsr_progress_lines set frozen_rate = v.rate, frozen_rate_id = v.rate_id, frozen_rate_source = v.source,
           frozen_amount = case when v.rate is null then null else public.dsr_line_amount(l.quantity, v.rate) end, frozen_at = now()
     where id = l.id;
  end loop;
  update public.daily_site_reports set status = 'validated', validated_by = v_uid, validated_at = now(), updated_at = now() where id = r.id;
  perform public.dsr_log(r.id, v_org, 'validated', null);
  if r.supersedes_id is not null then
    update public.daily_site_reports set superseded_at = now() where id = r.supersedes_id and superseded_at is null;
    perform public.dsr_log(r.supersedes_id, v_org, 'superseded', r.correction_reason);
  end if;
end $function$;

create or replace function public.daily_report_may_decide(p_record uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (
    select from public.daily_site_reports d
     where d.id = p_record and d.org_id = (select public.auth_org_id())
       and d.author_id is distinct from (select auth.uid())
       and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))                          -- mut:dsr_foreman_never
       and (public.dsr_may_validate(d.project_id)
            or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))            -- mut:ss_dsr_default
  );
$$;

CREATE OR REPLACE FUNCTION public.dsr_validation_queue()
 RETURNS TABLE(report_id uuid, project_id uuid, work_order_id uuid, work_order_label text, work_date date, author_id uuid, author_name text, submitted_at timestamp with time zone, total_revenue numeric, unrated_lines integer, age_days integer, waiting_for_validator boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  return query
  select d.id, d.project_id, d.work_order_id, coalesce(w.wo_number || ' · ', '') || w.title, d.work_date, d.author_id,
         a.full_name, d.submitted_at,
         case
           when public.dsr_may_see_daily_revenue(d.project_id) then -- mut:ds_queue_revenue_gate
             coalesce((select sum(public.dsr_line_amount(l.quantity, v.rate)) from public.dsr_progress_lines l
                       left join lateral public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id) v on true
                       where l.report_id = d.id), 0)
           else null::numeric
         end,
         (select count(*)::integer from public.dsr_progress_lines l
           where l.report_id = d.id and l.work_order_line_id is not null and l.quantity > 0 and not exists (select 1 from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id))),
         greatest(0, (public.equipment_org_today(d.org_id) - d.work_date) - 1),
         not exists (select 1 from public.profiles pr join public.projects p on p.id = d.project_id
                      where pr.org_id = d.org_id and pr.status = 'active' and pr.id <> d.author_id
                        and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = pr.id)   -- mut:dsr_foreman_validator_count
                        and not public.is_light_role_key(pr.built_in_role)
                        and (pr.role in ('Admin','Finance')
                             or (pr.role = 'Project Manager' and p.project_manager_id = pr.id)
                             or public.dsr_fills_validate_role(d.org_id, pr.id)  -- mut:dsr_validate_org_role
                             or (pr.built_in_role = 'site_supervisor' and public.dsr_supervisor_validates_wo(d.org_id, pr.id, d.work_order_id))))
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    left join public.profiles a on a.id = d.author_id
   where d.org_id = (select public.auth_org_id()) and d.status = 'submitted' and d.archived_at is null
     and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))            -- mut:dsr_foreman_queue
     and d.author_id is distinct from (select auth.uid())                                          -- mut:rsd_queue_author
     and (public.dsr_may_validate(d.project_id)
          or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))   -- mut:ss_dsr_queue
   order by d.submitted_at, d.id;
end $function$;

create or replace function public.get_dsr_validation_route(p_report_id uuid)
  returns jsonb
  language plpgsql
  stable
  security invoker
  set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid            uuid := auth.uid();
  v_org            uuid;
  v_author         uuid;
  v_status         text;
  v_project        uuid;
  v_pm             uuid;
  v_pm_found       boolean := false;
  v_pm_name        text;
  v_pm_role        public.user_role;
  v_pm_active      boolean := false;
  v_pm_light       boolean := true;
  v_finance_admin  boolean;
  v_validate_roles text[];
  v_foreman        uuid;
begin
  if v_uid is null or not coalesce(public.is_active_member(), false) then
    raise exception 'your account is not an active member of this organisation, so it cannot read a validation route'
      using errcode = '42501';
  end if;

  select r.org_id, r.author_id, r.status, r.project_id
    into v_org, v_author, v_status, v_project
    from public.daily_site_reports r
   where r.id = p_report_id;

  if v_org is null or v_status is distinct from 'submitted' then
    return jsonb_build_object('approvers', '[]'::jsonb, 'route_kind', 'unavailable');
  end if;

  -- INV-3: the login of the foreman named on the report. The people rows stay closed to this caller: the helper answers this one id.
  v_foreman := public.dsr_report_foreman_profile(p_report_id);

  select p.project_manager_id into v_pm
    from public.projects p
   where p.id = v_project and p.org_id = v_org;
  if not found then
    return jsonb_build_object('approvers', '[]'::jsonb, 'route_kind', 'unavailable');
  end if;

  if v_pm is not null then
    select pr.full_name, pr.role, (pr.status = 'active'), public.is_light_role_key(pr.built_in_role)
      into v_pm_name, v_pm_role, v_pm_active, v_pm_light
      from public.profiles pr
     where pr.id = v_pm and pr.org_id = v_org;
    v_pm_found := found;
  end if;

  -- 2825: the effective validator keys (the Admin's list, else the default), naming only keys an eligible active
  -- member fills — the Admin's list by the held key, the default by held key or base level. Inlined because this
  -- function is security invoker: holds_job_role and the two definer helpers are not executable by the caller (1840).
  select coalesce(array_agg(distinct k order by k), '{}'::text[])
    into v_validate_roles
    from public.organizations o
    cross join lateral unnest(case when cardinality(o.daily_report_validate_roles) > 0
                                   then o.daily_report_validate_roles
                                   else array['project_control_manager', 'quantity_surveyor', 'site_supervisor']::text[] end) k  -- mut:rsd_dsr_default_keys
   where o.id = v_org
     and exists (
       select 1
         from public.profiles pr
        where pr.org_id = v_org
          and pr.status = 'active'
          and pr.id <> v_author
          and pr.id is distinct from v_foreman             -- mut:dsr_route_foreman_role
          and not public.is_light_role_key(pr.built_in_role)
          and ((cardinality(o.daily_report_validate_roles) > 0 and pr.built_in_role = k)
               or (cardinality(o.daily_report_validate_roles) = 0
                   and (pr.built_in_role = k
                        or (pr.built_in_role is null and k <> 'site_supervisor' and pr.role = public.built_in_role_base(k))))));  -- mut:dsr_route_validate_roles, mut:ss_route_held

  if v_pm_found
     and v_pm_role = 'Project Manager'
     and v_pm_active
     and not v_pm_light
     and v_pm is distinct from v_author
     and v_pm is distinct from v_foreman              -- mut:dsr_route_foreman_pm
     and btrim(coalesce(v_pm_name, '')) <> '' then
    return jsonb_build_object(
      'approvers', jsonb_build_array(
        jsonb_build_object('id', v_pm, 'name', v_pm_name, 'role', v_pm_role::text)),
      'route_kind', 'project_manager')
      || case when cardinality(v_validate_roles) > 0
              then jsonb_build_object('validate_roles', to_jsonb(v_validate_roles))
              else '{}'::jsonb end;
  end if;

  select exists (
    select 1
      from public.profiles pr
     where pr.org_id = v_org
       and pr.status = 'active'
       and pr.role in ('Admin', 'Finance')
       and not public.is_light_role_key(pr.built_in_role)
       and pr.id is distinct from v_foreman            -- mut:dsr_route_foreman_admin
       and pr.id <> v_author)
    into v_finance_admin;

  return jsonb_build_object(
    'approvers', '[]'::jsonb,
    'route_kind', case
      when v_finance_admin then 'finance_admin'
      when cardinality(v_validate_roles) > 0 then 'job_roles'
      else 'nobody'
    end)
    || case when cardinality(v_validate_roles) > 0
            then jsonb_build_object('validate_roles', to_jsonb(v_validate_roles))
            else '{}'::jsonb end;
end $$;

create or replace function public.my_waiting_decisions()
  returns table (kind text, record_id uuid, project_id uuid, title text, created_at timestamptz)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_role user_role := public.auth_role();
  v_persons uuid[] := (select coalesce(array_agg(pe.id), '{}'::uuid[]) from public.people pe where pe.profile_id = v_uid);   -- the caller's own person ids, read once
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();   -- a light account decides nothing and sees no list (1209)
  if v_role is null or v_uid is null then return; end if;
  return query
  -- Each decision helper below depends on the caller (constant for this call) and on a few columns of its row, not on the row's
  -- identity. It is therefore run once per distinct combination of those columns (on one representative row) instead of once per
  -- row; the helper stays the single rule, and the rows listed are the same.
  with dr_ok as materialized (
    select g.project_id, g.work_order_id, g.is_author, g.is_foreman
      from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false))      -- 2886: the supervisor's arm is per work order (mut:ss_queue_per_wo); INV-3: the foreman is part of the key
                   d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, coalesce(d.foreman_person_id = any(v_persons), false) as is_foreman, d.id
              from public.daily_site_reports d
             where d.org_id = v_org and d.status = 'submitted'
             order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), d.id) g
     where public.daily_report_may_decide(g.id)
  ), wo_ok as materialized (
    select g.non_positive, g.value_set, g.value_setter
      from (select distinct on ((coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by)
                   (coalesce(w.order_value, 0) <= 0) as non_positive, (w.order_value_set_at is not null) as value_set,
                   w.order_value_set_by as value_setter, w.id
              from public.work_orders w
             where w.org_id = v_org and w.status = 'Draft'
             order by (coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by, w.id) g
     where public.work_order_issue_may_decide(g.id)
  ), dl_ok as materialized (
    select g.requester
      from (select distinct on (pr.requested_by_id) pr.requested_by_id as requester, pr.id
              from public.procurements pr
             where pr.org_id = v_org and pr.status = 'Ordered'
             order by pr.requested_by_id, pr.id) g
     where public.delivery_record_may_decide(g.id)
  )
  select waiting.kind, waiting.record_id, waiting.project_id, waiting.title, waiting.created_at
    from (
  -- daily_report
  select 'daily_report'::text, d.id, d.project_id,
         (coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(d.work_date, 'YYYY-MM-DD'))::text,
         coalesce(d.submitted_at, d.updated_at)
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    join dr_ok on dr_ok.project_id = d.project_id and dr_ok.work_order_id = d.work_order_id and dr_ok.is_author = (d.author_id is not distinct from v_uid)
                  and dr_ok.is_foreman = coalesce(d.foreman_person_id = any(v_persons), false)   -- mut:dsr_waiting_foreman_key
   where d.org_id = v_org and d.status = 'submitted'
  union all
  -- work_order_issue: the gate's role set; a Project Manager only for the projects they manage; money rows follow the SoD predicate
  select 'work_order_issue'::text, w.id, w.project_id, (coalesce(w.wo_number || ' · ', '') || w.title)::text, w.created_at
    from public.work_orders w
    join public.projects p on p.id = w.project_id
    join wo_ok on wo_ok.non_positive = (coalesce(w.order_value, 0) <= 0) and wo_ok.value_set = (w.order_value_set_at is not null)
              and wo_ok.value_setter is not distinct from w.order_value_set_by
   where w.org_id = v_org and w.status = 'Draft'
     and (v_role <> 'Project Manager' or p.project_manager_id = v_uid)
     and coalesce(w.order_value, 0) > 0 and w.order_value_set_by is not null and w.order_value_set_by is distinct from v_uid
  union all
  -- delivery_record
  select 'delivery_record'::text, pr.id, pr.project_id, pr.title::text, pr.updated_at
    from public.procurements pr
    left join public.projects p on p.id = pr.project_id
    join dl_ok on dl_ok.requester is not distinct from pr.requested_by_id
   where pr.org_id = v_org and pr.status = 'Ordered'
     and (v_role <> 'Project Manager' or pr.requested_by_id = v_uid or p.project_manager_id = v_uid)
  union all
  -- quantity_change
  select 'quantity_change'::text, q.id, q.project_id, coalesce(w.wo_number || ' · ', '') || w.title, coalesce(q.submitted_at, q.updated_at)
    from public.quantity_change_requests q
    join public.work_orders w on w.id = q.work_order_id
   where q.org_id = v_org and q.status = 'pending_approval' and public.quantity_change_may_decide(q.id)
  union all
  -- certificate
  select 'certificate'::text, c.id, c.project_id, pr.title::text, coalesce(c.submitted_at, c.created_at)
    from public.subcontract_certificates c
    join public.procurements pr on pr.id = c.procurement_id
   where c.org_id = v_org and c.status = 'submitted' and public.certificate_may_decide(c.id)
     and public.actor_sees_spend(pr.project_id, pr.requested_by_id)
  union all
  -- transfer_receipt: narrower than the gate on purpose (a senior role may receive any transfer; only those addressed to the caller or kept by them are waiting for them)
  select 'transfer_receipt'::text, x.id, w.project_id, (x.number || ' · ' || w.name)::text, x.sent_at
    from public.stock_transfers x
    join public.stock_warehouses w on w.id = x.to_warehouse_id
   where x.org_id = v_org and x.status = 'Sent' and x.sent_by is distinct from v_uid
     and public.transfer_receipt_may_decide(x.id)
     and (x.to_user_id = v_uid or exists (select 1 from public.stock_warehouse_keepers k
                                           where k.org_id = x.org_id and k.user_id = v_uid and k.warehouse_id = x.to_warehouse_id))
  union all
  -- equipment_plan
  select 'equipment_plan'::text, e.id, e.project_id, (pj.name || ' · ' || to_char(e.plan_month, 'YYYY-MM'))::text, coalesce(e.submitted_at, e.created_at)
    from public.equipment_plans e
    join public.projects pj on pj.id = e.project_id
   where e.org_id = v_org and e.status = 'Submitted' and public.equipment_plan_approver_ok(e.id)
  union all
  -- stock_writeoff: a Draft adjustment, or a count with a difference, that the caller may post (stock_assert_writeoff_approver, 0416:
  -- never its author, and rank 20 or above). A count with no difference is not listed: its author posts it (FR-STK-062).
  select 'stock_writeoff'::text, sd.id, wh.project_id, (sd.number || ' · ' || wh.name)::text, sd.created_at
    from public.stock_documents sd
    join public.stock_warehouses wh on wh.id = sd.warehouse_id
   where sd.org_id = v_org and sd.status = 'Draft' and sd.kind in ('adjustment', 'count')
     and public.stock_writeoff_may_decide(sd.id)
     and (sd.kind = 'adjustment'
          or exists (select 1 from public.stock_document_lines sl
                       left join public.stock_balances sb on sb.item_id = sl.item_id and sb.warehouse_id = sd.warehouse_id
                      where sl.document_id = sd.id and sl.counted_quantity is distinct from coalesce(sb.qty_on_hand, 0)))
  union all
  -- attendance_decision: a work order's day with a second time record that disagrees with the site report's figure and is not decided,
  -- for the people attendance_second_record_may_decide() names, never one who recorded either figure (attendance_second_record_decide, 1701).
  -- One row per report: the decision is made on the site report of that day, which is where the row opens.
  select 'attendance_decision'::text, dr.id, dr.project_id,
         (coalesce(aw.wo_number || ' · ', '') || aw.title || ' · ' || to_char(dr.work_date, 'YYYY-MM-DD'))::text,
         min(asr.recorded_at)
    from public.daily_site_reports dr
    join public.work_orders aw on aw.id = dr.work_order_id
    join public.attendance_second_records asr on asr.work_order_id = dr.work_order_id and asr.work_date = dr.work_date and asr.org_id = v_org
    join public.attendance_days ad on ad.worker_id = asr.worker_id and ad.work_order_id = asr.work_order_id and ad.work_date = asr.work_date
   where dr.org_id = v_org and dr.supersedes_id is null and dr.archived_at is null
     -- 3182: one row for each work order and date: the earliest original report of the day is the record that opens.
     and not exists (select 1 from public.daily_site_reports e where e.org_id = v_org and e.work_order_id = dr.work_order_id and e.work_date = dr.work_date
                      and e.supersedes_id is null and e.archived_at is null and (e.created_at, e.id) < (dr.created_at, dr.id))
     and asr.decided_at is null and ad.locked_at is null and ad.submitted_at is null
     and public.attendance_decision_may_decide(asr.id)
     and public.attendance_day_undecided(asr.worker_id, asr.work_order_id, asr.work_date)
   group by dr.id, dr.project_id, aw.wo_number, aw.title, dr.work_date
  union all
  -- One decision job per order; the order receiving screen presents every pending count on it.
  select 'order_receiving'::text, po.id, p.project_id, (coalesce(po.po_number, p.title))::text, min(r.created_at)
    from public.order_receiving_requests r
    join public.purchase_orders po on po.id=r.po_id
    join public.procurements p on p.id=po.procurement_id
    join public.order_receiving_settings s on s.org_id=r.org_id and s.enabled
   where r.org_id=v_org and not public.order_receiving_approval_current(r.id) and r.stock_document_id is null and r.receiver_id<>v_uid
     and public.order_receiving_purchaser()
     and public.actor_sees_spend(p.project_id, p.requested_by_id)                                       -- mut:opm_recv_wait
     and not coalesce(public.domain_externally_owned(v_org,'procurement'),false)
     and not coalesce(public.domain_externally_owned(v_org,'inventory'),false)
   group by po.id,p.project_id,po.po_number,p.title
  union all
  -- check_in: an outside-area phone clock-in waiting for the supervisor named to decide it (the same gate the Crews cards use)
  select 'check_in'::text, q.id, w.project_id, (pe.name || ' · ' || w.title)::text, q.checked_in_at
    from public.phone_check_ins q
    join public.work_orders w on w.id = q.work_order_id
    join public.people pe on pe.id = q.worker_id
   where q.org_id = v_org and q.status = 'pending' and public.phone_check_in_may_decide(q.id)
    ) as waiting(kind, record_id, project_id, title, created_at)
   order by waiting.created_at asc nulls last, waiting.kind asc, waiting.record_id asc;
end; $$;

CREATE OR REPLACE FUNCTION public.dsr_save_draft(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_id uuid; v_req uuid; v_wo record; v_date date; r public.daily_site_reports;
  v_variant uuid; v_weather uuid; v_start time; v_end time; v_crew uuid; v_person uuid; v_area uuid;
  v_expected timestamptz;
  v_foreman uuid; v_existing uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'report must be an object' using errcode = '22023'; end if;
  begin v_id := (p->>'id')::uuid; v_req := (p->>'client_request_id')::uuid; v_variant := (p->>'variant_id')::uuid;
        v_weather := (p->>'weather_id')::uuid; v_start := (p->>'start_time')::time; v_end := (p->>'end_time')::time;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  -- The link is optional and a payload without the keys leaves it as it is (a queued older client never wipes it).
  begin v_crew := (p->>'crew_id')::uuid; v_person := (p->>'person_id')::uuid; v_area := (p->>'area_id')::uuid;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  -- 3008: an optional revision the caller last read (the report's updated_at). Absent = the old behaviour, so an older client is unchanged.
  begin v_expected := (p->>'expected_revision')::timestamptz;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  -- 3182: the foreman is optional. A payload without the key leaves it as it is (a queued older client never wipes it).
  begin v_foreman := (p->>'foreman_person_id')::uuid;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;
  if v_foreman is not null and not exists (select 1 from public.people pe where pe.id = v_foreman and pe.org_id = v_org) then
    raise exception 'FOREMAN_UNKNOWN: unknown foreman' using errcode = '23503';
  end if;

  if v_id is null then
    -- NFR-DSR-004: a retried create returns the report it already made.
    if v_req is not null then
      select id into v_id from public.daily_site_reports where org_id = v_org and client_request_id = v_req;
      if v_id is not null then return v_id; end if;
    end if;
    begin v_date := (p->>'work_date')::date; exception when others then v_date := null; end;
    if v_date is null then raise exception 'work_date is required' using errcode = '22023'; end if;
    select w.id, w.project_id, w.status into v_wo from public.work_orders w
     where w.id = (p->>'work_order_id')::uuid and w.org_id = v_org;
    if v_wo.id is null then raise exception 'work order not found' using errcode = 'P0002'; end if;
    if not public.dsr_may_enter(v_wo.project_id) then
      raise exception 'you cannot enter site reports on this project' using errcode = '42501';
    end if;
    -- Two foremen do not wait for each other: the key carries the foreman.
    perform pg_advisory_xact_lock(hashtextextended('dsr:' || v_wo.id::text || ':' || v_date::text || ':' || coalesce(v_foreman::text, '-'), 0));
    -- REQ-03: one original report for each foreman, work order and date. The refusal carries the id of the existing report.
    select d.id into v_existing from public.daily_site_reports d
     where d.work_order_id = v_wo.id and d.work_date = v_date and d.foreman_person_id is not distinct from v_foreman
       and d.supersedes_id is null and d.archived_at is null order by d.created_at, d.id limit 1;
    if v_existing is not null then
      raise exception 'A report exists for this date' using errcode = '23505', detail = v_existing::text;
    end if;
    insert into public.daily_site_reports (org_id, project_id, work_order_id, work_date, author_id, client_request_id, foreman_person_id)
    values (v_org, v_wo.project_id, v_wo.id, v_date, v_uid, v_req, v_foreman) returning * into r;
    perform public.dsr_log(r.id, v_org, 'created', null);
  else
    select * into r from public.daily_site_reports where id = v_id and org_id = v_org for update;
    if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
    if r.status not in ('draft','returned') then
      raise exception 'only a draft or returned report can be edited' using errcode = '42501';
    end if;
    if r.author_id <> v_uid and not public.dsr_may_enter(r.project_id) then
      raise exception 'you cannot edit this report' using errcode = '42501';
    end if;
    -- Checked under the row lock taken above, so a second writer cannot slip between this check and the update below.
    if v_expected is null or r.updated_at is distinct from v_expected then
      raise exception 'DSR_STALE: read the report again before saving it' using errcode = 'DS002';
    end if;
    -- 3182: the foreman changes only while the report is a draft or returned (checked above), under the lock and the duplicate test of the new key.
    if p ? 'foreman_person_id' and v_foreman is distinct from r.foreman_person_id then
      if r.supersedes_id is not null then
        raise exception 'the foreman of a correction cannot change' using errcode = '42501';
      end if;
      perform pg_advisory_xact_lock(hashtextextended('dsr:' || r.work_order_id::text || ':' || r.work_date::text || ':' || coalesce(v_foreman::text, '-'), 0));
      select d.id into v_existing from public.daily_site_reports d
       where d.work_order_id = r.work_order_id and d.work_date = r.work_date and d.foreman_person_id is not distinct from v_foreman
         and d.id <> r.id and d.supersedes_id is null and d.archived_at is null order by d.created_at, d.id limit 1;
      if v_existing is not null then
        raise exception 'A report exists for this date' using errcode = '23505', detail = v_existing::text;
      end if;
      update public.daily_site_reports set foreman_person_id = v_foreman where id = r.id;
    end if;
  end if;

  if v_variant is not null and not exists (select 1 from public.rate_catalogue_variants v where v.id = v_variant and v.project_id = r.project_id) then
    raise exception 'work location must belong to this contract' using errcode = '23514';
  end if;
  if v_weather is not null and not exists (select 1 from public.dsr_weather_conditions w where w.id = v_weather and w.org_id = v_org) then
    raise exception 'unknown weather' using errcode = '23503';
  end if;
  if p ? 'crew_id' or p ? 'person_id' then
    if v_crew is not null and v_person is not null then
      raise exception 'SR_LINK: link a report to a crew or to a person, not both' using errcode = '23514';
    end if;
    if v_crew is not null and not exists (select 1 from public.crews c where c.id = v_crew and c.org_id = v_org) then
      raise exception 'SR_LINK: unknown crew' using errcode = '23503';
    end if;
    if v_person is not null and not exists (select 1 from public.people pe where pe.id = v_person and pe.org_id = v_org) then
      raise exception 'SR_LINK: unknown person' using errcode = '23503';
    end if;
    update public.daily_site_reports set crew_id = v_crew, person_id = v_person where id = r.id;
  end if;
  if p ? 'area_id' then
    if v_area is not null and not exists (select 1 from public.work_order_areas a where a.id = v_area and a.org_id = v_org) then
      raise exception 'AREA_UNKNOWN: unknown area' using errcode = '23503';
    end if;
    update public.daily_site_reports set area_id = v_area where id = r.id;
  end if;
  update public.daily_site_reports set variant_id = v_variant, start_time = v_start, end_time = v_end, weather_id = v_weather,
         weather_note = nullif(btrim(coalesce(p->>'weather_note', '')), ''), note = nullif(btrim(coalesce(p->>'note', '')), ''),
         updated_at = now()
   where id = r.id returning * into r;
  perform public.dsr_replace_lines(r, p);
  return r.id;
end $function$;

create or replace function public.wo_daily_target_vs_actual(p_work_order uuid, p_as_of date default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  w public.work_orders; v_as_of date; s record; v_days jsonb;
begin
  perform public.assert_not_light();
  if not public.is_active_member() then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into w from public.work_orders where id = p_work_order and org_id = public.auth_org_id();
  if w.id is null then raise exception 'work order not found' using errcode = 'P0002'; end if;
  if not (public.dsr_may_see_revenue(w.project_id)
          or public.actor_holds_job_role('planner')
          or public.actor_holds_job_role('lead_engineer')) then -- mut:rr_lead_daily_target
    raise exception 'WDT_ROLE: you cannot see revenue on this project' using errcode = '42501';
  end if;
  if not public.revenue_plan_enabled(w.org_id) then return null; end if;
  v_as_of := coalesce(p_as_of, public.wrp_org_today(w.org_id));
  if v_as_of not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'WDT_DATE: enter a real date' using errcode = '23514';
  end if;
  select * into s from public.wdt_month_summary(w.id, v_as_of);
  select coalesce(jsonb_agg(jsonb_build_object(
      'date', x.day, 'working', public.org_is_working_day(w.org_id, x.day),
      'non_working_label', (select n.label from public.org_non_working_dates n where n.org_id = w.org_id and n.work_date = x.day),
      'is_listed', exists (select 1 from public.org_non_working_dates n where n.org_id = w.org_id and n.work_date = x.day),
      'has_target', x.tgt is not null, 'target', coalesce(x.tgt, 0)::text, 'actual', x.act::text,
      'gap', (x.act - coalesce(x.tgt, 0))::text, 'pending_reports', x.pend) order by x.day), '[]'::jsonb)
    into v_days from (
      select d::date as day,
        (select p.amount from public.work_order_revenue_plan p where p.work_order_id = w.id and p.plan_date = d::date) as tgt,
        coalesce((select sum(l.frozen_amount) from public.dsr_progress_lines l join public.daily_site_reports r on r.id = l.report_id
                   where r.work_order_id = w.id and r.status = 'validated' and r.superseded_at is null and r.archived_at is null
                     and r.work_date = d::date), 0) as act,
        (select count(*)::integer from public.daily_site_reports r where r.work_order_id = w.id and r.status = 'submitted'
            and r.superseded_at is null and r.archived_at is null and r.work_date = d::date) as pend
      from generate_series(s.month_start, s.month_end, interval '1 day') d) x;
  return jsonb_build_object(
    'work_order_id', w.id, 'currency', w.currency, 'as_of', v_as_of, 'month', s.month_start, 'has_target', s.has_target,
    'month_target', s.month_target::text, 'mtd_target', s.mtd_target::text, 'mtd_actual', s.mtd_actual::text,
    'mtd_gap', (s.mtd_actual - s.mtd_target)::text,
    'elapsed_working_days', s.elapsed_working_days, 'remaining_working_days', s.remaining_working_days,
    'projection', s.projection::text, 'projected_gap', (s.projection - s.month_target)::text,
    'days', v_days);
end $$;

create or replace function public.wrp_figures(p_work_order uuid, p_as_of date)
  returns table (has_plan boolean, plan_to_date numeric, actual_to_date numeric, plan_total numeric, pending_reports integer)
  language sql stable security definer set search_path = public, pg_temp as $$
  select
    exists (select 1 from public.work_order_revenue_plan p where p.work_order_id = p_work_order),
    coalesce((select sum(p.amount) from public.work_order_revenue_plan p where p.work_order_id = p_work_order and p.plan_date <= p_as_of), 0),
    coalesce((select sum(l.frozen_amount) from public.dsr_progress_lines l join public.daily_site_reports d on d.id = l.report_id
               where d.work_order_id = p_work_order and d.status = 'validated' and d.superseded_at is null and d.archived_at is null
                 and d.work_date <= p_as_of), 0),
    coalesce((select sum(p.amount) from public.work_order_revenue_plan p where p.work_order_id = p_work_order), 0),
    (select count(*)::integer from public.daily_site_reports d
      where d.work_order_id = p_work_order and d.status = 'submitted' and d.superseded_at is null and d.archived_at is null)
$$;

create or replace function public.site_lost_time_by_cause(p_from date, p_to date, p_project uuid default null, p_work_order uuid default null)
  returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_role user_role := public.auth_role(); v_uid uuid := auth.uid(); v_out jsonb;
begin
  perform public.assert_not_light();
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  if not public.is_active_member() or v_role is null or v_role not in ('Admin', 'Executive', 'Engineer', 'Project Manager') then
    raise exception 'lost time by cause is for Admin, Executive, Engineer and project managers' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from + 1 > 92 then
    raise exception 'the range is 1 to 92 days' using errcode = '22023', detail = 'range-invalid';
  end if;
  with r as (
    select d.id from public.daily_site_reports d join public.projects p on p.id = d.project_id
     where d.org_id = v_org and d.archived_at is null and d.status in ('submitted', 'validated') and d.superseded_at is null
       and d.work_date between p_from and p_to
       and (p_project is null or d.project_id = p_project) and (p_work_order is null or d.work_order_id = p_work_order)
       and (v_role in ('Admin', 'Executive', 'Engineer') or p.project_manager_id = v_uid)
  ), by_cause as (
    select ir.id as reason_id, ir.label, (ir.archived_at is not null) as archived, sum(ip.minutes)::int as minutes
      from public.dsr_idle_periods ip
      join r on r.id = ip.report_id
      join public.dsr_idle_reasons ir on ir.id = ip.reason_id and ir.org_id = v_org
     group by ir.id, ir.label, ir.archived_at
  )
  select jsonb_build_object(
           'from', p_from, 'to', p_to,
           'total_minutes', coalesce((select sum(minutes) from by_cause), 0)::int,
           'report_count', (select count(*) from r)::int,
           'rows', coalesce((select jsonb_agg(jsonb_build_object('reason_id', b.reason_id, 'label', b.label, 'archived', b.archived,
                      'minutes', b.minutes) order by b.minutes desc, b.label) from by_cause b), '[]'::jsonb))
    into v_out;
  return v_out;
end; $$;

create or replace function public.dsr_photo_addable(p_report uuid, p_kind text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  return coalesce(exists (select 1 from public.daily_site_reports d
    where d.id = p_report and d.org_id = public.auth_org_id() and public.is_active_member()
      and (d.author_id = auth.uid() or public.dsr_may_enter(d.project_id))
      and (d.status in ('draft','returned') or (d.status = 'submitted' and p_kind = 'paper_form'))), false);
end $$;

create or replace function public.dsr_remove_paper_form_photo(p_photo uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v dsr_photos; v_status text;
begin
  perform public.assert_not_light();
  select * into v from public.dsr_photos where id = p_photo and org_id = public.auth_org_id();
  if v.id is null or not public.is_active_member() then
    raise exception 'photo not found' using errcode = '42501';
  end if;
  select d.status into v_status from public.daily_site_reports d where d.id = v.report_id for update;
  if v_status <> 'submitted' or v.kind <> 'paper_form'
     or not (v.uploaded_by_id = auth.uid() or public.auth_role() = 'Admin') then
    raise exception 'photo cannot be removed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.dsr_photos o where o.report_id = v.report_id and o.kind = 'paper_form' and o.id <> v.id) then
    raise exception 'a submitted report keeps one paper-form photo' using errcode = '23514';
  end if;
  delete from public.dsr_photos where id = v.id;
  -- The entry follows the delete in the same transaction: a refused removal writes nothing, and the
  -- reason names the file alone (the path's org and report ids are noise in the history).
  perform public.dsr_log(v.report_id, v.org_id, 'photo_removed', left(regexp_replace(v.file_path, '^.*/', ''), 500));
end $$;

create or replace function public.notify_requester_dsr_returned() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_label text;
begin
  if old.status is distinct from new.status and old.status = 'submitted' and new.status = 'returned' then
    select coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(new.work_date, 'YYYY-MM-DD') into v_label
      from public.work_orders w where w.id = new.work_order_id;
    perform public.notify_workflow_user(new.org_id, new.author_id, 'Your daily report was sent back', nullif(btrim(coalesce(new.returned_reason, '')), ''),
      'warning', 'daily_site_report', new.id, v_label);
  end if;
  return new;
end; $$;

create or replace function public.dsr_check_step_on(p_org uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$ select false $$;

drop function public.set_daily_report_steps(boolean, text[], text[], boolean);
drop function public.get_daily_report_steps();
drop function public.dsr_mark_checked(uuid, timestamptz, text);
drop function public.dsr_save_check(uuid, timestamptz, jsonb);
drop function public.dsr_item_label(uuid);
drop function public.dsr_assert_may_check(public.daily_site_reports, uuid);
drop function public.dsr_check_possible(uuid);
drop function public.dsr_may_check(uuid);
drop trigger daily_site_reports_zz_people on public.daily_site_reports;
drop function public.check_dsr_report_people();
alter table public.daily_site_reports
  drop constraint daily_site_reports_checked_stamped,
  drop constraint daily_site_reports_validator_apart,
  drop constraint daily_site_reports_checker_apart;
alter table public.daily_site_reports
  drop column checked_by, drop column checked_at, drop column entered_by_ids, drop column checked_by_ids;
alter table public.dsr_events drop constraint dsr_events_action_check;
alter table public.dsr_events add constraint dsr_events_action_check
  check (action in ('created','submitted','validated','returned','corrected','superseded','withdrawn','photo_removed'));
alter table public.daily_site_reports drop constraint daily_site_reports_status_check;
alter table public.daily_site_reports add constraint daily_site_reports_status_check check (status in ('draft','submitted','validated','returned'));
drop trigger trg_organizations_guard_daily_report_step_roles on public.organizations;
drop function public.guard_daily_report_step_roles();
alter table public.organizations
  drop column daily_report_check_step, drop column daily_report_enter_roles, drop column daily_report_check_roles, drop column dsr_checker_sees_revenue;
