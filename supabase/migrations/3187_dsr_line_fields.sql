-- The standard line fields and the organisation's own columns on a daily site report line (third story of the daily sales epic, part (b): the
-- function and the history). A progress line gains a sub area, a scope of work and a remark (REQ-10) and `extra`, one value for each organisation column
-- of 3183 (REQ-11), keyed by the id of the column so a rename keeps the value. Every one is optional: a line with none saves and can be sent.
-- Limits: a sub area and a scope of work have at most 200 characters, a remark 500, a text column value 200 (design section 5).
-- dsr_check_line_text checks a standard field. dsr_check_line_extra checks the values of the organisation columns and returns the stored object:
--   a key missing from the payload keeps the stored value, a key sent as null or as empty text clears it, a key that is not a column of this
--   organisation is refused, a number must be a number, a choice must be in the column's list or equal the stored value, a text has at most 200 characters.
--   The value of an archived column is kept: it may be sent back unchanged and never changed or cleared.
--   Each refusal names the line and the column: DSR_EXTRA_UNKNOWN, DSR_EXTRA_NUMBER, DSR_EXTRA_CHOICE, DSR_EXTRA_TEXT_LIMIT, DSR_EXTRA_ARCHIVED, DSR_EXTRA_SHAPE (a wrong JSON type for a text column).
--   The columns of the organisation are read once for the whole save and handed to the check, which reads no table.
-- dsr_replace_lines is restated from the body of 3184 with small, named changes: the fields join the keys that keep the stored value when the payload
--   leaves them out (an explicit null clears), they are checked, stored and, for a line submitted before, recorded through dsr_record_line_change, one
--   history row for each changed field and for each changed organisation column (field 'extra:' and the column id). A checker-removed line stays locked
--   for these fields too. dsr_correct is restated from the body of 3184 and copies the four columns, so the new version carries every value.
-- Compared with the files only: dsr_replace_lines 3184 (3165 before it), dsr_correct 3184 (3182 before it). dsr_replace_lines is not callable by signed-in
-- people. dsr_correct keeps assert_not_light and the member check. The box compares both live bodies before and after this migration.
-- Test: supabase/tests/3187_dsr_line_fields.test.sql. Rollback: rollback/3187_dsr_line_fields_down.sql.

-- ── the columns ─────────────────────────────────────────────────────────────────────────────────────────
alter table public.dsr_progress_lines
  add column sub_area       text,
  add column scope_of_work  text,
  add column remark         text,
  add column extra          jsonb not null default '{}'::jsonb;
alter table public.dsr_progress_lines
  add constraint dsr_progress_lines_sub_area_check      check (sub_area is null or char_length(sub_area) between 1 and 200),
  add constraint dsr_progress_lines_scope_of_work_check check (scope_of_work is null or char_length(scope_of_work) between 1 and 200),
  add constraint dsr_progress_lines_remark_check        check (remark is null or char_length(remark) between 1 and 500),
  add constraint dsr_progress_lines_extra_check         check (jsonb_typeof(extra) = 'object');
-- Quantity-side data, readable by every active member as the quantity is. The money columns stay out of every grant.
grant select (sub_area, scope_of_work, remark, extra) on public.dsr_progress_lines to authenticated;

