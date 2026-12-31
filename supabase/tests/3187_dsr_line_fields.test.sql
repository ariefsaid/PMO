-- 3187_dsr_line_fields.test.sql. Migration under test: 3187_dsr_line_fields.sql (REQ-10, REQ-11, history, limits, empty values, correction, INV-1, INV-2).
-- A progress line holds a sub area, a scope of work, a remark and one value for each organisation column (jsonb, keyed by the column id).
-- A value that does not match the type or the choice list of its column is refused and names the line and the column. Every value is optional.
-- A key missing from the payload keeps the stored value, an explicit null clears it. The value of an archived column stays and cannot change.
-- The author's change of one of these values on a line submitted before is recorded once for each round. A correction copies every value.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:dsr_extra_checked ..... 'F1 a text of 201 characters in a text column is refused' (the save no longer runs the check)
--   mut:dsr_extra_number ...... 'F1 a text in a number column is refused and names the line and the column'
--   mut:dsr_extra_choice ...... 'F1 a choice that is not in the list is refused and names the line and the column'
--   mut:dsr_extra_text_limit .. 'F1 a text of 201 characters in a text column is refused'
--   mut:dsr_extra_unknown ..... 'F1 a value for a column of another organisation is refused'
--   mut:dsr_extra_archived .... 'F1 a changed value of an archived column is refused'
--   mut:dsr_extra_history ..... 'F1 changing an organisation column on a submitted line is recorded with both values'
--   mut:dsr_correct_fields .... 'F1 REQ-11 a correction carries every value'
--   mut:dsr_locked_fields ..... 'F1 the author cannot change a standard field of a line that a checker removed'
--   mut:dsr_locked_extra ...... 'F1 the author cannot change a column value of a line that a checker removed'
--   mut:dsr_locked_scope ...... 'F1 the author cannot change the scope of work of a line that a checker removed'
--   mut:dsr_locked_remark ..... 'F1 the author cannot change the remark of a line that a checker removed'
--   mut:dsr_extra_null ........ 'F1 extra sent as null clears every column value of the line'
--   mut:dsr_extra_missing ..... 'F1 a key the payload leaves out keeps the stored value: sub area, scope, remark and the column values'
--   mut:dsr_line_missing_keys . 'F1 a key the payload leaves out keeps the stored value: sub area, scope, remark and the column values'
begin;
create extension if not exists pgtap;
select plan(59);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31870000-0000-0000-0000-00000000000a', 'LF Org', 'IDR', 'UTC'), ('31870000-0000-0000-0000-00000000000b', 'LF Other', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('31870000-0000-0000-0000-0000000000a1', 'lf-author@example.com'), ('31870000-0000-0000-0000-0000000000a2', 'lf-admin@example.com'),
  ('31870000-0000-0000-0000-0000000000a3', 'lf-eng@example.com'), ('31870000-0000-0000-0000-0000000000b1', 'lf-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31870000-0000-0000-0000-0000000000a1', '31870000-0000-0000-0000-00000000000a', 'LF Author', 'lf-author@example.com', 'Engineer', 'active'),
  ('31870000-0000-0000-0000-0000000000a2', '31870000-0000-0000-0000-00000000000a', 'LF Admin', 'lf-admin@example.com', 'Admin', 'active'),
  ('31870000-0000-0000-0000-0000000000a3', '31870000-0000-0000-0000-00000000000a', 'LF Engineer', 'lf-eng@example.com', 'Engineer', 'active'),
  ('31870000-0000-0000-0000-0000000000b1', '31870000-0000-0000-0000-00000000000b', 'LF Other Admin', 'lf-other@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values ('31870000-0000-0000-0000-0000000000d1', '31870000-0000-0000-0000-00000000000a', 'LF Site', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31870000-0000-0000-0000-000000000401', '31870000-0000-0000-0000-00000000000a', '31870000-0000-0000-0000-0000000000d1', 'WO-F', 'Fields', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-03-01', '2026-03-31');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31870000-0000-0000-0000-000000000501', '31870000-0000-0000-0000-00000000000a', '31870000-0000-0000-0000-0000000000d1', 'F1', 'Pipe', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31870000-0000-0000-0000-000000000601', '31870000-0000-0000-0000-00000000000a', '31870000-0000-0000-0000-000000000401', '31870000-0000-0000-0000-000000000501', 500);

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_su(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  reset role;
end $$;
-- sqlstate and message of a statement, or 'ok'
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || '|' || sqlerrm;
end $$;
-- the detail of the refusal of a statement, or 'ok'
create function pg_temp.detail(p_sql text) returns text language plpgsql as $$
declare d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return d;
end $$;
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
create function pg_temp.save(p_report text, p_date text, p_progress jsonb) returns uuid language plpgsql as $$
declare v_id uuid := (select v from ids where k = p_report); v_rev timestamptz;
begin
  if v_id is not null then select updated_at into v_rev from daily_site_reports where id = v_id; end if;
  return public.dsr_save_draft(jsonb_build_object('work_order_id', '31870000-0000-0000-0000-000000000401', 'work_date', p_date, 'progress', p_progress)
    || case when v_id is null then '{}'::jsonb else jsonb_build_object('id', v_id, 'expected_revision', v_rev) end);
end $$;
create function pg_temp.line(p_report text, p_pos int) returns uuid language sql as $$
  select id from dsr_progress_lines where report_id = (select v from ids where k = p_report) order by position offset p_pos - 1 limit 1
$$;
create function pg_temp.cid(p_k text) returns text language sql as $$ select v::text from ids where k = p_k $$;
grant execute on function pg_temp.as_user(uuid), pg_temp.as_su(uuid), pg_temp.refusal(text), pg_temp.detail(text), pg_temp.save(text, text, jsonb), pg_temp.line(text, int), pg_temp.cid(text) to authenticated;

-- ── 1. the organisation's columns (an Admin defines them) ─────────────────────────────────────────────────────────────────
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a2');
insert into dsr_line_columns (label, kind, options, sort_order) values ('Weld diameter (inch)', 'number', null, 1), ('Joint type', 'choice', '["Butt","Socket"]'::jsonb, 2), ('Heat number', 'text', null, 3);
insert into ids select 'cn', id from dsr_line_columns where label = 'Weld diameter (inch)';
insert into ids select 'cc', id from dsr_line_columns where label = 'Joint type';
insert into ids select 'ct', id from dsr_line_columns where label = 'Heat number';
select pg_temp.as_user('31870000-0000-0000-0000-0000000000b1');
insert into dsr_line_columns (label, kind, options, sort_order) values ('Their own column', 'number', null, 1);
insert into ids select 'cx', id from dsr_line_columns where label = 'Their own column';

-- ── 2. REQ-10 and REQ-11: one value of each kind, saved and read back ────────────────────────────────────────────────────
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a1');
insert into ids select 'r1', pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'sub_area', ' Bengkel B ', 'scope_of_work', 'Pemasangan', 'remark', 'Hujan siang',
    'extra', jsonb_build_object(pg_temp.cid('cn'), '6', pg_temp.cid('cc'), 'Butt', pg_temp.cid('ct'), 'H-1')),
  jsonb_build_object('description', 'Help unload material')));
