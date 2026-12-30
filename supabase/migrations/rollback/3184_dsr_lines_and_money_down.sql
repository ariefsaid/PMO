-- Rollback of 3184: the earlier function bodies, then the line columns and the change table.
-- The old table checks need an item, a unit and a quantity above 0 on every line. The rollback stops before any change while a line has no item, no
-- quantity or a removed mark, or was added by a checker. Remove or complete those lines first, then run the rollback again.
do $guard$
begin
  if exists (select 1 from public.dsr_progress_lines
              where work_order_line_id is null or quantity is null or unit is null or quantity <= 0 or removed or origin <> 'author') then
    raise exception 'Rollback of 3184 stopped before any change: a progress line has no contract item or no quantity, is removed, or was added by a checker. Complete or remove it, then run the rollback again.';
  end if;
end
$guard$;

create or replace function public.dsr_check_progress_item(p_report public.daily_site_reports, p_line jsonb, p_position integer, out o_line uuid, out o_unit text) returns record
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  begin o_line := (p_line->>'work_order_line_id')::uuid; exception when others then o_line := null; end;
  select bi.unit into o_unit from public.work_order_lines l join public.boq_items bi on bi.id = l.boq_item_id
   where l.id = o_line and l.work_order_id = p_report.work_order_id and l.org_id = p_report.org_id;
  if o_unit is null then
    raise exception 'progress line % is not a contract item of this work order', p_position using errcode = '23514';
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.dsr_replace_lines(p_report public.daily_site_reports, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare e jsonb; v_pos integer; v_qty numeric; v_unit text; v_min integer; v_line uuid; v_item uuid; v_reason uuid; v_crew uuid; v_sec uuid; v_wol uuid;   -- 1184 crew, 1171 section, 2676 carried
begin
  delete from public.dsr_progress_lines where report_id = p_report.id;
  delete from public.dsr_idle_periods where report_id = p_report.id;
  delete from public.dsr_consumables where report_id = p_report.id;

  v_pos := 0;
  for e in select * from jsonb_array_elements(coalesce(p->'progress', '[]'::jsonb)) loop
    v_pos := v_pos + 1;
    select c.o_line, c.o_unit into v_line, v_unit from public.dsr_check_progress_item(p_report, e, v_pos) c;
    v_qty := public.dsr_check_line_quantity('progress line', e, v_pos);
    v_sec := public.dsr_check_progress_section(p_report, e, v_pos);
    v_crew := public.dsr_check_progress_crew(p_report, e, v_pos);
    insert into public.dsr_progress_lines (org_id, report_id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id)
    values (p_report.org_id, p_report.id, v_pos, v_line, v_sec, nullif(btrim(coalesce(e->>'sub_stage', '')), ''), v_qty, v_unit, v_crew);
  end loop;

  v_pos := 0;
  for e in select * from jsonb_array_elements(coalesce(p->'idle', '[]'::jsonb)) loop
    v_pos := v_pos + 1;
    select c.o_minutes, c.o_reason into v_min, v_reason from public.dsr_check_idle_period(p_report, e, v_pos) c;
    insert into public.dsr_idle_periods (org_id, report_id, position, minutes, reason_id) values (p_report.org_id, p_report.id, v_pos, v_min, v_reason);
  end loop;

  v_pos := 0;
  for e in select * from jsonb_array_elements(coalesce(p->'consumables', '[]'::jsonb)) loop
    v_pos := v_pos + 1;
    select c.o_item, c.o_unit into v_item, v_unit from public.dsr_check_consumable_item(p_report, e, v_pos) c;
    v_qty := public.dsr_check_line_quantity('consumable', e, v_pos);
    v_wol := public.dsr_check_consumable_work_item(p_report, e, v_pos);
    insert into public.dsr_consumables (org_id, report_id, position, stock_item_id, quantity, unit, work_order_line_id)   -- 2676 carried
    values (p_report.org_id, p_report.id, v_pos, v_item, v_qty, v_unit, v_wol);   -- 2676 carried
  end loop;
end $function$;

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
  if r.author_id <> auth.uid() and not public.dsr_may_enter(r.project_id) then
    raise exception 'you cannot submit this report' using errcode = '42501';
  end if;
  -- An empty report is refused, and the answer names what a report can carry. The screen words it in the reader's language
  -- from the missing-part tokens after the colon; the message itself is never shown.
  if not exists (select 1 from public.dsr_progress_lines where report_id = r.id)
     and (r.start_time is null or r.end_time is null)
     and not exists (select 1 from public.dsr_photos where report_id = r.id)
     and not exists (select 1 from public.dsr_consumables where report_id = r.id)
     and not exists (select 1 from public.dsr_idle_periods where report_id = r.id) then
    v_missing := array['progress', 'hours', 'photo'];
    raise exception 'dsr_empty: %', array_to_string(v_missing, ',') using errcode = 'DS001';
  end if;
  update public.daily_site_reports set status = 'submitted', submitted_at = now(), updated_at = now() where id = r.id;
  perform public.dsr_log(r.id, v_org, 'submitted', null);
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

create or replace function public.spc_derive(p_cert uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c public.subcontract_certificates; v_rev integer; v_out jsonb;
begin
  select * into c from public.subcontract_certificates where id = p_cert;
  if c.id is null then return null; end if;
  v_rev := public.po_effective_revision(c.po_id);
  with po as (
    select pl.boq_item_id, pl.quantity as po_qty, pl.rate as po_rate, pl.unit
      from public.purchase_order_lines pl where pl.po_id = c.po_id and pl.revision = v_rev
  ), cand as (
    select r.id as report_id, r.work_date, l.work_order_line_id, l.crew_id, wl.boq_item_id, b.item_code, l.quantity,
           case when r.superseded_at is not null then 'report_superseded'
                when r.status <> 'validated' then 'report_not_validated'
                when l.crew_id is null or cr.kind is distinct from 'vendor' or cr.vendor_company_id is distinct from c.vendor_company_id then 'not_vendor_crew'
                when po.boq_item_id is null then 'item_not_on_po'
                when exists (select 1 from public.subcontract_certificate_claims k
                              where k.certificate_id <> c.id and k.work_order_id = r.work_order_id and k.work_date = r.work_date
                                and k.work_order_line_id = l.work_order_line_id and k.crew_id = l.crew_id) then 'already_certified'
                when exists (select 1 from public.subcontract_certificate_deselections d
                              where d.certificate_id = c.id and d.work_date = r.work_date
                                and d.work_order_line_id = l.work_order_line_id and d.crew_id = l.crew_id) then 'deselected'
                else 'eligible' end as state
      from public.daily_site_reports r
      join public.dsr_progress_lines l on l.report_id = r.id
      join public.work_order_lines wl on wl.id = l.work_order_line_id
      join public.boq_items b on b.id = wl.boq_item_id
      left join public.crews cr on cr.id = l.crew_id
      left join po on po.boq_item_id = wl.boq_item_id
     where r.org_id = c.org_id and r.work_order_id = c.work_order_id and r.archived_at is null
       and r.work_date between c.period_start and c.period_end
  ), tup as (   -- eligible work grouped to the claim key
    select work_date, work_order_line_id, crew_id, boq_item_id, item_code, sum(quantity) as quantity
      from cand where state = 'eligible' group by work_date, work_order_line_id, crew_id, boq_item_id, item_code
  ), item as (
    select t.boq_item_id, t.item_code, sum(t.quantity) as mq from tup t group by t.boq_item_id, t.item_code
  ), rated as (
    select i.boq_item_id, i.item_code, i.mq, po.unit, po.po_qty, po.po_rate, rc.rate as card_rate,
           case when rc.id is null then 'unrated_no_rate'
                when rc.currency <> (select o.currency from public.purchase_orders o where o.id = c.po_id) then 'unrated_currency'
                when rc.unit <> po.unit then 'unrated_unit'
                when rc.rate > po.po_rate then 'unrated_above_po_rate'
                end as unrated_reason
      from item i join po on po.boq_item_id = i.boq_item_id
      left join lateral (
        select r.* from public.subcontractor_rate_lines r
         where r.org_id = c.org_id and r.vendor_company_id = c.vendor_company_id and r.boq_item_id = i.boq_item_id
           and r.effective_from <= c.period_start and coalesce(r.effective_to, 'infinity'::date) >= c.period_start
         order by r.version desc limit 1) rc on true
  ), lines as (
    select r.boq_item_id, r.item_code, r.unit, r.mq as measured_quantity, r.card_rate as rate, r.po_rate, r.po_qty,
           round(r.mq * r.card_rate, 2) as amount,
           coalesce(v.quantity, 0) as verified, coalesce(bl.quantity, 0) as billed
      from rated r
      left join public.subcontract_verified(c.po_id) v on v.boq_item_id = r.boq_item_id
      left join public.subcontract_billed(c.po_id, null) bl on bl.boq_item_id = r.boq_item_id
     where r.unrated_reason is null
  ), bc as (
    select b.id, b.amount, b.reason_code, b.reason_text, b.claimed_by_certificate_id,
           (b.claimed_by_certificate_id is not null and b.claimed_by_certificate_id <> c.id) as held
      from public.subcontract_certificate_backcharges s join public.subcontract_backcharges b on b.id = s.backcharge_id
     where s.certificate_id = c.id
  )
  select jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'boq_item_id', l.boq_item_id, 'item_code', l.item_code, 'unit', l.unit, 'measured_quantity', l.measured_quantity,
        'rate', l.rate, 'po_rate', l.po_rate, 'amount', l.amount, 'po_qty', l.po_qty, 'verified', l.verified, 'billed', l.billed,
        'certified_to_date', l.billed + l.measured_quantity,
        'cap_ok', l.billed + l.measured_quantity <= least(l.verified, l.po_qty),
        'verified_short', l.verified < l.billed + l.measured_quantity) order by l.item_code) from lines l), '[]'::jsonb),
    'tuples', coalesce((select jsonb_agg(jsonb_build_object(
        'work_date', t.work_date, 'work_order_line_id', t.work_order_line_id, 'crew_id', t.crew_id,
        'boq_item_id', t.boq_item_id, 'quantity', t.quantity) order by t.work_date, t.item_code)
        from tup t join lines l on l.boq_item_id = t.boq_item_id), '[]'::jsonb),
    'excluded', coalesce((
        select jsonb_agg(x order by x->>'item_code', x->>'work_date') from (
          select jsonb_build_object('work_date', k.work_date, 'work_order_line_id', k.work_order_line_id, 'crew_id', k.crew_id,
                   'boq_item_id', k.boq_item_id, 'item_code', k.item_code, 'quantity', k.quantity, 'reason', k.state,
                   'certificate_id', (select cc.id from public.subcontract_certificate_claims kk join public.subcontract_certificates cc on cc.id = kk.certificate_id
                                       where k.state = 'already_certified' and kk.certificate_id <> c.id and kk.work_order_id = c.work_order_id
                                         and kk.work_date = k.work_date and kk.work_order_line_id = k.work_order_line_id and kk.crew_id = k.crew_id),
                   'period_start', (select cc.period_start from public.subcontract_certificate_claims kk join public.subcontract_certificates cc on cc.id = kk.certificate_id
                                     where k.state = 'already_certified' and kk.certificate_id <> c.id and kk.work_order_id = c.work_order_id
                                       and kk.work_date = k.work_date and kk.work_order_line_id = k.work_order_line_id and kk.crew_id = k.crew_id)) as x
            from cand k where k.state <> 'eligible'
          union all
          select jsonb_build_object('work_date', t.work_date, 'work_order_line_id', t.work_order_line_id, 'crew_id', t.crew_id,
                   'boq_item_id', t.boq_item_id, 'item_code', t.item_code, 'quantity', t.quantity, 'reason', r.unrated_reason)
            from tup t join rated r on r.boq_item_id = t.boq_item_id where r.unrated_reason is not null
        ) e), '[]'::jsonb),
    'unrated', coalesce((select jsonb_agg(jsonb_build_object('boq_item_id', r.boq_item_id, 'item_code', r.item_code,
                  'measured_quantity', r.mq, 'reason', r.unrated_reason) order by r.item_code) from rated r where r.unrated_reason is not null), '[]'::jsonb),
    'backcharges', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'amount', b.amount, 'reason_code', b.reason_code,
                  'reason_text', b.reason_text, 'held', b.held) order by b.id) from bc b), '[]'::jsonb),
    'gross', coalesce((select sum(l.amount) from lines l), 0),
    'backcharge_total', coalesce((select sum(b.amount) from bc b), 0),
    'net', coalesce((select sum(l.amount) from lines l), 0) - coalesce((select sum(b.amount) from bc b), 0))
  into v_out;
  return v_out;
