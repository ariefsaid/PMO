-- Each foreman gets their own daily site report for a work order and day (part (a) of the first story of the daily sales epic).
-- Part (b), 3181, added the column and the refusal of the named foreman. This migration lets a person name the foreman and lets several reports
-- share a day.
-- Index swap, in this order: the new unique index first ("no foreman" counts as one value), then the old index goes, then the foreman filter index.
-- Reports from before have no foreman, so they stay valid under the new index.
-- dsr_save_draft: the lock key and the duplicate test carry the foreman. The refusal (23505) names the existing report in DETAIL. The replay by
-- client_request_id stays first. The foreman can change while the report is a draft or returned, under the same lock and test.
-- dsr_correct copies the foreman. get_work_order_effective_hours returns one row for each day: a day with two reports adds their minutes.
-- my_waiting_decisions lists an undecided attendance record once for each work order and day: the earliest original report of the day opens.
-- Each restated body is the live body of its last migration (dsr_save_draft 3008, dsr_correct 3165, get_work_order_effective_hours 1823,
-- my_waiting_decisions 3181), compared with the migration files and not with a running database.
-- Test: supabase/tests/3182_dsr_foreman_reports.test.sql. Rollback: rollback/3182_dsr_foreman_reports_down.sql.
-- drops: dsr_correct(uuid,text) | "author_id, area_id, crew_id, person_id, variant_id, start_time, end_time, weather_id, weather_note, note)" | a correction keeps the foreman
-- drops: dsr_correct(uuid,text) | "auth.uid(), r.area_id, r.crew_id, r.person_id, r.variant_id, r.start_time, r.end_time, r.weather_id, r.weather_note, r.note)" | a correction keeps the foreman
-- drops: dsr_save_draft(jsonb) | "perform pg_advisory_xact_lock(hashtextextended('dsr:' || v_wo.id::text || ':' || v_date::text, 0));" | the foreman joins the lock key, the duplicate test and the insert
-- drops: dsr_save_draft(jsonb) | "if exists (select 1 from public.daily_site_reports d where d.work_order_id = v_wo.id and d.work_date = v_date" | the foreman joins the lock key, the duplicate test and the insert
-- drops: dsr_save_draft(jsonb) | "and d.supersedes_id is null and d.archived_at is null) then" | the foreman joins the lock key, the duplicate test and the insert
-- drops: dsr_save_draft(jsonb) | "raise exception 'A report exists for this date' using errcode = '23505';" | the foreman joins the lock key, the duplicate test and the insert
-- drops: dsr_save_draft(jsonb) | "insert into public.daily_site_reports (org_id, project_id, work_order_id, work_date, author_id, client_request_id)" | the foreman joins the lock key, the duplicate test and the insert
-- drops: dsr_save_draft(jsonb) | "values (v_org, v_wo.project_id, v_wo.id, v_date, v_uid, v_req) returning * into r;" | the foreman joins the lock key, the duplicate test and the insert
-- drops: get_work_order_effective_hours(uuid,date,date) | "select d.work_date," | one row for each day: the reports of a day add up
-- drops: get_work_order_effective_hours(uuid,date,date) | "d.total_minutes," | one row for each day: the reports of a day add up
-- drops: get_work_order_effective_hours(uuid,date,date) | "coalesce(sum(ip.minutes), 0)::integer," | one row for each day: the reports of a day add up
-- drops: get_work_order_effective_hours(uuid,date,date) | "case when d.total_minutes is null then null" | one row for each day: the reports of a day add up
-- drops: get_work_order_effective_hours(uuid,date,date) | "else greatest(d.total_minutes - coalesce(sum(ip.minutes), 0), 0)::integer end," | one row for each day: the reports of a day add up
-- drops: get_work_order_effective_hours(uuid,date,date) | "d.total_minutes is not null" | one row for each day: the reports of a day add up
-- drops: get_work_order_effective_hours(uuid,date,date) | "group by d.id, d.work_date, d.total_minutes" | one row for each day: the reports of a day add up
-- drops: get_work_order_effective_hours(uuid,date,date) | "order by d.work_date;" | one row for each day: the reports of a day add up

