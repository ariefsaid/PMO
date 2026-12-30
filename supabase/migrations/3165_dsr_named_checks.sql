-- 3165_dsr_named_checks.sql — #2744: dsr_replace_lines and dsr_correct call one named function for each rule instead of holding the rules
-- inline, so a later change restates one small check and not the whole function. No behaviour change: same refusals, codes, texts, order,
-- locks, results. The copies of the lines in dsr_correct are not checks and stay where they are.
-- The check functions run only inside their hub: no app user can call them.
-- Reverse: rollback/3165_dsr_named_checks_down.sql

-- A progress line names a contract item of the report's work order. Returns the item and its unit.
create function public.dsr_check_progress_item(p_report public.daily_site_reports, p_line jsonb, p_position integer, out o_line uuid, out o_unit text) returns record
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  begin o_line := (p_line->>'work_order_line_id')::uuid; exception when others then o_line := null; end;
  select bi.unit into o_unit from public.work_order_lines l join public.boq_items bi on bi.id = l.boq_item_id
   where l.id = o_line and l.work_order_id = p_report.work_order_id and l.org_id = p_report.org_id;
  if o_unit is null then
    raise exception 'progress line % is not a contract item of this work order', p_position using errcode = '23514';
  end if;
end $$;
revoke all on function public.dsr_check_progress_item(public.daily_site_reports, jsonb, integer) from public, anon, authenticated, service_role;

-- The quantity of a progress line or a consumable. p_label starts the refusal text: "progress line" or "consumable".
create function public.dsr_check_line_quantity(p_label text, p_line jsonb, p_position integer) returns numeric
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare v_qty numeric;
begin
  begin v_qty := (p_line->>'quantity')::numeric; exception when others then v_qty := null; end;
  if v_qty is null or v_qty <= 0 or v_qty >= 100000000000 or round(v_qty, 3) <> v_qty then
    raise exception '% % needs a positive quantity with at most 3 decimals', p_label, p_position using errcode = '22023';
  end if;
  return v_qty;
end $$;
revoke all on function public.dsr_check_line_quantity(text, jsonb, integer) from public, anon, authenticated, service_role;

-- 1171 (#2576): the optional section of the work order.
create function public.dsr_check_progress_section(p_report public.daily_site_reports, p_line jsonb, p_position integer) returns uuid
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare v_sec uuid;
begin
  if nullif(p_line->>'section_id', '') is not null then
    begin v_sec := (p_line->>'section_id')::uuid; exception when others then v_sec := null; end;
    if not exists (select 1 from public.work_order_sections s
                    where s.id = v_sec and s.work_order_id = p_report.work_order_id and s.org_id = p_report.org_id) then
      raise exception 'progress line % names a section that is not on this work order', p_position using errcode = '23514';
    end if;
  end if;
  return v_sec;
end $$;
revoke all on function public.dsr_check_progress_section(public.daily_site_reports, jsonb, integer) from public, anon, authenticated, service_role;

-- 1184 (OD-SPC-1): the optional performing crew. A crew of this organisation only; its kind decides later whether the
-- work is a subcontractor's (the certificate reads a vendor crew's vendor).
create function public.dsr_check_progress_crew(p_report public.daily_site_reports, p_line jsonb, p_position integer) returns uuid
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare v_crew uuid;
begin
  if nullif(btrim(coalesce(p_line->>'crew_id', '')), '') is not null then
    begin v_crew := (p_line->>'crew_id')::uuid; exception when others then v_crew := null; end;
    if v_crew is null or not exists (select 1 from public.crews c where c.id = v_crew and c.org_id = p_report.org_id) then
      raise exception 'progress line % names a crew that is not in this organisation', p_position using errcode = '23503';
    end if;
  end if;
  return v_crew;
end $$;
revoke all on function public.dsr_check_progress_crew(public.daily_site_reports, jsonb, integer) from public, anon, authenticated, service_role;