end $$;
revoke all on function public.spc_derive(uuid) from public, anon, authenticated;
grant execute on function public.spc_derive(uuid) to service_role;

create or replace function public.dsr_post_stock(p_report uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.daily_site_reports; v_org uuid; v_uid uuid := auth.uid(); v_scope text; v_on boolean; wo public.work_orders;
  v_posting public.dsr_stock_postings; v_wh uuid; v_wh_ok boolean; c record; v_boq uuid; v_boqs uuid[]; v_avail numeric; v_taken numeric;
  v_state text; v_short numeric; v_reason text; v_today date; v_occ date; v_lines jsonb := '[]'::jsonb; v_ids uuid[] := '{}'; v_n int;
  v_doc public.stock_documents; v_rev text; v_msg text; v_posted int; v_flag int; v_oos int; v_total int; v_note text; i int;
begin
  select * into r from public.daily_site_reports where id = p_report for update;
  if r.id is null then return; end if;
  v_org := r.org_id;
  if r.supersedes_id is not null then                                                                  -- the older version's issue goes back first, even if the setting is off now
    v_rev := public.dsr_reverse_stock(r.supersedes_id);                                                -- mut:drs_reverse_before_post
  end if;
  v_on := public.dsr_stock_issue_on(v_org);                                                            -- mut:drs_on
  if not v_on then return; end if;
  if not exists (select 1 from public.dsr_consumables where report_id = r.id) then return; end if;
  if exists (select 1 from public.dsr_stock_postings where report_id = r.id) then return; end if;     -- replay-safe (mut:drs_idem_posting)
  select o.dsr_stock_issue_items into v_scope from public.organizations o where o.id = v_org;
  select * into wo from public.work_orders where id = r.work_order_id;
  v_wh := wo.site_warehouse_id;
  v_wh_ok := v_wh is not null and exists (select 1 from public.stock_warehouses w where w.id = v_wh and w.org_id = v_org and w.archived_at is null);

  insert into public.dsr_stock_postings (org_id, report_id, state, warehouse_id) values (v_org, r.id, 'flagged', v_wh) returning * into v_posting;

  select array_agg(distinct l.boq_item_id) into v_boqs
    from public.dsr_progress_lines pl join public.work_order_lines l on l.id = pl.work_order_line_id where pl.report_id = r.id;
  for c in select cn.*, si.consumable from public.dsr_consumables cn join public.stock_items si on si.id = cn.stock_item_id
            where cn.report_id = r.id order by cn.position loop
    v_state := 'pending'; v_short := null; v_reason := null;
    if v_rev is not null then
      v_state := 'failed'; v_reason := 'DRS_REVERSAL_FAILED: the earlier issue could not be returned: ' || v_rev;
    elsif v_scope = 'consumables' and not c.consumable then                                            -- mut:drs_scope
      v_state := 'not_stocked';
    elsif not v_wh_ok then
      v_state := 'no_location';
    else
      v_boq := null;
      if c.work_order_line_id is not null then
        select l.boq_item_id into v_boq from public.work_order_lines l where l.id = c.work_order_line_id and l.work_order_id = r.work_order_id;
      elsif coalesce(array_length(v_boqs, 1), 0) = 1 then
        v_boq := v_boqs[1];
      elsif (select count(*) from public.work_order_lines l where l.work_order_id = r.work_order_id) = 1 then
        select l.boq_item_id into v_boq from public.work_order_lines l where l.work_order_id = r.work_order_id;
      end if;
      if v_boq is null then
        v_state := 'no_work_item';
      else
        select coalesce(b.qty_on_hand, 0) into v_avail from (select 1) z
          left join public.stock_balances b on b.item_id = c.stock_item_id and b.warehouse_id = v_wh;
        select coalesce(sum(x.quantity), 0) into v_taken from public.dsr_stock_posting_lines x where x.posting_id = v_posting.id and x.item_id = c.stock_item_id and x.state = 'pending';
        if c.quantity > coalesce(v_avail, 0) - v_taken then                                            -- mut:drs_short (whole line or nothing)
          v_state := 'short'; v_short := c.quantity - greatest(coalesce(v_avail, 0) - v_taken, 0);
        end if;
      end if;
    end if;
    insert into public.dsr_stock_posting_lines (org_id, posting_id, consumable_id, item_id, quantity, state, short_by, reason)
    values (v_org, v_posting.id, c.id, c.stock_item_id, c.quantity, v_state, v_short, v_reason);
    if v_state = 'pending' then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('item_id', c.stock_item_id, 'quantity', c.quantity, 'boq_item_id', v_boq));
      v_ids := v_ids || c.id;
    end if;
  end loop;

  if jsonb_array_length(v_lines) > 0 then
    v_today := public.stock_org_today(v_org);
    v_occ := case when r.work_date > v_today or r.work_date < v_today - 31 then v_today else r.work_date end;
    v_note := 'Daily report ' || r.work_date::text || ' v' || r.version::text
              || case when v_occ <> r.work_date then ' (work date out of range: posted on the validation day)' else '' end;
    begin
      insert into public.stock_documents (org_id, number, kind, warehouse_id, project_id, work_order_id, note, occurred_on, created_by)
      values (v_org, public.next_procurement_doc_number(v_org, public.stock_doc_prefix('issue')), 'issue', v_wh, r.project_id, r.work_order_id, v_note, v_occ, v_uid)
      returning * into v_doc;
      perform public.stock_insert_lines(v_doc, v_lines);
      perform public.stock_apply(v_doc, false);                                                        -- static validation, as create_stock_document does
      perform set_config('pmo.dsr_stock_post', 'on', true);                                            -- mut:drs_keeper_marker
      perform public.stock_post_core(v_doc.id);
      perform set_config('pmo.dsr_stock_post', 'off', true);
      for i in 1 .. array_length(v_ids, 1) loop
        update public.dsr_stock_posting_lines pl set state = 'posted',
               issue_line_id = (select sl.id from public.stock_document_lines sl where sl.document_id = v_doc.id and sl.line_no = i)
         where pl.posting_id = v_posting.id and pl.consumable_id = v_ids[i];
      end loop;
      update public.dsr_stock_postings set issue_document_id = v_doc.id, occurred_on = v_occ where id = v_posting.id;
    exception when others then                                                                         -- the sub-transaction rolled the document back
      perform set_config('pmo.dsr_stock_post', 'off', true);
      get stacked diagnostics v_msg = message_text;
      update public.dsr_stock_posting_lines set state = 'failed', reason = left(v_msg, 300)
       where posting_id = v_posting.id and state = 'pending';
    end;
  end if;

  select count(*) filter (where state = 'posted'), count(*) filter (where state in ('short', 'no_location', 'no_work_item', 'failed')),
         count(*) filter (where state = 'not_stocked'), count(*)
    into v_posted, v_flag, v_oos, v_total from public.dsr_stock_posting_lines where posting_id = v_posting.id;
  update public.dsr_stock_postings set state = case when v_flag = 0 and v_posted > 0 then 'posted'
                                                    when v_flag = 0 then 'out_of_scope'
                                                    when v_posted > 0 then 'partial' else 'flagged' end,
         reason = case when v_rev is not null then left('DRS_REVERSAL_FAILED: ' || v_rev, 300) end
   where id = v_posting.id;