-- ── the history carries the new fields ──────────────────────────────────────────────────────────────────
alter table public.dsr_line_changes drop constraint dsr_line_changes_field_check;
alter table public.dsr_line_changes add constraint dsr_line_changes_field_check check (
  field in ('item', 'stage', 'quantity', 'unit', 'description', 'crew', 'section', 'added', 'removed', 'restored', 'sub_area', 'scope_of_work', 'remark')
  or field ~ '^extra:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

-- ── named checks ────────────────────────────────────────────────────────────────────────────────────────
-- A standard text field of a line: trimmed, empty is none, at most p_max characters. A key the payload does not carry is none.
create function public.dsr_check_line_text(p_line jsonb, p_key text, p_max integer, p_position integer) returns text
  language plpgsql immutable security invoker set search_path = public, pg_temp as $$
declare v text := nullif(btrim(coalesce(p_line->>p_key, '')), '');
begin
  if v is not null and char_length(v) > p_max then
    if p_key = 'sub_area' then
      raise exception 'DSR_SUB_AREA_LIMIT: progress line % has a sub area of more than % characters', p_position, p_max using errcode = '22023',
        detail = jsonb_build_object('line', p_position::text, 'max', p_max::text)::text;
    elsif p_key = 'scope_of_work' then
      raise exception 'DSR_SCOPE_LIMIT: progress line % has a scope of work of more than % characters', p_position, p_max using errcode = '22023',
        detail = jsonb_build_object('line', p_position::text, 'max', p_max::text)::text;
    else
      raise exception 'DSR_REMARK_LIMIT: progress line % has a remark of more than % characters', p_position, p_max using errcode = '22023',
        detail = jsonb_build_object('line', p_position::text, 'max', p_max::text)::text;
    end if;
  end if;
  return v;
end $$;
revoke all on function public.dsr_check_line_text(jsonb, text, integer, integer) from public, anon, authenticated, service_role;

-- The values of the organisation columns of one line. p_stored is what the line holds, p_sent is what the payload carries for `extra`
-- (null or missing: nothing sent, nothing changes). Returns the object to store. p_cols holds the columns of the organisation, keyed by column id
-- (label, kind, options, archived): dsr_replace_lines reads them once for the whole save and the function reads no table.
create function public.dsr_check_line_extra(p_cols jsonb, p_stored jsonb, p_sent jsonb, p_position integer) returns jsonb
  language plpgsql immutable security invoker set search_path = public, pg_temp as $$
declare
  v_out jsonb := coalesce(p_stored, '{}'::jsonb);
  k text; v jsonb; s jsonb; c jsonb; v_new jsonb; v_txt text; v_same boolean;
begin
  if p_sent is null then return v_out; end if;   -- mut:dsr_extra_missing
  if jsonb_typeof(p_sent) = 'null' then   -- mut:dsr_extra_null
    -- an explicit null clears every value the line holds
    p_sent := coalesce((select jsonb_object_agg(x.key, 'null'::jsonb) from jsonb_each(v_out) x), '{}'::jsonb);
  end if;
  if jsonb_typeof(p_sent) <> 'object' then
    raise exception 'DSR_EXTRA_SHAPE: progress line % carries its column values in a wrong form', p_position using errcode = '22023',
      detail = jsonb_build_object('line', p_position::text)::text;
  end if;
  for k, v in select x.key, x.value from jsonb_each(p_sent) x loop
    c := p_cols -> k;
    if c is null then   -- mut:dsr_extra_unknown
      raise exception 'DSR_EXTRA_UNKNOWN: progress line % has a value for a column that is not in this organisation', p_position using errcode = '22023',
        detail = jsonb_build_object('line', p_position::text, 'column', k)::text;
    end if;
    s := v_out -> k;
    v_txt := case jsonb_typeof(v) when 'string' then nullif(btrim(v #>> '{}'), '') when 'null' then null else btrim(v #>> '{}') end;
    -- the value an archived column holds is kept: sent back unchanged it stays, changed or cleared it is refused
    if (c ->> 'archived')::boolean then
      v_same := (v_txt is null and s is null)
             or (v_txt is not null and s is not null and (v_txt = (s #>> '{}')
                 or (jsonb_typeof(s) = 'number' and v_txt ~ '^-?[0-9]{1,15}(\.[0-9]{1,6})?$' and v_txt::numeric = (s #>> '{}')::numeric)));
      if not v_same then   -- mut:dsr_extra_archived
        raise exception 'DSR_EXTRA_ARCHIVED: progress line % cannot change the value of the archived column "%"', p_position, c ->> 'label' using errcode = '42501',
          detail = jsonb_build_object('line', p_position::text, 'column', c ->> 'label')::text;
      end if;
      continue;
    end if;
    if v_txt is null then
      v_out := v_out - k;
      continue;
    end if;
    if c ->> 'kind' = 'number' then
      if jsonb_typeof(v) not in ('string', 'number') or v_txt !~ '^-?[0-9]{1,15}(\.[0-9]{1,6})?$' then   -- mut:dsr_extra_number
        raise exception 'DSR_EXTRA_NUMBER: progress line % needs a number in the column "%"', p_position, c ->> 'label' using errcode = '22023',
          detail = jsonb_build_object('line', p_position::text, 'column', c ->> 'label')::text;
      end if;
      v_new := to_jsonb(trim_scale(v_txt::numeric));
    elsif c ->> 'kind' = 'choice' then
      if jsonb_typeof(v) <> 'string' or not ((c -> 'options') ? v_txt or (s is not null and (s #>> '{}') = v_txt)) then   -- mut:dsr_extra_choice
        raise exception 'DSR_EXTRA_CHOICE: progress line % has a choice in the column "%" that is not in its list', p_position, c ->> 'label' using errcode = '22023',
          detail = jsonb_build_object('line', p_position::text, 'column', c ->> 'label')::text;
      end if;
      v_new := to_jsonb(v_txt);
    else
      if jsonb_typeof(v) <> 'string' then
        raise exception 'DSR_EXTRA_SHAPE: progress line % carries its column values in a wrong form', p_position using errcode = '22023',
          detail = jsonb_build_object('line', p_position::text)::text;
      end if;
      if char_length(v_txt) > 200 then   -- mut:dsr_extra_text_limit
        raise exception 'DSR_EXTRA_TEXT_LIMIT: progress line % has a text of more than 200 characters in the column "%"', p_position, c ->> 'label' using errcode = '22023',
          detail = jsonb_build_object('line', p_position::text, 'column', c ->> 'label', 'max', '200')::text;
      end if;
      v_new := to_jsonb(v_txt);
    end if;
    v_out := jsonb_set(v_out, array[k], v_new);
  end loop;
  return v_out;
end $$;
revoke all on function public.dsr_check_line_extra(jsonb, jsonb, jsonb, integer) from public, anon, authenticated, service_role;

-- ── the author's save ───────────────────────────────────────────────────────────────────────────────────
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "'crew_id', o.crew_id, 'description', o.description) || e;" | the stored fields join the keys that stay when the payload leaves them out
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "or nullif(btrim(coalesce(e->>'description', '')), '') is distinct from o.description then" | the locked-line comparison covers the new fields
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "insert into public.dsr_progress_lines (org_id, report_id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id, description)" | the insert carries the new fields
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "values (p_report.org_id, p_report.id, 1000000 + v_pos, v_line, v_sec, v_stage, v_qty, v_unit, v_crew, v_desc) returning id into v_new;" | the values carry the new fields
-- drops: dsr_replace_lines(public.daily_site_reports,jsonb) | "crew_id = v_crew, description = v_desc, removed = false" | the update carries the new fields
CREATE OR REPLACE FUNCTION public.dsr_replace_lines(p_report public.daily_site_reports, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare e jsonb; v_pos integer; v_qty numeric; v_unit text; v_min integer; v_line uuid; v_item uuid; v_reason uuid; v_crew uuid; v_sec uuid; v_wol uuid;   -- 1184 crew, 1171 section, 2676 carried
  v_id uuid; v_desc text; v_stage text; o public.dsr_progress_lines; v_ids uuid[] := '{}'::uuid[]; v_new uuid; v_kept boolean;
  v_pq numeric; v_uid uuid := auth.uid();
  v_sub text; v_scope text; v_remark text; v_extra jsonb; k text; v_cols jsonb;   -- 3187: the standard fields and the organisation columns
begin
  -- A report whose lines were submitted before keeps them: a save without line ids would drop their reported quantity, so it is refused.
  select exists (select 1 from public.dsr_progress_lines x where x.report_id = p_report.id and (x.reported_at is not null or x.origin = 'checker')) into v_kept;
  if v_kept and jsonb_array_length(coalesce(p->'progress', '[]'::jsonb)) > 0
     and not exists (select 1 from jsonb_array_elements(p->'progress') x where nullif(x->>'id', '') is not null) then
    raise exception 'DSR_LINE_IDS: send the line ids of the lines already submitted' using errcode = '22023';   -- mut:dsr_line_ids
  end if;

  -- The organisation's columns, once for the whole save (not once for each key of each line).
  select coalesce(jsonb_object_agg(c.id::text, jsonb_build_object('label', c.label, 'kind', c.kind, 'options', c.options, 'archived', c.archived_at is not null)), '{}'::jsonb)
    into v_cols from public.dsr_line_columns c where c.org_id = p_report.org_id;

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
                              'crew_id', o.crew_id, 'description', o.description,
                              'sub_area', o.sub_area, 'scope_of_work', o.scope_of_work, 'remark', o.remark) || e;   -- mut:dsr_line_missing_keys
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
           or nullif(btrim(coalesce(e->>'description', '')), '') is distinct from o.description
           or nullif(btrim(coalesce(e->>'sub_area', '')), '') is distinct from o.sub_area   -- mut:dsr_locked_fields
           or nullif(btrim(coalesce(e->>'scope_of_work', '')), '') is distinct from o.scope_of_work   -- mut:dsr_locked_scope
           or nullif(btrim(coalesce(e->>'remark', '')), '') is distinct from o.remark   -- mut:dsr_locked_remark
           or public.dsr_check_line_extra(v_cols, o.extra, e->'extra', v_pos) is distinct from o.extra then   -- mut:dsr_locked_extra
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
    v_sub := public.dsr_check_line_text(e, 'sub_area', 200, v_pos);
    v_scope := public.dsr_check_line_text(e, 'scope_of_work', 200, v_pos);
    v_remark := public.dsr_check_line_text(e, 'remark', 500, v_pos);
    v_extra := public.dsr_check_line_extra(v_cols, case when o.id is null then '{}'::jsonb else o.extra end, e->'extra', v_pos);   -- mut:dsr_extra_checked
    if o.id is null then
      insert into public.dsr_progress_lines (org_id, report_id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id, description,
             sub_area, scope_of_work, remark, extra)
      values (p_report.org_id, p_report.id, 1000000 + v_pos, v_line, v_sec, v_stage, v_qty, v_unit, v_crew, v_desc, v_sub, v_scope, v_remark, v_extra) returning id into v_new;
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
        if o.sub_area is distinct from v_sub then perform public.dsr_record_line_change(o.id, 'sub_area', 'author', to_jsonb(o.sub_area), to_jsonb(v_sub)); end if;
        if o.scope_of_work is distinct from v_scope then perform public.dsr_record_line_change(o.id, 'scope_of_work', 'author', to_jsonb(o.scope_of_work), to_jsonb(v_scope)); end if;
        if o.remark is distinct from v_remark then perform public.dsr_record_line_change(o.id, 'remark', 'author', to_jsonb(o.remark), to_jsonb(v_remark)); end if;
        for k in select x from (select jsonb_object_keys(o.extra) union select jsonb_object_keys(v_extra)) u(x) loop   -- one history row for each organisation column
          if (o.extra -> k) is distinct from (v_extra -> k) then
            perform public.dsr_record_line_change(o.id, 'extra:' || k, 'author', o.extra -> k, v_extra -> k);   -- mut:dsr_extra_history
          end if;
        end loop;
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
             crew_id = v_crew, description = v_desc, removed = false,
             sub_area = v_sub, scope_of_work = v_scope, remark = v_remark, extra = v_extra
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


-- ── a correction copies the values ──────────────────────────────────────────────────────────────────────
-- drops: dsr_correct(uuid,text) | "description, reported_quantity, reported_unit, reported_at, origin, removed)" | the copy carries the four new columns
-- drops: dsr_correct(uuid,text) | "description, reported_quantity, reported_unit, reported_at, origin, removed from public.dsr_progress_lines where report_id = r.id;" | the copy carries the four new columns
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
         description, reported_quantity, reported_unit, reported_at, origin, removed,   -- 3184: the first reported quantity travels with the line
         sub_area, scope_of_work, remark, extra)   -- 3187: the standard fields and the organisation columns travel with it
    select org_id, n.id, position, work_order_line_id, section_id, sub_stage, quantity, unit, crew_id,
           description, reported_quantity, reported_unit, reported_at, origin, removed,
           sub_area, scope_of_work, remark, extra from public.dsr_progress_lines where report_id = r.id;   -- mut:dsr_correct_fields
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
