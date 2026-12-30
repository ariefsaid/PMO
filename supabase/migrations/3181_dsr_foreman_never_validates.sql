-- A daily site report can name its foreman, and the named foreman never validates that report (INV-3).
-- Part (b) of the first story of the daily sales epic. This migration adds the column and the refusal only.
-- Nobody can set the column yet: the table grants select only, and dsr_save_draft does not accept it. The picker, the
-- unique index and the other reads come with part (a), after this refusal is live.
-- daily_site_reports.foreman_person_id references people(id). A trigger refuses a person of another organisation (42501, one
-- uniform answer that does not tell whether the id exists).
-- The refusal is in the shared decision predicate (daily_report_may_decide), in dsr_validate, in dsr_validation_queue (the
-- list, and the count that says whether any validator can still decide) and in my_waiting_decisions (the rows, and the key that
-- lets one row stand for the rows with the same people).
-- Each restated body is the live body of its last migration (dsr_validate 2765, daily_report_may_decide 2886, dsr_validation_queue
-- 3118, my_waiting_decisions 2952) with only the foreman added. The bodies were compared with the migration files, not with a
-- running database: the live bodies still need the compare before production.
-- dsr_return (2886) refuses the named foreman exactly where it refuses the author. get_dsr_validation_route (2886) names neither the
-- foreman as approver nor a job role that only the foreman fills. It is security invoker and the people rows are closed to some
-- callers, so it asks the small definer function dsr_report_foreman_profile for the one id.
-- Test: supabase/tests/3181_dsr_foreman_never_validates.test.sql. Rollback: rollback/3181_dsr_foreman_never_validates_down.sql.
-- drops: my_waiting_decisions() | "declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_role user_role := public.auth_role();" | the caller's own person ids are read once into a variable
-- drops: my_waiting_decisions() | "select g.project_id, g.work_order_id, g.is_author" | the key gains the foreman, so a row decides with its own kind of person
-- drops: my_waiting_decisions() | "from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid))" | the key gains the foreman
-- drops: my_waiting_decisions() | "d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, d.id" | the key gains the foreman
-- drops: my_waiting_decisions() | "order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), d.id) g" | the key gains the foreman
-- drops: daily_report_may_decide(uuid) | "where d.id = p_record and d.org_id = public.auth_org_id()" | the same comparison, asked once per read (check:slow-sql)
-- drops: daily_report_may_decide(uuid) | "and d.author_id is distinct from auth.uid()" | the same comparison, asked once per read (check:slow-sql)
-- drops: dsr_return(uuid,text) | "if r.author_id = auth.uid() or not (public.dsr_may_validate(r.project_id)" | the same comparison, asked once per read (check:slow-sql)

alter table public.daily_site_reports add column foreman_person_id uuid references public.people(id);

create or replace function public.check_dsr_foreman_same_org() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.foreman_person_id is not null
     and not exists (select 1 from public.people p where p.id = new.foreman_person_id and p.org_id = new.org_id) then
    raise exception 'foreman not in this organization' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.check_dsr_foreman_same_org() from public, anon, authenticated, service_role;

-- zz_ so that it fires after the org stamp (triggers fire in name order).
create trigger daily_site_reports_zz_foreman_same_org
  before insert or update of foreman_person_id, org_id on public.daily_site_reports
  for each row execute function public.check_dsr_foreman_same_org();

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
  for l in select * from public.dsr_progress_lines where report_id = r.id loop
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
           when public.dsr_may_see_revenue(d.project_id) then -- mut:dsr_queue_revenue_mask
             coalesce((select sum(public.dsr_line_amount(l.quantity, v.rate)) from public.dsr_progress_lines l
                       left join lateral public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id) v on true
                       where l.report_id = d.id), 0)
           else null::numeric
         end,
         (select count(*)::integer from public.dsr_progress_lines l
           where l.report_id = d.id and not exists (select 1 from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id))),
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

-- The login of the foreman named on a report of the caller's organisation, for the validation route (security invoker, which cannot
-- read people rows the caller's role hides). It answers this one id and no other people field. Null: no foreman, or no such report.
create or replace function public.dsr_report_foreman_profile(p_report uuid) returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();          -- mut:dsr_foreman_helper_light
  perform public.assert_is_active_member();   -- mut:dsr_foreman_helper_active
  -- The report's own read rule (daily_site_reports_select): a report of the caller's organisation. Nothing else is returned.
  return (select pe.profile_id
            from public.daily_site_reports d
            join public.people pe on pe.id = d.foreman_person_id
           where d.id = p_report and d.org_id = (select public.auth_org_id()));
end $$;
revoke all on function public.dsr_report_foreman_profile(uuid) from public, anon;
grant execute on function public.dsr_report_foreman_profile(uuid) to authenticated;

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