end $$;

create or replace function public.scheduled_report_content(
  p_kind text, p_org uuid, p_recipient uuid, p_from date, p_to date, p_locale text, p_name text
) returns table (subject text, body text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_role          text;
  v_built_in_role text;
  v_cur           text;
  v_lines         text[] := '{}';
  v_head          text;
  r               record;
begin
  select pr.role::text, pr.built_in_role into v_role, v_built_in_role
    from public.profiles pr where pr.id = p_recipient and pr.org_id = p_org;
  if v_role is null then return; end if;   -- not a member of this organisation: no figures at all
  select o.default_currency into v_cur from public.organizations o where o.id = p_org;
  v_head := p_name || E'\n' || public.scheduled_report_text(p_locale, p_kind) || E'\n' || public.scheduled_report_text(p_locale, 'period') || ': '
            || case when p_from = p_to then p_to::text else p_from::text || ' - ' || p_to::text end;

  if p_kind = 'daily_progress' then
    for r in
      select p.name as project, count(distinct d.id) as reports,
             count(distinct d.id) filter (where d.status = 'validated') as validated,
             count(distinct l2.id) as lines,
             sum(l2.frozen_amount) filter (where d.status = 'validated') as revenue,
             (v_role in ('Admin','Finance','Executive')
              or (v_role = 'Project Manager' and p.project_manager_id = p_recipient)
              or (v_built_in_role = 'project_control_manager' and public.is_active_member(p_recipient))) as may_see_revenue
        from public.daily_site_reports d
        join public.projects p on p.id = d.project_id and p.org_id = p_org
        left join public.dsr_progress_lines l2 on l2.report_id = d.id and l2.org_id = p_org
       where d.org_id = p_org and d.work_date between p_from and p_to
         and d.archived_at is null and d.superseded_at is null and d.status <> 'draft'
       group by p.id, p.name, p.project_manager_id
       order by p.name
    loop
      v_lines := v_lines || (r.project || ': ' || r.reports || ' ' || public.scheduled_report_text(p_locale, 'reports')
        || ' (' || r.validated || ' ' || public.scheduled_report_text(p_locale, 'validated') || '), '
        || r.lines || ' ' || public.scheduled_report_text(p_locale, 'lines')
        || case when r.may_see_revenue and r.revenue is not null
                then ', ' || public.scheduled_report_text(p_locale, 'revenue') || ' ' || to_char(r.revenue, 'FM999999999990.00') || ' ' || v_cur
                else '' end);
    end loop;
    if cardinality(v_lines) = 0 then v_lines := array[public.scheduled_report_text(p_locale, 'nothing_progress')]; end if;
    return query select p_name, v_head || E'\n\n' || array_to_string(v_lines, E'\n');

  elsif p_kind = 'overdue_tasks' then
    for r in
      select p.name as project, count(*) as n
        from public.tasks t
        join public.projects p on p.id = t.project_id and p.org_id = p_org
       where t.org_id = p_org and t.status <> 'Done' and t.tombstoned_at is null and t.archived_at is null and t.end_date < p_to
         and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)   -- #2807: leaves only
       group by p.id, p.name order by p.name
    loop
      v_lines := v_lines || (r.project || ': ' || r.n || ' ' || public.scheduled_report_text(p_locale, 'overdue'));
    end loop;
    if cardinality(v_lines) = 0 then v_lines := array[public.scheduled_report_text(p_locale, 'nothing_overdue')]; end if;
    return query select p_name, v_head || E'\n\n' || array_to_string(v_lines, E'\n');
  end if;