select is((select row(sub_area, scope_of_work, remark)::text from dsr_progress_lines where id = pg_temp.line('r1', 1)),
  '("Bengkel B",Pemasangan,"Hujan siang")', 'F1 REQ-10 the line holds a sub area, a scope of work and a remark, trimmed');
select is((select extra::text from dsr_progress_lines where id = pg_temp.line('r1', 1)),
  jsonb_build_object(pg_temp.cid('cn'), 6, pg_temp.cid('cc'), 'Butt', pg_temp.cid('ct'), 'H-1')::text, 'F1 REQ-11 one column of each kind keeps its value, a number as a number');
select is((select extra::text from dsr_progress_lines where id = pg_temp.line('r1', 2)), '{}', 'F1 empty values: a line with none of the new values saves with an empty object');
select is((select row(sub_area, scope_of_work, remark)::text from dsr_progress_lines where id = pg_temp.line('r1', 2)), '(,,)', 'F1 empty values: and no standard field');
insert into ids select 'l1', pg_temp.line('r1', 1);
insert into ids select 'l2', pg_temp.line('r1', 2);

-- ── 3. a wrong value is refused, and the line and the column are named ──────────────────────────────────────────────────
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(jsonb_build_object('description', 'x'),
    jsonb_build_object('description', 'y', 'extra', jsonb_build_object(%L, 'abc')))) $$, pg_temp.cid('cn'))),
  '22023|DSR_EXTRA_NUMBER: progress line 2 needs a number in the column "Weld diameter (inch)"', 'F1 a text in a number column is refused and names the line and the column');   -- mut:dsr_extra_number