-- An idle period has 1 to 1440 minutes and a reason on the organisation's list.
create function public.dsr_check_idle_period(p_report public.daily_site_reports, p_line jsonb, p_position integer, out o_minutes integer, out o_reason uuid) returns record
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  begin o_minutes := (p_line->>'minutes')::integer; exception when others then o_minutes := null; end;
  if o_minutes is null or o_minutes not between 1 and 1440 then
    raise exception 'idle period % needs 1 to 1440 minutes', p_position using errcode = '22023';
  end if;
  begin o_reason := (p_line->>'reason_id')::uuid; exception when others then o_reason := null; end;
  if not exists (select 1 from public.dsr_idle_reasons r where r.id = o_reason and r.org_id = p_report.org_id and r.archived_at is null) then
    raise exception 'idle period % has an unknown reason', p_position using errcode = '23503';
  end if;
end $$;
revoke all on function public.dsr_check_idle_period(public.daily_site_reports, jsonb, integer) from public, anon, authenticated, service_role;

-- A consumable names a stock item of the organisation. Returns the item and its unit.
create function public.dsr_check_consumable_item(p_report public.daily_site_reports, p_line jsonb, p_position integer, out o_item uuid, out o_unit text) returns record
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  begin o_item := (p_line->>'stock_item_id')::uuid; exception when others then o_item := null; end;
  select u.code into o_unit from public.stock_items s join public.stock_units u on u.id = s.unit_id
   where s.id = o_item and s.org_id = p_report.org_id;
  if o_unit is null then raise exception 'consumable % is not a stock item of this organisation', p_position using errcode = '23503'; end if;
end $$;
revoke all on function public.dsr_check_consumable_item(public.daily_site_reports, jsonb, integer) from public, anon, authenticated, service_role;

-- 2676: the optional contract item that a consumable was used for.
create function public.dsr_check_consumable_work_item(p_report public.daily_site_reports, p_line jsonb, p_position integer) returns uuid
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare v_wol uuid;
begin
  begin v_wol := nullif(p_line->>'work_order_line_id', '')::uuid; exception when others then v_wol := null; end;
  if nullif(p_line->>'work_order_line_id', '') is not null and not exists (select 1 from public.work_order_lines l
      where l.id = v_wol and l.work_order_id = p_report.work_order_id and l.org_id = p_report.org_id) then
    raise exception 'consumable % is not a contract item of this work order', p_position using errcode = '23514';
  end if;
  return v_wol;
end $$;
revoke all on function public.dsr_check_consumable_work_item(public.daily_site_reports, jsonb, integer) from public, anon, authenticated, service_role;

-- Only the current validated report is corrected.
create function public.dsr_check_correction_state(p_status text, p_superseded_at timestamptz) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  if p_status <> 'validated' or p_superseded_at is not null then
    raise exception 'only the current validated report can be corrected' using errcode = '42501';
  end if;
end $$;
revoke all on function public.dsr_check_correction_state(text, timestamptz) from public, anon, authenticated, service_role;

-- The people who validate a report correct it: the project's validators and the work order's supervisor.
create function public.dsr_check_correction_right(p_org uuid, p_project uuid, p_work_order uuid) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  if not (public.dsr_may_validate(p_project) or public.dsr_supervisor_validates_wo(p_org, auth.uid(), p_work_order)) then   -- mut:ss_dsr_correct
    raise exception 'you cannot correct this report' using errcode = '42501'; end if;
end $$;
revoke all on function public.dsr_check_correction_right(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- A report has one correction.
create function public.dsr_check_correction_single(p_report uuid) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.daily_site_reports d where d.supersedes_id = p_report) then
    raise exception 'a correction of this report already exists' using errcode = '23505';
  end if;
end $$;
revoke all on function public.dsr_check_correction_single(uuid) from public, anon, authenticated, service_role;