end $$;

drop function public.dsr_check_progress_description(jsonb, integer, boolean);
drop function public.dsr_check_step_on(uuid);
drop function public.dsr_record_line_change(uuid, text, text, jsonb, jsonb);
drop table public.dsr_line_changes;
drop trigger dsr_progress_lines_zz_reported_kept on public.dsr_progress_lines;
drop function public.check_dsr_line_reported_kept();
alter table public.dsr_progress_lines drop constraint dsr_progress_lines_quantity_check;
alter table public.dsr_progress_lines
  drop constraint dsr_progress_lines_reported_quantity_check,
  drop constraint dsr_progress_lines_description_check,
  drop constraint dsr_progress_lines_origin_check,
  drop constraint dsr_progress_lines_item_or_description,
  drop constraint dsr_progress_lines_quantity_unit,
  drop constraint dsr_progress_lines_no_money_without_item,
  drop constraint dsr_progress_lines_checker_never_reported,
  drop constraint dsr_progress_lines_removed_no_quantity;
alter table public.dsr_progress_lines
  drop column description, drop column reported_quantity, drop column reported_unit,
  drop column reported_at, drop column origin, drop column removed;
alter table public.dsr_progress_lines drop constraint dsr_progress_lines_report_id_position_key;
alter table public.dsr_progress_lines add constraint dsr_progress_lines_report_id_position_key unique (report_id, position);
alter table public.dsr_progress_lines alter column work_order_line_id set not null;
alter table public.dsr_progress_lines alter column unit set not null;
alter table public.dsr_progress_lines alter column quantity set not null;
alter table public.dsr_progress_lines add constraint dsr_progress_lines_quantity_check check (quantity > 0 and quantity < 'Infinity'::numeric);