select is(pg_temp.detail(format($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(jsonb_build_object('description', 'x'),
    jsonb_build_object('description', 'y', 'extra', jsonb_build_object(%L, 'abc')))) $$, pg_temp.cid('cn'))),
  '{"line": "2", "column": "Weld diameter (inch)"}', 'F1 and the detail carries the line and the column for the screen');
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, 'Flange')))) $$, pg_temp.cid('cc'))),
  '22023|DSR_EXTRA_CHOICE: progress line 1 has a choice in the column "Joint type" that is not in its list', 'F1 a choice that is not in the list is refused and names the line and the column');   -- mut:dsr_extra_choice
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, repeat('x', 201))))) $$, pg_temp.cid('ct'))),
  '22023|DSR_EXTRA_TEXT_LIMIT: progress line 1 has a text of more than 200 characters in the column "Heat number"', 'F1 a text of 201 characters in a text column is refused');   -- mut:dsr_extra_text_limit
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, repeat('x', 200))))) $$, pg_temp.cid('ct'))),
  'ok', 'F1 a text of 200 characters is accepted');
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, '1')))) $$, pg_temp.cid('cx'))),
  '22023|DSR_EXTRA_UNKNOWN: progress line 1 has a value for a column that is not in this organisation', 'F1 a value for a column of another organisation is refused');   -- mut:dsr_extra_unknown
select is(pg_temp.refusal($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', '["a"]'::jsonb))) $$),
  '22023|DSR_EXTRA_SHAPE: progress line 1 carries its column values in a wrong form', 'F1 a list in place of the values is refused');
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, '1e5')))) $$, pg_temp.cid('cn'))),
  '22023|DSR_EXTRA_NUMBER: progress line 1 needs a number in the column "Weld diameter (inch)"', 'F1 a number written with an exponent is refused, as a number with at most six decimals is the contract');
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, '6.1234567')))) $$, pg_temp.cid('cn'))),
  '22023|DSR_EXTRA_NUMBER: progress line 1 needs a number in the column "Weld diameter (inch)"', 'F1 a number with seven decimals is refused');
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, true)))) $$, pg_temp.cid('cn'))),
  '22023|DSR_EXTRA_NUMBER: progress line 1 needs a number in the column "Weld diameter (inch)"', 'F1 a JSON boolean in a number column is refused');
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, true)))) $$, pg_temp.cid('ct'))),
  '22023|DSR_EXTRA_SHAPE: progress line 1 carries its column values in a wrong form', 'F1 a JSON boolean in a text column is refused as a wrong form, not as a long text');
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, true)))) $$, pg_temp.cid('cc'))),
  '22023|DSR_EXTRA_CHOICE: progress line 1 has a choice in the column "Joint type" that is not in its list', 'F1 a JSON boolean in a choice column is refused');
select is(pg_temp.refusal($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'sub_area', repeat('s', 201)))) $$),
  '22023|DSR_SUB_AREA_LIMIT: progress line 1 has a sub area of more than 200 characters', 'F1 a sub area of 201 characters is refused');
select is(pg_temp.refusal($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'scope_of_work', repeat('s', 201)))) $$),
  '22023|DSR_SCOPE_LIMIT: progress line 1 has a scope of work of more than 200 characters', 'F1 a scope of work of 201 characters is refused');
select is(pg_temp.refusal($$ select pg_temp.save('none', '2026-03-04', jsonb_build_array(jsonb_build_object('description', 'x', 'remark', repeat('s', 501)))) $$),
  '22023|DSR_REMARK_LIMIT: progress line 1 has a remark of more than 500 characters', 'F1 a remark of 501 characters is refused');
select is((select count(*)::int from daily_site_reports where work_date in ('2026-03-03', '2026-03-04')), 1,
  'F1 a refused save stores nothing: only the one accepted report of those days exists');