-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_line := (e->>'work_order_line_id')::uuid; exception when others then v_line := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "select bi.unit into v_unit from public.work_order_lines l join public.boq_items bi on bi.id = l.boq_item_id" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "where l.id = v_line and l.work_order_id = p_report.work_order_id and l.org_id = p_report.org_id;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if v_unit is null then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "raise exception 'progress line % is not a contract item of this work order', v_pos using errcode = '23514';" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_qty := (e->>'quantity')::numeric; exception when others then v_qty := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if v_qty is null or v_qty <= 0 or v_qty >= 100000000000 or round(v_qty, 3) <> v_qty then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "raise exception 'progress line % needs a positive quantity with at most 3 decimals', v_pos using errcode = '22023';" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "v_sec := null;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if nullif(e->>'section_id', '') is not null then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_sec := (e->>'section_id')::uuid; exception when others then v_sec := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if not exists (select 1 from public.work_order_sections s" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "where s.id = v_sec and s.work_order_id = p_report.work_order_id and s.org_id = p_report.org_id) then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "raise exception 'progress line % names a section that is not on this work order', v_pos using errcode = '23514';" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "v_crew := null;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if nullif(btrim(coalesce(e->>'crew_id', '')), '') is not null then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_crew := (e->>'crew_id')::uuid; exception when others then v_crew := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if v_crew is null or not exists (select 1 from public.crews c where c.id = v_crew and c.org_id = p_report.org_id) then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "raise exception 'progress line % names a crew that is not in this organisation', v_pos using errcode = '23503';" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_min := (e->>'minutes')::integer; exception when others then v_min := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if v_min is null or v_min not between 1 and 1440 then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "raise exception 'idle period % needs 1 to 1440 minutes', v_pos using errcode = '22023';" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_reason := (e->>'reason_id')::uuid; exception when others then v_reason := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if not exists (select 1 from public.dsr_idle_reasons r where r.id = v_reason and r.org_id = p_report.org_id and r.archived_at is null) then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "raise exception 'idle period % has an unknown reason', v_pos using errcode = '23503';" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_item := (e->>'stock_item_id')::uuid; exception when others then v_item := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "select u.code into v_unit from public.stock_items s join public.stock_units u on u.id = s.unit_id" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "where s.id = v_item and s.org_id = p_report.org_id;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if v_unit is null then raise exception 'consumable % is not a stock item of this organisation', v_pos using errcode = '23503'; end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_qty := (e->>'quantity')::numeric; exception when others then v_qty := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if v_qty is null or v_qty <= 0 or v_qty >= 100000000000 or round(v_qty, 3) <> v_qty then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "raise exception 'consumable % needs a positive quantity with at most 3 decimals', v_pos using errcode = '22023';" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "begin v_wol := nullif(e->>'work_order_line_id', '')::uuid; exception when others then v_wol := null; end;" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "if nullif(e->>'work_order_line_id', '') is not null and not exists (select 1 from public.work_order_lines l" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "where l.id = v_wol and l.work_order_id = p_report.work_order_id and l.org_id = p_report.org_id) then" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "raise exception 'consumable % is not a contract item of this work order', v_pos using errcode = '23514';" | moved into the named check functions above
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "end if;" | moved into the named check functions above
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

-- drops: dsr_correct(uuid,text) | "if r.status <> 'validated' or r.superseded_at is not null then" | moved into the named check functions above
-- drops: dsr_correct(uuid,text) | "raise exception 'only the current validated report can be corrected' using errcode = '42501';" | moved into the named check functions above
-- drops: dsr_correct(uuid,text) | "end if;" | moved into the named check functions above
-- drops: dsr_correct(uuid,text) | "if not (public.dsr_may_validate(r.project_id) or public.dsr_supervisor_validates_wo(v_org, auth.uid(), r.work_order_id)) then" | moved into the named check functions above
-- drops: dsr_correct(uuid,text) | "raise exception 'you cannot correct this report' using errcode = '42501'; end if;" | moved into the named check functions above
-- drops: dsr_correct(uuid,text) | "if exists (select 1 from public.daily_site_reports d where d.supersedes_id = r.id) then" | moved into the named check functions above
-- drops: dsr_correct(uuid,text) | "raise exception 'a correction of this report already exists' using errcode = '23505';" | moved into the named check functions above
-- drops: dsr_correct(uuid,text) | "end if;" | moved into the named check functions above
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
         author_id, area_id, crew_id, person_id, variant_id, start_time, end_time, weather_id, weather_note, note)
  values (v_org, r.project_id, r.work_order_id, r.work_date, r.version + 1, r.id, v_reason,
         auth.uid(), r.area_id, r.crew_id, r.person_id, r.variant_id, r.start_time, r.end_time, r.weather_id, r.weather_note, r.note)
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
