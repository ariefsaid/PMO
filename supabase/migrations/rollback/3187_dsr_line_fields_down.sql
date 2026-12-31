-- Rollback of 3187: the earlier function bodies (3184), then the new check functions, the history rows of the new fields and the four columns.
-- The values of the standard fields and of the organisation columns are lost: the columns are dropped.
drop function if exists public.dsr_check_line_extra(jsonb, jsonb, jsonb, integer);
drop function if exists public.dsr_check_line_text(jsonb, text, integer, integer);

CREATE OR REPLACE FUNCTION public.dsr_replace_lines(p_report public.daily_site_reports, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare e jsonb; v_pos integer; v_qty numeric; v_unit text; v_min integer; v_line uuid; v_item uuid; v_reason uuid; v_crew uuid; v_sec uuid; v_wol uuid;   -- 1184 crew, 1171 section, 2676 carried
  v_id uuid; v_desc text; v_stage text; o public.dsr_progress_lines; v_ids uuid[] := '{}'::uuid[]; v_new uuid; v_kept boolean;
  v_pq numeric; v_uid uuid := auth.uid();
begin
  -- A report whose lines were submitted before keeps them: a save without line ids would drop their reported quantity, so it is refused.
  select exists (select 1 from public.dsr_progress_lines x where x.report_id = p_report.id and (x.reported_at is not null or x.origin = 'checker')) into v_kept;
  if v_kept and jsonb_array_length(coalesce(p->'progress', '[]'::jsonb)) > 0
     and not exists (select 1 from jsonb_array_elements(p->'progress') x where nullif(x->>'id', '') is not null) then
    raise exception 'DSR_LINE_IDS: send the line ids of the lines already submitted' using errcode = '22023';   -- mut:dsr_line_ids
  end if;

  delete from public.dsr_idle_periods where report_id = p_report.id;
  delete from public.dsr_consumables where report_id = p_report.id;

  v_pos := 0;
  for e in select * from jsonb_array_elements(coalesce(p->'progress', '[]'::jsonb)) loop
    v_pos := v_pos + 1;
    v_id := null; o := null;
    begin v_id := nullif(e->>'id', '')::uuid; exception when others then
      raise exception 'progress line % has a malformed id', v_pos using errcode = '22023'; end;
    if v_id is not null then
      select * into o from public.dsr_progress_lines x where x.id = v_id and x.report_id = p_report.id for update;   -- mut:dsr_line_report_match
      if o.id is null then raise exception 'DSR_LINE_UNKNOWN: progress line % is not a line of this report', v_pos using errcode = '23503'; end if;
      if v_id = any(v_ids) then raise exception 'progress line % repeats a line id', v_pos using errcode = '22023'; end if;
      v_ids := v_ids || v_id;
      -- A key the payload does not carry keeps the stored value (the web form never sends the crew). A key sent as null clears it.
      e := jsonb_build_object('work_order_line_id', o.work_order_line_id, 'section_id', o.section_id, 'sub_stage', o.sub_stage,
                              'crew_id', o.crew_id, 'description', o.description) || e;   -- mut:dsr_line_missing_keys
      begin v_pq := (e->>'quantity')::numeric; exception when others then v_pq := null; end;
      -- A line that a checker removed is locked for the author. Sent back with its stored values it stays as it is, and with any other value
      -- the whole save is refused. The author removes a line by leaving it out and restores it by sending it with a quantity (an activity line: its description).
      if o.removed and (select c.party from public.dsr_line_changes c where c.line_id = o.id and c.field = 'removed'
                         order by c.changed_at desc, c.id desc limit 1) = 'checker' then   -- mut:dsr_line_locked
        if coalesce(v_pq, 0) > 0
           or nullif(e->>'work_order_line_id', '') is distinct from o.work_order_line_id::text
           or nullif(btrim(coalesce(e->>'sub_stage', '')), '') is distinct from o.sub_stage
           or nullif(e->>'section_id', '') is distinct from o.section_id::text
           or nullif(btrim(coalesce(e->>'crew_id', '')), '') is distinct from o.crew_id::text
           or nullif(btrim(coalesce(e->>'description', '')), '') is distinct from o.description then
          raise exception 'DSR_LINE_LOCKED: progress line % was removed by the checker and cannot change', v_pos using errcode = '42501',
            detail = jsonb_build_object('line', v_pos::text, 'name', coalesce(o.description, ''))::text;
        end if;
        continue;
      end if;
    end if;
    select c.o_line, c.o_unit into v_line, v_unit from public.dsr_check_progress_item(p_report, e, v_pos) c;
    v_desc := public.dsr_check_progress_description(e, v_pos, v_line is not null);
    if v_line is null and nullif(btrim(coalesce(e->>'quantity', '')), '') is null then
      v_qty := null;                                                                  -- an activity line: no item, no quantity
    else
      v_qty := public.dsr_check_line_quantity('progress line', e, v_pos);
    end if;
    v_sec := public.dsr_check_progress_section(p_report, e, v_pos);
    v_crew := public.dsr_check_progress_crew(p_report, e, v_pos);
    v_stage := nullif(btrim(coalesce(e->>'sub_stage', '')), '');
    if o.id is null then
      insert into public.dsr_progress_lines (org_id, report_id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id, description)
      values (p_report.org_id, p_report.id, 1000000 + v_pos, v_line, v_sec, v_stage, v_qty, v_unit, v_crew, v_desc) returning id into v_new;
      v_ids := v_ids || v_new;
    else
      if o.reported_at is not null then
        if o.removed then
          perform public.dsr_record_line_change(o.id, 'restored', 'author', jsonb_build_object('removed', true, 'quantity', o.quantity), jsonb_build_object('removed', false, 'quantity', v_qty));
        elsif o.quantity is distinct from v_qty then
          perform public.dsr_record_line_change(o.id, 'quantity', 'author', to_jsonb(o.quantity), to_jsonb(v_qty));
        end if;
        if o.work_order_line_id is distinct from v_line then
          perform public.dsr_record_line_change(o.id, 'item', 'author',
            (select jsonb_build_object('id', w.id, 'label', b.item_code || ' · ' || b.description) from public.work_order_lines w join public.boq_items b on b.id = w.boq_item_id where w.id = o.work_order_line_id),
            (select jsonb_build_object('id', w.id, 'label', b.item_code || ' · ' || b.description) from public.work_order_lines w join public.boq_items b on b.id = w.boq_item_id where w.id = v_line));
        end if;
        if o.sub_stage is distinct from v_stage then perform public.dsr_record_line_change(o.id, 'stage', 'author', to_jsonb(o.sub_stage), to_jsonb(v_stage)); end if;
        if o.unit is distinct from v_unit then perform public.dsr_record_line_change(o.id, 'unit', 'author', to_jsonb(o.unit), to_jsonb(v_unit)); end if;
        if o.description is distinct from v_desc then perform public.dsr_record_line_change(o.id, 'description', 'author', to_jsonb(o.description), to_jsonb(v_desc)); end if;
        if o.crew_id is distinct from v_crew then
          perform public.dsr_record_line_change(o.id, 'crew', 'author',
            (select jsonb_build_object('id', c.id, 'label', c.name) from public.crews c where c.id = o.crew_id),
            (select jsonb_build_object('id', c.id, 'label', c.name) from public.crews c where c.id = v_crew));
        end if;
        if o.section_id is distinct from v_sec then
          perform public.dsr_record_line_change(o.id, 'section', 'author',
            (select jsonb_build_object('id', s.id, 'label', s.code || ' · ' || s.name) from public.work_order_sections s where s.id = o.section_id),
            (select jsonb_build_object('id', s.id, 'label', s.code || ' · ' || s.name) from public.work_order_sections s where s.id = v_sec));
        end if;
      end if;
      update public.dsr_progress_lines set work_order_line_id = v_line, section_id = v_sec, sub_stage = v_stage, quantity = v_qty, unit = v_unit,
             crew_id = v_crew, description = v_desc, removed = false
       where id = o.id;
    end if;
  end loop;

  -- Lines the payload does not carry: a line never submitted goes. A submitted line, or one added by a checker, stays removed with its reported quantity.
  for o in select * from public.dsr_progress_lines x where x.report_id = p_report.id and x.id <> all(v_ids) order by x.position for update loop
    if o.reported_at is null and o.origin = 'author' then
      delete from public.dsr_progress_lines where id = o.id;
    elsif not o.removed then
      update public.dsr_progress_lines set removed = true, quantity = case when quantity is null then null else 0 end where id = o.id;
      perform public.dsr_record_line_change(o.id, 'removed', 'author', jsonb_build_object('removed', false, 'quantity', o.quantity),
        jsonb_build_object('removed', true, 'quantity', case when o.quantity is null then null else 0 end));
    end if;
  end loop;

  -- Positions follow the payload. A kept line stays after the payload line that came before it.
  update public.dsr_progress_lines l set position = n.rn
    from (select x.id, row_number() over (order by
                   case when x.id = any(v_ids) then array_position(v_ids, x.id) * 2
                        else coalesce((select max(array_position(v_ids, y.id)) from public.dsr_progress_lines y
                                        where y.report_id = x.report_id and y.id = any(v_ids) and y.position < x.position and y.position < 1000000), 0) * 2 + 1 end,
                   x.position) as rn
            from public.dsr_progress_lines x where x.report_id = p_report.id) n
   where l.id = n.id and l.position is distinct from n.rn;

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
  insert into public.dsr_progress_lines (org_id, report_id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id,   -- 1184: crew carried, 1171: section carried
         description, reported_quantity, reported_unit, reported_at, origin, removed)   -- 3184: the first reported quantity travels with the line
    select org_id, n.id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id,
           description, reported_quantity, reported_unit, reported_at, origin, removed from public.dsr_progress_lines where report_id = r.id;
  insert into public.dsr_idle_periods (org_id, report_id, position, minutes, reason_id)
    select org_id, n.id, position, minutes, reason_id from public.dsr_idle_periods where report_id = r.id;
  insert into public.dsr_consumables (org_id, report_id, position, stock_item_id, quantity, unit, work_order_line_id)   -- 2676 carried
    select org_id, n.id, position, stock_item_id, quantity, unit, work_order_line_id from public.dsr_consumables where report_id = r.id;   -- 2676 carried
  insert into public.dsr_photos (org_id, report_id, kind, file_path, uploaded_by_id)
    select org_id, n.id, kind, file_path, uploaded_by_id from public.dsr_photos where report_id = r.id;
  -- A line that the checker removed stays locked for the author in the correction draft: the new line takes the checker's removal row.
  insert into public.dsr_line_changes (org_id, report_id, line_id, position, field, party, round, old_value, new_value, changed_by)
    select nl.org_id, n.id, nl.id, nl.position, 'removed', 'checker', 0, c.old_value, c.new_value, c.changed_by   -- mut:dsr_correct_lock
      from public.dsr_progress_lines nl
      join public.dsr_progress_lines ol on ol.report_id = r.id and ol.position = nl.position and ol.removed
      join lateral (select x.* from public.dsr_line_changes x where x.line_id = ol.id and x.field = 'removed'
                     order by x.changed_at desc, x.id desc limit 1) c on c.party = 'checker'
     where nl.report_id = n.id;
  perform public.dsr_log(n.id, v_org, 'corrected', v_reason);
  return n.id;
end $function$;

delete from public.dsr_line_changes where field in ('sub_area', 'scope_of_work', 'remark') or field like 'extra:%';
alter table public.dsr_line_changes drop constraint dsr_line_changes_field_check;
alter table public.dsr_line_changes add constraint dsr_line_changes_field_check check (
  field in ('item', 'stage', 'quantity', 'unit', 'description', 'crew', 'section', 'added', 'removed', 'restored'));
alter table public.dsr_progress_lines
  drop constraint dsr_progress_lines_sub_area_check,
  drop constraint dsr_progress_lines_scope_of_work_check,
  drop constraint dsr_progress_lines_remark_check,
  drop constraint dsr_progress_lines_extra_check,
  drop column sub_area, drop column scope_of_work, drop column remark, drop column extra;