-- ── 4. a key the payload leaves out keeps the stored value, an explicit null clears it ──────────────────────────────────
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36),
  jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material')));
select is((select row(sub_area, scope_of_work, remark)::text || ':' || extra::text from dsr_progress_lines where id = pg_temp.cid('l1')::uuid),
  '("Bengkel B",Pemasangan,"Hujan siang"):' || jsonb_build_object(pg_temp.cid('cn'), 6, pg_temp.cid('cc'), 'Butt', pg_temp.cid('ct'), 'H-1')::text,
  'F1 a key the payload leaves out keeps the stored value: sub area, scope, remark and the column values');   -- mut:dsr_line_missing_keys
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'remark', null,
    'extra', jsonb_build_object(pg_temp.cid('cc'), null, pg_temp.cid('ct'), '  ')),
  jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material')));
select is((select row(sub_area, remark)::text || ':' || extra::text from dsr_progress_lines where id = pg_temp.cid('l1')::uuid),
  '("Bengkel B",):' || jsonb_build_object(pg_temp.cid('cn'), 6)::text, 'F1 an explicit null or empty text clears a value, and the columns not named keep theirs');
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'extra', null),
  jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material')));
select is((select extra::text from dsr_progress_lines where id = pg_temp.cid('l1')::uuid), '{}', 'F1 extra sent as null clears every column value of the line');   -- mut:dsr_extra_null
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'remark', 'Hujan siang',
    'extra', jsonb_build_object(pg_temp.cid('cn'), '-6.5', pg_temp.cid('cc'), 'Butt', pg_temp.cid('ct'), 'H-1')),
  jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material')));
select is((select extra -> pg_temp.cid('cn') from dsr_progress_lines where id = pg_temp.cid('l1')::uuid), '-6.5'::jsonb, 'F1 a negative number is a number');
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'extra', jsonb_build_object(pg_temp.cid('cn'), '6')),
  jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material')));

-- ── 5. history: a submitted line, returned, and the author changes the values ─────────────────────────────────────────────
select public.dsr_submit(pg_temp.cid('r1')::uuid);
select is((select status from daily_site_reports where id = pg_temp.cid('r1')::uuid), 'submitted', 'F1 Empty values: a report with a line that has none of the new values can be sent');
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a2');
select public.dsr_return(pg_temp.cid('r1')::uuid, 'Please check the sub area');
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a1');
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'sub_area', 'Bengkel C',
    'extra', jsonb_build_object(pg_temp.cid('cn'), '8')),
  jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material')));
select is((select old_value::text || '>' || new_value::text from dsr_line_changes where line_id = pg_temp.cid('l1')::uuid and field = 'sub_area' and party = 'author'),
  '"Bengkel B">"Bengkel C"', 'F1 History: changing the sub area of a submitted line is recorded with both values');
select is((select count(*)::int from dsr_line_changes where line_id = pg_temp.cid('l1')::uuid and field = 'sub_area' and party = 'author' and changed_by = '31870000-0000-0000-0000-0000000000a1' and changed_at is not null), 1,
  'F1 and with the person and the time');
select is((select old_value::text || '>' || new_value::text from dsr_line_changes where line_id = pg_temp.cid('l1')::uuid and field = 'extra:' || pg_temp.cid('cn')),
  '6>8', 'F1 changing an organisation column on a submitted line is recorded with both values');   -- mut:dsr_extra_history
select is((select count(*)::int from dsr_line_changes where line_id = pg_temp.cid('l1')::uuid and field not in ('sub_area', 'extra:' || pg_temp.cid('cn'))), 0, 'F1 and a field that did not change has no row');
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'sub_area', 'Bengkel D'),
  jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material')));
select is((select count(*)::int || ':' || max(new_value::text) from dsr_line_changes where line_id = pg_temp.cid('l1')::uuid and field = 'sub_area'), '1:"Bengkel D"', 'F1 a second save in the same round updates the row');
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'sub_area', 'Bengkel B', 'extra', jsonb_build_object(pg_temp.cid('cn'), '6.0')),
  jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material')));