create unique index daily_site_reports_one_per_foreman on public.daily_site_reports
  (work_order_id, work_date, (coalesce(foreman_person_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  where supersedes_id is null and archived_at is null;
drop index public.daily_site_reports_one_per_day;
create index daily_site_reports_foreman_date on public.daily_site_reports (org_id, foreman_person_id, work_date desc)
  where foreman_person_id is not null;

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

CREATE OR REPLACE FUNCTION public.dsr_correct(p_report uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid; r public.daily_site_reports; n public.daily_site_reports; v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if char_length(v_reason) not between 1 and 500 then raise exception 'a reason is required to correct a report' using errcode = '22023'; end if;
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  perform public.dsr_check_correction_state(r.status, r.superseded_at);
  perform public.dsr_check_correction_right(v_org, r.project_id, r.work_order_id);
  perform public.dsr_check_correction_single(r.id);
  insert into public.daily_site_reports (org_id, project_id, work_order_id, work_date, version, supersedes_id, correction_reason,
         author_id, area_id, crew_id, person_id, variant_id, start_time, end_time, weather_id, weather_note, note, foreman_person_id)
  values (v_org, r.project_id, r.work_order_id, r.work_date, r.version + 1, r.id, v_reason,
         auth.uid(), r.area_id, r.crew_id, r.person_id, r.variant_id, r.start_time, r.end_time, r.weather_id, r.weather_note, r.note, r.foreman_person_id)
  returning * into n;
  insert into public.dsr_progress_lines (org_id, report_id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id)   -- 1184: crew carried, 1171: section carried
    select org_id, n.id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id from public.dsr_progress_lines where report_id = r.id;
  insert into public.dsr_idle_periods (org_id, report_id, position, minutes, reason_id)
    select org_id, n.id, position, minutes, reason_id from public.dsr_idle_periods where report_id = r.id;
  insert into public.dsr_consumables (org_id, report_id, position, stock_item_id, quantity, unit, work_order_line_id)   -- 2676 carried
    select org_id, n.id, position, stock_item_id, quantity, unit, work_order_line_id from public.dsr_consumables where report_id = r.id;   -- 2676 carried
  insert into public.dsr_photos (org_id, report_id, kind, file_path, uploaded_by_id)
    select org_id, n.id, kind, file_path, uploaded_by_id from public.dsr_photos where report_id = r.id;
  perform public.dsr_log(n.id, v_org, 'corrected', v_reason);
  return n.id;
end $function$;

create or replace function public.get_work_order_effective_hours(p_work_order uuid, p_from date, p_to date)
returns table (work_date date, worked_minutes integer, stopped_minutes integer, effective_minutes integer, has_times boolean)
language plpgsql stable security invoker set search_path = public, pg_temp
as $$
begin
  if p_work_order is null or p_from is null or p_to is null or p_to < p_from then
    raise exception 'EFFH_RANGE: choose a work order and a valid date range' using errcode = '22023';
  end if;
  if p_to - p_from > 365 then
    raise exception 'EFFH_RANGE_TOO_LONG: choose a range of at most 366 days' using errcode = '22023';
  end if;
  -- 3182: one row per day. Each report adds its own worked and stopped minutes. A day is "with times" when any of its reports has them.
  return query
  select x.work_date,
         sum(x.total_minutes)::integer,
         sum(x.stopped)::integer,
         case when bool_or(x.total_minutes is not null)
              then sum(case when x.total_minutes is null then 0 else greatest(x.total_minutes - x.stopped, 0) end)::integer end,
         bool_or(x.total_minutes is not null)
    from (select d.work_date, d.total_minutes, coalesce(sum(ip.minutes), 0) as stopped
            from public.daily_site_reports d
            left join public.dsr_idle_periods ip on ip.report_id = d.id
           where d.work_order_id = p_work_order
             and d.work_date between p_from and p_to
             and d.status = 'validated' and d.superseded_at is null and d.archived_at is null
           group by d.id, d.work_date, d.total_minutes) x
   group by x.work_date
   order by x.work_date;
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