select is((select count(*)::int from dsr_line_changes where line_id = pg_temp.cid('l1')::uuid), 0, 'F1 a return to the first values removes the rows, 6 and 6.0 being one number');
-- a line never submitted has no history
insert into ids select 'r2', pg_temp.save('r2', '2026-03-05', jsonb_build_array(jsonb_build_object('description', 'New', 'sub_area', 'A')));
select pg_temp.save('r2', '2026-03-05', jsonb_build_array(jsonb_build_object('id', pg_temp.line('r2', 1), 'description', 'New', 'sub_area', 'B')));
select is((select count(*)::int from dsr_line_changes where report_id = pg_temp.cid('r2')::uuid), 0, 'F1 a line never submitted records no history');

-- ── 6. a column is archived: the old value stays, an open draft still saves, a change is refused ──────────────────────
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a2');
update dsr_line_columns set archived_at = now() where id = pg_temp.cid('ct')::uuid;
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a1');
select is(pg_temp.refusal(format($$ select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
    jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'extra', jsonb_build_object(%L, 'H-1', %L, '6')),
    jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material'))) $$, pg_temp.cid('ct'), pg_temp.cid('cn'))),
  'ok', 'F1 REQ-11 an open draft that carries the value of an archived column still saves');
select is((select extra ->> pg_temp.cid('ct') from dsr_progress_lines where id = pg_temp.cid('l1')::uuid), 'H-1', 'F1 and the old value is still there');
select is(pg_temp.refusal(format($$ select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
    jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'extra', jsonb_build_object(%L, 'H-2')),
    jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material'))) $$, pg_temp.cid('ct'))),
  '42501|DSR_EXTRA_ARCHIVED: progress line 1 cannot change the value of the archived column "Heat number"', 'F1 a changed value of an archived column is refused');   -- mut:dsr_extra_archived
select is(pg_temp.refusal(format($$ select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
    jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'extra', jsonb_build_object(%L, null)),
    jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material'))) $$, pg_temp.cid('ct'))),
  '42501|DSR_EXTRA_ARCHIVED: progress line 1 cannot change the value of the archived column "Heat number"', 'F1 and so is clearing it');
select is(pg_temp.refusal($$ select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
    jsonb_build_object('id', pg_temp.cid('l1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'extra', null),
    jsonb_build_object('id', pg_temp.cid('l2'), 'description', 'Help unload material'))) $$),
  '42501|DSR_EXTRA_ARCHIVED: progress line 1 cannot change the value of the archived column "Heat number"', 'F1 extra sent as null is refused while an archived column holds a value');
select is(pg_temp.refusal(format($$ select pg_temp.save('r2', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', pg_temp.line('r2', 1), 'description', 'New', 'extra', jsonb_build_object(%L, 'new value')))) $$, pg_temp.cid('ct'))),
  '42501|DSR_EXTRA_ARCHIVED: progress line 1 cannot change the value of the archived column "Heat number"', 'F1 a new value for an archived column is refused');

-- ── 7. a validated report is corrected: the new version carries every value ──────────────────────────────────────────────
select public.dsr_submit(pg_temp.cid('r1')::uuid);
select pg_temp.as_su('31870000-0000-0000-0000-0000000000a2');
insert into storage.objects (bucket_id, name, owner) values
  ('site-report-photos', '31870000-0000-0000-0000-00000000000a/' || pg_temp.cid('r1') || '/31870000-0000-0000-0000-0000000006f1/form.jpg', '31870000-0000-0000-0000-0000000000a1');
insert into dsr_photos (org_id, report_id, kind, file_path) values
  ('31870000-0000-0000-0000-00000000000a', pg_temp.cid('r1')::uuid, 'paper_form',
   '31870000-0000-0000-0000-00000000000a/' || pg_temp.cid('r1') || '/31870000-0000-0000-0000-0000000006f1/form.jpg');
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a2');
select public.dsr_validate(pg_temp.cid('r1')::uuid);
insert into ids select 'c1', public.dsr_correct(pg_temp.cid('r1')::uuid, 'The diameter was wrong');
select is((select row(sub_area, scope_of_work, remark)::text || ':' || extra::text from dsr_progress_lines where report_id = pg_temp.cid('c1')::uuid and work_order_line_id is not null),
  '("Bengkel B",Pemasangan,"Hujan siang"):' || jsonb_build_object(pg_temp.cid('cn'), 6, pg_temp.cid('cc'), 'Butt', pg_temp.cid('ct'), 'H-1')::text,
  'F1 REQ-11 a correction carries every value');   -- mut:dsr_correct_fields
select is((select extra::text from dsr_progress_lines where report_id = pg_temp.cid('c1')::uuid and work_order_line_id is null), '{}', 'F1 and a line without values stays without');
select is((select row(sub_area, scope_of_work, remark)::text || ':' || extra::text from dsr_progress_lines where id = pg_temp.cid('l1')::uuid),
  '("Bengkel B",Pemasangan,"Hujan siang"):' || jsonb_build_object(pg_temp.cid('cn'), 6, pg_temp.cid('cc'), 'Butt', pg_temp.cid('ct'), 'H-1')::text, 'F1 and the validated version keeps its values');
-- the author edits a copied line: recorded against the validated value
insert into ids select 'k1', id from dsr_progress_lines where report_id = pg_temp.cid('c1')::uuid and work_order_line_id is not null;
select pg_temp.save('c1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', pg_temp.cid('k1'), 'work_order_line_id', '31870000-0000-0000-0000-000000000601', 'quantity', 36, 'remark', 'Hujan sore'),
  jsonb_build_object('id', (select id from dsr_progress_lines where report_id = pg_temp.cid('c1')::uuid and work_order_line_id is null), 'description', 'Help unload material')));
select is((select old_value::text || '>' || new_value::text from dsr_line_changes where line_id = pg_temp.cid('k1')::uuid and field = 'remark'), '"Hujan siang">"Hujan sore"',
  'F1 an edit of a copied line is recorded against the validated value');

-- ── 8. a line the checker removed is locked for these fields too ────────────────────────────────────────────────────────
select pg_temp.as_su('31870000-0000-0000-0000-0000000000a2');
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a1');
insert into ids select 'r4', pg_temp.save('r4', '2026-03-10', jsonb_build_array(jsonb_build_object('description', 'Locked line', 'sub_area', 'Z')));
select public.dsr_submit(pg_temp.cid('r4')::uuid);
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a2');
select public.dsr_return(pg_temp.cid('r4')::uuid, 'Check the line');
select pg_temp.as_su('31870000-0000-0000-0000-0000000000a2');
update dsr_progress_lines set removed = true, quantity = null where id = pg_temp.line('r4', 1);
insert into dsr_line_changes (org_id, report_id, line_id, position, field, party, round, old_value, new_value, changed_by)
  values ('31870000-0000-0000-0000-00000000000a', pg_temp.cid('r4')::uuid, pg_temp.line('r4', 1), 1, 'removed', 'checker', 1, '{"removed":false}', '{"removed":true}', '31870000-0000-0000-0000-0000000000a2');
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a1');
select is(pg_temp.refusal($$ select pg_temp.save('r4', '2026-03-10', jsonb_build_array(jsonb_build_object('id', pg_temp.line('r4', 1), 'description', 'Locked line', 'sub_area', 'Y'))) $$),
  '42501|DSR_LINE_LOCKED: progress line 1 was removed by the checker and cannot change', 'F1 the author cannot change a standard field of a line that a checker removed');   -- mut:dsr_locked_fields
select is(pg_temp.refusal($$ select pg_temp.save('r4', '2026-03-10', jsonb_build_array(jsonb_build_object('id', pg_temp.line('r4', 1), 'description', 'Locked line', 'sub_area', 'Z', 'scope_of_work', 'Other'))) $$),
  '42501|DSR_LINE_LOCKED: progress line 1 was removed by the checker and cannot change', 'F1 the author cannot change the scope of work of a line that a checker removed');   -- mut:dsr_locked_scope
select is(pg_temp.refusal($$ select pg_temp.save('r4', '2026-03-10', jsonb_build_array(jsonb_build_object('id', pg_temp.line('r4', 1), 'description', 'Locked line', 'sub_area', 'Z', 'remark', 'Other'))) $$),
  '42501|DSR_LINE_LOCKED: progress line 1 was removed by the checker and cannot change', 'F1 the author cannot change the remark of a line that a checker removed');   -- mut:dsr_locked_remark
select is(pg_temp.refusal(format($$ select pg_temp.save('r4', '2026-03-10', jsonb_build_array(jsonb_build_object('id', pg_temp.line('r4', 1), 'description', 'Locked line', 'sub_area', 'Z',
    'extra', jsonb_build_object(%L, 'Socket')))) $$, pg_temp.cid('cc'))),
  '42501|DSR_LINE_LOCKED: progress line 1 was removed by the checker and cannot change', 'F1 the author cannot change a column value of a line that a checker removed');   -- mut:dsr_locked_extra
select is(pg_temp.refusal($$ select pg_temp.save('r4', '2026-03-10', jsonb_build_array(jsonb_build_object('id', pg_temp.line('r4', 1), 'description', 'Locked line', 'sub_area', 'Z'))) $$),
  'ok', 'F1 sent back with its stored values the line is left as it is');

-- ── 9. rights and the table ──────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a3');
select is(pg_temp.refusal($$ insert into dsr_line_columns (label, kind) values ('Nope', 'text') $$), '42501|new row violates row-level security policy for table "dsr_line_columns"', 'F1 an Engineer cannot add a column by a direct data request');
select alike(pg_temp.refusal($$ update dsr_progress_lines set extra = '{}' where id = pg_temp.cid('l1')::uuid $$), '42501|permission denied%', 'F1 no signed-in person writes the values by a direct data request');
select is(pg_temp.refusal($$ select public.dsr_check_line_extra('{}', '{}', '{}', 1) $$), '42501|permission denied for function dsr_check_line_extra', 'F1 the check is not callable by a signed-in person');
select pg_temp.as_su('31870000-0000-0000-0000-0000000000a2');
select is(pg_temp.refusal($$ insert into dsr_line_changes (org_id, report_id, line_id, position, field, party, round) values
    ('31870000-0000-0000-0000-00000000000a', (select v from ids where k = 'r1'), (select v from ids where k = 'l1'), 1, 'extra:not-a-column', 'author', 1) $$),
  '23514|new row for relation "dsr_line_changes" violates check constraint "dsr_line_changes_field_check"', 'F1 a history row names a known field or an organisation column id');

-- ── 10. INV-1 and INV-2: two organisations, two sets of columns, one build ──────────────────────────────────────────────
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a1');
select is((select string_agg(label, ',' order by label) from dsr_line_columns), 'Heat number,Joint type,Weld diameter (inch)', 'F1 INV-1 the first organisation sees only its own columns');
select pg_temp.as_su('31870000-0000-0000-0000-0000000000a2');
select ok((select count(*) from dsr_progress_lines where org_id = '31870000-0000-0000-0000-00000000000a' and extra <> '{}') > 0
      and (select count(*) from dsr_line_columns where org_id = '31870000-0000-0000-0000-00000000000a') > 0
      and (select count(*) from dsr_line_changes where org_id = '31870000-0000-0000-0000-00000000000a') > 0,
  'F1 INV-2 the first organisation holds lines with values, columns and history, so the zero counts below are the row rules at work');
select pg_temp.as_user('31870000-0000-0000-0000-0000000000b1');
select is((select string_agg(label, ',' order by label) from dsr_line_columns), 'Their own column', 'F1 INV-1 the second organisation sees only its own, on the same build');
select is((select count(*)::int from dsr_progress_lines where org_id = '31870000-0000-0000-0000-00000000000a'), 0, 'F1 INV-2 a member of the second organisation reads no line of the first, so no value');
select is((select count(*)::int from dsr_line_columns where org_id = '31870000-0000-0000-0000-00000000000a'), 0, 'F1 INV-2 nor its columns');
select is((select count(*)::int from dsr_line_changes where org_id = '31870000-0000-0000-0000-00000000000a'), 0, 'F1 INV-2 nor its history');
select alike(pg_temp.refusal(format($$ select pg_temp.save('r1', '2026-03-02', jsonb_build_array(jsonb_build_object('description', 'x', 'extra', jsonb_build_object(%L, '1')))) $$, pg_temp.cid('cn'))),
  'P0002|%not found%', 'F1 INV-2 the second organisation cannot save into the first one''s report');
select pg_temp.as_user('31870000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from dsr_progress_lines where org_id = '31870000-0000-0000-0000-00000000000b'), 0, 'F1 INV-2 the first organisation reads no line of the second');

select * from finish();
rollback;
