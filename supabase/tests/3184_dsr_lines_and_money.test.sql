-- 3184_dsr_lines_and_money.test.sql. Migration under test: 3184_dsr_lines_and_money.sql (REQ-07, REQ-08 step off, REQ-12, REQ-13 author, REQ-17 author, REQ-20, INV-6).
-- A line keeps its id and its first reported quantity across save, return, withdraw, resubmit and correction. No line without a contract item
-- carries money. An activity line is accepted and earns 0. A quantity without an item is refused and names the line. The author's removal keeps the
-- line visible with quantity 0. A line that a checker removed is locked for the author. The author's changes are recorded once for each round.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:dsr_reported_kept ........... 'L1 a direct change of the reported quantity is refused'
--   mut:dsr_line_ids ................ 'L1 a save without line ids is refused when lines were submitted before'
--   mut:dsr_line_locked ............. 'L1 the author cannot change a line that a checker removed'
--   mut:dsr_validate_item_needed ..... 'L1 validation is refused when a line has a quantity and no contract item'
--   mut:dsr_no_money_item ........... 'L1 money on a line without a contract item is refused by the table'
--   mut:dsr_line_missing_keys ....... the assertions 'L1 a key the payload leaves out keeps the stored value: ...' (stage, description, contract item, crew and section)
--   mut:dsr_line_report_match ....... 'L1 a line id of another report is refused', 'L1 a line id of another organisation is refused'
--   mut:dsr_correct_lock ............ 'L1 a line the checker removed stays locked in the correction draft'
--   mut:dsr_scheduled_removed ....... 'L1 the scheduled report text does not count a removed line'
--   mut:dsr_submit_stamp ............ 'L1 the first submit stores the reported quantity'
begin;
create extension if not exists pgtap;
select plan(92);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31840000-0000-0000-0000-00000000000a', 'LM Org', 'IDR', 'UTC'), ('31840000-0000-0000-0000-00000000000b', 'LM Other', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('31840000-0000-0000-0000-0000000000a1', 'lm-author@example.com'), ('31840000-0000-0000-0000-0000000000a2', 'lm-admin@example.com'),
  ('31840000-0000-0000-0000-0000000000b1', 'lm-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31840000-0000-0000-0000-0000000000a1', '31840000-0000-0000-0000-00000000000a', 'LM Author', 'lm-author@example.com', 'Engineer', 'active'),
  ('31840000-0000-0000-0000-0000000000a2', '31840000-0000-0000-0000-00000000000a', 'LM Admin', 'lm-admin@example.com', 'Admin', 'active'),
  ('31840000-0000-0000-0000-0000000000b1', '31840000-0000-0000-0000-00000000000b', 'LM Other Admin', 'lm-other@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values ('31840000-0000-0000-0000-0000000000d1', '31840000-0000-0000-0000-00000000000a', 'LM Site', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', 'WO-L', 'Lines', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-03-01', '2026-03-31');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31840000-0000-0000-0000-000000000501', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', 'L1', 'Pipe', 'm', 1000, 10),
  ('31840000-0000-0000-0000-000000000502', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', 'L2', 'Cable', 'm', 1000, 20);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31840000-0000-0000-0000-000000000601', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-000000000501', 500),
  ('31840000-0000-0000-0000-000000000602', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-000000000401', '31840000-0000-0000-0000-000000000502', 500);

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- sqlstate and message of a statement, or 'ok'
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || '|' || sqlerrm;
end $$;
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
-- save a report as the signed-in person: the revision is read from the report, the progress array is the argument
create function pg_temp.save(p_report text, p_date text, p_progress jsonb) returns uuid language plpgsql as $$
declare v_id uuid := (select v from ids where k = p_report); v_rev timestamptz;
begin
  if v_id is not null then select updated_at into v_rev from daily_site_reports where id = v_id; end if;
  return public.dsr_save_draft(jsonb_build_object('work_order_id', '31840000-0000-0000-0000-000000000401', 'work_date', p_date, 'progress', p_progress)
    || case when v_id is null then '{}'::jsonb else jsonb_build_object('id', v_id, 'expected_revision', v_rev) end);
end $$;
grant execute on function pg_temp.as_user(uuid), pg_temp.refusal(text), pg_temp.save(text, text, jsonb) to authenticated;
create function pg_temp.line(p_report text, p_pos int) returns uuid language sql as $$
  select id from dsr_progress_lines where report_id = (select v from ids where k = p_report) order by position offset p_pos - 1 limit 1
$$;
grant execute on function pg_temp.line(text, int) to authenticated;

create function pg_temp.as_su(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  reset role;
end $$;

-- ── 1. an activity line and an item line, saved as a draft ───────────────────────────────────────────────────────────────
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a1');
insert into ids select 'r1', pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 36),
  jsonb_build_object('description', 'Help unload material')));
select is((select count(*)::int from dsr_progress_lines where report_id = (select v from ids where k = 'r1')), 2, 'L1 the draft has the item line and the activity line');
select is((select row(work_order_line_id, quantity, unit, description)::text from dsr_progress_lines where id = pg_temp.line('r1', 2)),
  '(,,,"Help unload material")', 'L1 REQ-07 an activity line has a description and no item, no quantity and no unit');
select is((select unit from dsr_progress_lines where id = pg_temp.line('r1', 1)), 'm', 'L1 the unit of an item line comes from the contract item');
select is((select reported_at is null and reported_quantity is null from dsr_progress_lines where id = pg_temp.line('r1', 1)), true, 'L1 a line never submitted has no reported quantity yet');
select is(pg_temp.refusal($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(
    jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 1),
    jsonb_build_object('description', 'Cable', 'quantity', 5, 'unit', 'm'))) $$),
  '23514|DSR_LINE_NEEDS_ITEM: progress line 2 has a quantity and no contract item', 'L1 REQ-08 with the check step off, a quantity without an item is refused and names the line');
select is(pg_temp.refusal($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(jsonb_build_object())) $$),
  '23514|progress line 1 needs a description or a contract item', 'L1 a line with neither an item nor a description is refused');
select is(pg_temp.refusal($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000601'))) $$),
  '22023|progress line 1 needs a positive quantity with at most 3 decimals', 'L1 a line with an item still needs a quantity');
select is(pg_temp.refusal(format($$ select pg_temp.save('none', '2026-03-03', jsonb_build_array(jsonb_build_object('description', %L))) $$, repeat('x', 501))),
  '22023|progress line 1 has a description of more than 500 characters', 'L1 a description over 500 characters is refused');

-- ── 2. the first submit stores the reported quantity ──────────────────────────────────────────────────────────────────────
select public.dsr_submit((select v from ids where k = 'r1'));
insert into ids select 'l1', pg_temp.line('r1', 1);
insert into ids select 'l2', pg_temp.line('r1', 2);
select is((select row(reported_quantity, reported_unit, reported_at is not null)::text from dsr_progress_lines where id = (select v from ids where k = 'l1')),
  '(36.000,m,t)', 'L1 the first submit stores the reported quantity');
select is((select row(reported_quantity, reported_at is not null)::text from dsr_progress_lines where id = (select v from ids where k = 'l2')),
  '(,t)', 'L1 an activity line is stamped at the first submit with an empty reported quantity');
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a2');
select public.dsr_return((select v from ids where k = 'r1'), 'Please check the pipe');

-- ── 3. the author's changes after the return keep the line id and the first quantity ───────────────────────────────────────
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a1');
create function pg_temp.lines_json(p_q1 numeric, p_extra jsonb default null) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'l1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', p_q1),
    jsonb_build_object('id', (select v from ids where k = 'l2'), 'description', 'Help unload material')) || coalesce(p_extra, '[]'::jsonb)
$$;
grant execute on function pg_temp.lines_json(numeric, jsonb) to authenticated;
select pg_temp.save('r1', '2026-03-02', pg_temp.lines_json(35, jsonb_build_array(jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5))));
select is((select count(*)::int from dsr_progress_lines where id = (select v from ids where k = 'l1')), 1, 'L1 the line keeps its id across a save');
select is((select row(quantity, reported_quantity)::text from dsr_progress_lines where id = (select v from ids where k = 'l1')), '(35.000,36.000)', 'L1 the author changes the quantity and the reported quantity stays 36');
select is((select count(*)::int from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field = 'quantity' and party = 'author'), 1, 'L1 REQ-17 the change is recorded once, by the author');
select is((select trim_scale((old_value #>> '{}')::numeric)::text || '>' || trim_scale((new_value #>> '{}')::numeric)::text from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field = 'quantity'), '36>35', 'L1 it holds the earlier and the new value');
select is((select count(*)::int from dsr_line_changes where changed_by = '31840000-0000-0000-0000-0000000000a1' and changed_at is not null and report_id = (select v from ids where k = 'r1')), 1, 'L1 and the person and the time');
select pg_temp.save('r1', '2026-03-02', pg_temp.lines_json(34, jsonb_build_array(jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5))));
select is((select count(*)::int || ':' || max(new_value::text) from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field = 'quantity'), '1:34', 'L1 a second save in the same round updates the row');
select pg_temp.save('r1', '2026-03-02', pg_temp.lines_json(36, jsonb_build_array(jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5))));
select is((select count(*)::int from dsr_line_changes where line_id = (select v from ids where k = 'l1')), 0, 'L1 a return to the first quantity removes the row');
select is((select quantity from dsr_progress_lines where id = (select v from ids where k = 'l1')), 36.000, 'L1 the quantity is back at 36');
-- a new line of the author: no id, no history, no reported quantity before the next submit
select is((select row(count(*), min(reported_quantity), bool_and(reported_at is null))::text from dsr_progress_lines
            where report_id = (select v from ids where k = 'r1') and work_order_line_id = '31840000-0000-0000-0000-000000000602'), '(1,,t)', 'L1 a line the author adds has no reported quantity before it is submitted');
insert into ids select 'l3', pg_temp.line('r1', 3);
select is((select count(*)::int from dsr_line_changes where line_id = (select v from ids where k = 'l3')), 0, 'L1 and no history row');
-- the item, and a text field
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'l1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 36),
  jsonb_build_object('id', (select v from ids where k = 'l2'), 'description', 'Help unload pipes'),
  jsonb_build_object('id', (select v from ids where k = 'l3'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5)));
select is((select new_value->>'label' from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field = 'item'), 'L2 · Cable', 'L1 a changed item is recorded with its label');
select is((select (old_value #>> '{}') || '>' || (new_value #>> '{}') from dsr_line_changes where line_id = (select v from ids where k = 'l2') and field = 'description'),
  'Help unload material>Help unload pipes', 'L1 a changed description is recorded');
select pg_temp.save('r1', '2026-03-02', pg_temp.lines_json(35, jsonb_build_array(jsonb_build_object('id', (select v from ids where k = 'l3'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5))));
select is((select count(*)::int from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field = 'item'), 0, 'L1 putting the item back removes the row');

-- a save without ids, an unknown id
select is(pg_temp.refusal($$ select pg_temp.save('r1', '2026-03-02', jsonb_build_array(jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 5))) $$),
  '22023|DSR_LINE_IDS: send the line ids of the lines already submitted', 'L1 a save without line ids is refused when lines were submitted before');
select is(pg_temp.refusal($$ select pg_temp.save('r1', '2026-03-02', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'description', 'x'))) $$),
  '23503|DSR_LINE_UNKNOWN: progress line 1 is not a line of this report', 'L1 an id that is not a line of the report is refused');

-- ── 4. the author removes a submitted line and restores it ────────────────────────────────────────────────────────────────
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'l2'), 'description', 'Help unload material'),
  jsonb_build_object('id', (select v from ids where k = 'l3'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5)));
select is((select row(removed, quantity, reported_quantity, position)::text from dsr_progress_lines where id = (select v from ids where k = 'l1')), '(t,0.000,36.000,1)',
  'L1 REQ-12 a submitted line the author removes stays visible, in its place, with quantity 0 and its reported quantity');
select is((select count(*)::int from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field = 'removed' and party = 'author'), 1, 'L1 and the removal is recorded');
select is((select count(*)::int from dsr_progress_lines where report_id = (select v from ids where k = 'r1')), 3, 'L1 no line was deleted');
select pg_temp.save('r1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'l1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 96),
  jsonb_build_object('id', (select v from ids where k = 'l2'), 'description', 'Help unload material'),
  jsonb_build_object('id', (select v from ids where k = 'l3'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5)));
select is((select row(removed, quantity, reported_quantity)::text from dsr_progress_lines where id = (select v from ids where k = 'l1')), '(f,96.000,36.000)', 'L1 REQ-12 restored with 96: quantity 96, reported quantity still 36');
select is((select count(*)::int from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field in ('removed', 'restored')), 0, 'L1 a removal and a restore in one round cancel each other');
select is((select trim_scale((old_value #>> '{}')::numeric)::text || '>' || trim_scale((new_value #>> '{}')::numeric)::text from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field = 'quantity'), '36>96', 'L1 and the quantity change shows 36 to 96');

-- ── 5. resubmit, withdraw, resubmit: the reported quantity stays 36 ───────────────────────────────────────────────────────
select public.dsr_submit((select v from ids where k = 'r1'));
select is((select row(quantity, reported_quantity)::text from dsr_progress_lines where id = (select v from ids where k = 'l1')), '(96.000,36.000)', 'L1 REQ-12 after the resubmit the reported quantity is still 36');
select is((select row(reported_quantity, reported_at is not null)::text from dsr_progress_lines where id = (select v from ids where k = 'l3')), '(5.000,t)', 'L1 a line added after the return gets its own first quantity at the resubmit');
select public.dsr_withdraw((select v from ids where k = 'r1'));
select pg_temp.save('r1', '2026-03-02', pg_temp.lines_json(90, jsonb_build_array(jsonb_build_object('id', (select v from ids where k = 'l3'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5))));
select is((select count(*)::int from dsr_line_changes where line_id = (select v from ids where k = 'l1') and field = 'quantity'), 2, 'L1 a change after a withdraw is recorded, in a new round');
select public.dsr_submit((select v from ids where k = 'r1'));
select is((select row(quantity, reported_quantity)::text from dsr_progress_lines where id = (select v from ids where k = 'l1')), '(90.000,36.000)', 'L1 REQ-12 after the withdraw and a second resubmit the reported quantity is still 36');

-- ── 6. direct data requests ───────────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.refusal($$ update dsr_progress_lines set reported_quantity = 99 where id = (select v from ids where k = 'l1') $$),
  '42501|permission denied for table dsr_progress_lines', 'L1 a signed-in person has no write right on the lines');
select is(pg_temp.refusal($$ select frozen_amount from dsr_progress_lines limit 1 $$), '42501|permission denied for table dsr_progress_lines', 'L1 INV-4 the money columns stay out of the grant');
select is(pg_temp.refusal($$ select public.dsr_record_line_change((select v from ids where k = 'l1'), 'quantity', 'author', '1'::jsonb, '2'::jsonb) $$),
  '42501|permission denied for function dsr_record_line_change', 'L1 nobody calls the change writer directly');
select is(pg_temp.refusal($$ insert into dsr_line_changes (org_id, report_id, line_id, position, field, party, round) select org_id, report_id, id, position, 'quantity', 'author', 0 from dsr_progress_lines limit 1 $$),
  '42501|permission denied for table dsr_line_changes', 'L1 nobody writes the history table directly');
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a1');
select is(pg_temp.refusal($$ update dsr_progress_lines set reported_quantity = 99 where id = (select v from ids where k = 'l1') $$),
  '42501|DSR_REPORTED_KEPT: the quantity first reported on a line never changes', 'L1 a direct change of the reported quantity is refused');
select is(pg_temp.refusal($$ update dsr_progress_lines set reported_at = null where id = (select v from ids where k = 'l1') $$),
  '42501|DSR_REPORTED_KEPT: the quantity first reported on a line never changes', 'L1 the reported time cannot be cleared');
select is(pg_temp.refusal($$ update dsr_progress_lines set origin = 'checker' where id = (select v from ids where k = 'l1') $$),
  '42501|DSR_REPORTED_KEPT: the quantity first reported on a line never changes', 'L1 the origin of a line never changes');
select is((select reported_quantity from dsr_progress_lines where id = (select v from ids where k = 'l1')), 36.000, 'L1 and the reported quantity is still 36');

-- ── 7. money: no line without a contract item carries it ──────────────────────────────────────────────────────────────────
select is(pg_temp.refusal($$ update dsr_progress_lines set frozen_amount = 5 where id = (select v from ids where k = 'l2') $$),
  '23514|new row for relation "dsr_progress_lines" violates check constraint "dsr_progress_lines_no_money_without_item"', 'L1 money on a line without a contract item is refused by the table');
select is(pg_temp.refusal($$ insert into dsr_progress_lines (org_id, report_id, work_order_id, position, description, frozen_amount) values
    ('31840000-0000-0000-0000-00000000000a', (select v from ids where k = 'r1'), '31840000-0000-0000-0000-000000000401', 50, 'No item', 7) $$),
  '23514|new row for relation "dsr_progress_lines" violates check constraint "dsr_progress_lines_no_money_without_item"', 'L1 nor can a new line without an item start with money');
select is(pg_temp.refusal($$ insert into dsr_progress_lines (org_id, report_id, work_order_id, position) values
    ('31840000-0000-0000-0000-00000000000a', (select v from ids where k = 'r1'), '31840000-0000-0000-0000-000000000401', 51) $$),
  '23514|new row for relation "dsr_progress_lines" violates check constraint "dsr_progress_lines_item_or_description"', 'L1 a line has an item or a description');

-- a paper form photo and a loose quantity (what the check step will allow): validation refuses it and names the line
insert into storage.objects (bucket_id, name, owner) values
  ('site-report-photos', '31840000-0000-0000-0000-00000000000a/' || (select v from ids where k = 'r1') || '/31840000-0000-0000-0000-0000000006f1/form.jpg', '31840000-0000-0000-0000-0000000000a1');
insert into dsr_photos (org_id, report_id, kind, file_path) values
  ('31840000-0000-0000-0000-00000000000a', (select v from ids where k = 'r1'), 'paper_form',
   '31840000-0000-0000-0000-00000000000a/' || (select v from ids where k = 'r1') || '/31840000-0000-0000-0000-0000000006f1/form.jpg');
insert into dsr_progress_lines (id, org_id, report_id, work_order_id, position, description, quantity, unit) values
  ('31840000-0000-0000-0000-000000000899', '31840000-0000-0000-0000-00000000000a', (select v from ids where k = 'r1'), '31840000-0000-0000-0000-000000000401', 9, 'Loose quantity', 3, 'm');
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a2');
select is((select unrated_lines from public.dsr_validation_queue() where report_id = (select v from ids where k = 'r1')), 0, 'L1 the queue counts neither an activity line nor a line without an item as unrated');
select is(pg_temp.refusal($$ select public.dsr_validate((select v from ids where k = 'r1')) $$),
  '23514|DSR_LINE_NEEDS_ITEM: progress line 9 has a quantity and no contract item', 'L1 REQ-20 validation is refused when a line has a quantity and no contract item');
select is((select status from daily_site_reports where id = (select v from ids where k = 'r1')), 'submitted', 'L1 and the report stays submitted');
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a2');
delete from dsr_progress_lines where id = '31840000-0000-0000-0000-000000000899';
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a2');
select public.dsr_validate((select v from ids where k = 'r1'));
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a2');
select is((select row(frozen_amount, frozen_rate)::text from dsr_progress_lines where id = (select v from ids where k = 'l2')), '(0.00,)', 'L1 REQ-07 an activity line earns 0 and has no rate');
select is((select frozen_amount from dsr_progress_lines where id = (select v from ids where k = 'l1')), 900.00, 'L1 a validated item line earns its checked quantity times the rate');
select is((select sum(frozen_amount) from dsr_progress_lines where report_id = (select v from ids where k = 'r1')), 1000.00, 'L1 the report earns 90 x 10 + 5 x 20 and nothing more');
select is((select count(*)::int from dsr_progress_lines where report_id = (select v from ids where k = 'r1') and work_order_line_id is null and frozen_amount is distinct from 0), 0, 'L1 no line without an item carries money');
select is((select reported_quantity from dsr_progress_lines where id = (select v from ids where k = 'l1')), 36.000, 'L1 the reported quantity is still 36 after validation');

-- ── 8. a correction keeps the reported quantity ───────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a2');
insert into ids select 'c1', public.dsr_correct((select v from ids where k = 'r1'), 'The pipe quantity was wrong');
select is((select row(count(*), min(reported_quantity) filter (where work_order_line_id = '31840000-0000-0000-0000-000000000601'),
                      bool_and(reported_at is not null))::text from dsr_progress_lines where report_id = (select v from ids where k = 'c1')),
  '(3,36.000,t)', 'L1 REQ-12 the copied lines keep the first reported quantity and the first submit time');
select is((select description from dsr_progress_lines where report_id = (select v from ids where k = 'c1') and work_order_line_id is null), 'Help unload material', 'L1 the copy keeps the description');
select is((select count(*)::int from dsr_progress_lines a join dsr_progress_lines b on a.id = b.id where a.report_id = (select v from ids where k = 'r1') and b.report_id = (select v from ids where k = 'c1')), 0, 'L1 the copies are new lines');
insert into ids select 'k1', id from dsr_progress_lines where report_id = (select v from ids where k = 'c1') and work_order_line_id = '31840000-0000-0000-0000-000000000601';
insert into ids select 'k2', id from dsr_progress_lines where report_id = (select v from ids where k = 'c1') and work_order_line_id is null;
insert into ids select 'k3', id from dsr_progress_lines where report_id = (select v from ids where k = 'c1') and work_order_line_id = '31840000-0000-0000-0000-000000000602';
select pg_temp.save('c1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'k1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 80),
  jsonb_build_object('id', (select v from ids where k = 'k2'), 'description', 'Help unload material'),
  jsonb_build_object('id', (select v from ids where k = 'k3'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5)));
select is((select trim_scale((old_value #>> '{}')::numeric)::text || '>' || trim_scale((new_value #>> '{}')::numeric)::text from dsr_line_changes where line_id = (select v from ids where k = 'k1') and field = 'quantity'), '90>80', 'L1 an edit of a copied line is recorded against the validated value');
select is((select reported_quantity from dsr_progress_lines where id = (select v from ids where k = 'k1')), 36.000, 'L1 and its reported quantity is still 36');

-- ── 9. a line that a checker removed is locked for the author ────────────────────────────────────────────────────────────
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a1');
insert into ids select 'r3', pg_temp.save('r3', '2026-03-05', jsonb_build_array(
  jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
  jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5)));
select public.dsr_submit((select v from ids where k = 'r3'));
insert into ids select 'm1', pg_temp.line('r3', 1);
insert into ids select 'm2', pg_temp.line('r3', 2);
-- what the check will do (the check functions come with the next part): remove line 2 as a checker, then the validator returns the report
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a2');
update dsr_progress_lines set removed = true, quantity = 0 where id = (select v from ids where k = 'm2');
select public.dsr_record_line_change((select v from ids where k = 'm2'), 'removed', 'checker', '{"removed": false, "quantity": 5}', '{"removed": true, "quantity": 0}');
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a2');
select public.dsr_return((select v from ids where k = 'r3'), 'The cable was not laid');
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a1');
select lives_ok($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10))) $$,
  'L1 a save that leaves out the removed line is accepted');
select is((select row(removed, quantity)::text from dsr_progress_lines where id = (select v from ids where k = 'm2')), '(t,0.000)', 'L1 REQ-13 the removed line stays removed');
select lives_ok($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('id', (select v from ids where k = 'm2'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602'))) $$,
  'L1 the removed line sent with its stored values changes nothing');
select is(pg_temp.refusal($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('id', (select v from ids where k = 'm2'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5))) $$),
  '42501|DSR_LINE_LOCKED: progress line 2 was removed by the checker and cannot change', 'L1 the author cannot change a line that a checker removed');
select is(pg_temp.refusal($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm2'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'sub_stage', 'Stage A'))) $$),
  '42501|DSR_LINE_LOCKED: progress line 1 was removed by the checker and cannot change', 'L1 nor change any other value of it');
select is((select row(removed, quantity)::text from dsr_progress_lines where id = (select v from ids where k = 'm2')), '(t,0.000)', 'L1 and the line is still removed');
select lives_ok($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('description', 'A new line beside it'))) $$,
  'L1 the author may add a new line beside it');
select is((select count(*)::int from dsr_progress_lines where report_id = (select v from ids where k = 'r3')), 3, 'L1 the report now has the first line, the removed line and the new line');

-- ── 9b. line ids, and keys the payload leaves out ──────────────────────────────────────────────────────────────────────────
-- a report, a line and a work order of the other organisation
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a1');
insert into projects (id, org_id, name, status, currency) values ('31840000-0000-0000-0000-0000000000e1', '31840000-0000-0000-0000-00000000000b', 'LM Other Site', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31840000-0000-0000-0000-000000000411', '31840000-0000-0000-0000-00000000000b', '31840000-0000-0000-0000-0000000000e1', 'WO-O', 'Other', 'Issued', 100, 'exclusive', 0, 'IDR', '2026-03-01', '2026-03-31');
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id) values
  ('31840000-0000-0000-0000-000000000711', '31840000-0000-0000-0000-00000000000b', '31840000-0000-0000-0000-0000000000e1', '31840000-0000-0000-0000-000000000411', '2026-03-05', 'draft', '31840000-0000-0000-0000-0000000000b1');
insert into dsr_progress_lines (id, org_id, report_id, work_order_id, position, description) values
  ('31840000-0000-0000-0000-000000000811', '31840000-0000-0000-0000-00000000000b', '31840000-0000-0000-0000-000000000711', '31840000-0000-0000-0000-000000000411', 1, 'Other organisation line');
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a1');
select is(pg_temp.refusal($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('id', (select v from ids where k = 'l2'), 'description', 'Help unload material'))) $$),
  '23503|DSR_LINE_UNKNOWN: progress line 2 is not a line of this report', 'L1 a line id of another report is refused');
select is(pg_temp.refusal($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('id', '31840000-0000-0000-0000-000000000811', 'description', 'Other organisation line'))) $$),
  '23503|DSR_LINE_UNKNOWN: progress line 2 is not a line of this report', 'L1 a line id of another organisation is refused with the same answer');
select is(pg_temp.refusal($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 11))) $$),
  '22023|progress line 2 repeats a line id', 'L1 a line id repeated in one payload is refused');
select is((select count(*)::int from dsr_progress_lines where report_id = (select v from ids where k = 'r3')), 3, 'L1 and the refused saves changed nothing');
insert into ids select 'n1', pg_temp.line('r3', 3);
-- a stage set once, then the key left out, then sent as null
select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10, 'sub_stage', 'Stage A'),
  jsonb_build_object('id', (select v from ids where k = 'n1'), 'description', 'A new line beside it')));
select lives_ok($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 12),
  jsonb_build_object('id', (select v from ids where k = 'n1')))) $$, 'L1 a key the payload leaves out keeps the stored value: a line sent with its id alone is accepted');
select is((select row(sub_stage, quantity)::text from dsr_progress_lines where id = (select v from ids where k = 'm1')), '("Stage A",12.000)', 'L1 a key the payload leaves out keeps the stored value: the stage');
select is((select description from dsr_progress_lines where id = (select v from ids where k = 'n1')), 'A new line beside it', 'L1 a key the payload leaves out keeps the stored value: the description too');
select is((select count(*)::int from dsr_line_changes where line_id = (select v from ids where k = 'm1') and field = 'stage'), 1, 'L1 a missing key adds no history row beyond the first stage change');
select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 12, 'sub_stage', null),
  jsonb_build_object('id', (select v from ids where k = 'n1'))));
select is((select sub_stage is null from dsr_progress_lines where id = (select v from ids where k = 'm1')), true, 'L1 a key sent as null clears the stored value');
select is(pg_temp.refusal($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 12),
    jsonb_build_object('id', (select v from ids where k = 'n1'), 'description', null))) $$),
  '23514|progress line 2 needs a description or a contract item', 'L1 an activity line cleared to nothing is refused');

-- the keys of the line identity: an omitted contract item, crew and section keep their stored values
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a1');
insert into crews (id, org_id, code, name) values ('31840000-0000-0000-0000-000000000c01', '31840000-0000-0000-0000-00000000000a', 'LC1', 'LM Crew');
insert into work_order_sections (id, org_id, project_id, work_order_id, code, name) values
  ('31840000-0000-0000-0000-000000000d01', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000d1', '31840000-0000-0000-0000-000000000401', 'S1', 'LM Section');
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a1');
select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 12,
                     'crew_id', '31840000-0000-0000-0000-000000000c01', 'section_id', '31840000-0000-0000-0000-000000000d01'),
  jsonb_build_object('id', (select v from ids where k = 'n1'))));
select lives_ok($$ select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'm1'), 'quantity', 12),
    jsonb_build_object('id', (select v from ids where k = 'n1')))) $$,
  'L1 a key the payload leaves out keeps the stored value: a line sent with its id and quantity only is accepted');
select is((select row(work_order_line_id, crew_id, section_id)::text from dsr_progress_lines where id = (select v from ids where k = 'm1')),
  '(31840000-0000-0000-0000-000000000601,31840000-0000-0000-0000-000000000c01,31840000-0000-0000-0000-000000000d01)',
  'L1 a key the payload leaves out keeps the stored value: the contract item, the crew and the section');
select pg_temp.save('r3', '2026-03-05', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'm1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 12, 'crew_id', null, 'section_id', null),
  jsonb_build_object('id', (select v from ids where k = 'n1'))));
select is((select row(crew_id, section_id)::text from dsr_progress_lines where id = (select v from ids where k = 'm1')), '(,)', 'L1 a crew and a section sent as null are cleared');

-- ── 9c. a removed activity line restored in a later round, and the history holds no rate or amount ─────────────────────────
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a2');
select pg_temp.save('c1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'k1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 80),
  jsonb_build_object('id', (select v from ids where k = 'k3'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5)));
select is((select (new_value->'quantity') = 'null'::jsonb from dsr_line_changes where line_id = (select v from ids where k = 'k2') and field = 'removed'), true, 'L1 removing an activity line records an empty quantity');
select public.dsr_submit((select v from ids where k = 'c1'));
select public.dsr_withdraw((select v from ids where k = 'c1'));
select pg_temp.save('c1', '2026-03-02', jsonb_build_array(
  jsonb_build_object('id', (select v from ids where k = 'k1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 80),
  jsonb_build_object('id', (select v from ids where k = 'k2'), 'description', 'Help unload material'),
  jsonb_build_object('id', (select v from ids where k = 'k3'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5)));
select is((select (old_value->'quantity') = 'null'::jsonb and (new_value->'quantity') = 'null'::jsonb from dsr_line_changes where line_id = (select v from ids where k = 'k2') and field = 'restored'), true,
  'L1 restoring an activity line records an empty quantity, not 0');
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'dsr_line_changes' and column_name ~ 'rate|amount|price'), 0, 'L1 the history table has no rate or amount column');
select is((select count(*)::int from dsr_line_changes c, lateral (values (c.old_value), (c.new_value)) v(j), lateral jsonb_object_keys(case when jsonb_typeof(v.j) = 'object' then v.j else '{}'::jsonb end) k
            where k not in ('id', 'label', 'removed', 'quantity')), 0, 'L1 and no history value holds anything but ids, labels, the removed mark and the quantity');

-- ── 9d. a line the checker removed stays locked in the correction draft ───────────────────────────────────────────────────
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a1');
insert into ids select 'r4', pg_temp.save('r4', '2026-03-06', jsonb_build_array(
  jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
  jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5)));
select public.dsr_submit((select v from ids where k = 'r4'));
insert into ids select 'q2', pg_temp.line('r4', 2);
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a2');
update dsr_progress_lines set removed = true, quantity = 0 where id = (select v from ids where k = 'q2');
select public.dsr_record_line_change((select v from ids where k = 'q2'), 'removed', 'checker', '{"removed": false, "quantity": 5}', '{"removed": true, "quantity": 0}');
insert into storage.objects (bucket_id, name, owner) values
  ('site-report-photos', '31840000-0000-0000-0000-00000000000a/' || (select v from ids where k = 'r4') || '/31840000-0000-0000-0000-0000000006f4/form.jpg', '31840000-0000-0000-0000-0000000000a1');
insert into dsr_photos (org_id, report_id, kind, file_path) values
  ('31840000-0000-0000-0000-00000000000a', (select v from ids where k = 'r4'), 'paper_form',
   '31840000-0000-0000-0000-00000000000a/' || (select v from ids where k = 'r4') || '/31840000-0000-0000-0000-0000000006f4/form.jpg');
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a2');
select public.dsr_validate((select v from ids where k = 'r4'));
insert into ids select 'c4', public.dsr_correct((select v from ids where k = 'r4'), 'Another correction');
insert into ids select 'z1', pg_temp.line('c4', 1);
insert into ids select 'z2', pg_temp.line('c4', 2);
select is((select removed from dsr_progress_lines where id = (select v from ids where k = 'z2')), true, 'L1 the correction draft carries the removed line');
select is(pg_temp.refusal($$ select pg_temp.save('c4', '2026-03-06', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'z1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('id', (select v from ids where k = 'z2'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 5))) $$),
  '42501|DSR_LINE_LOCKED: progress line 2 was removed by the checker and cannot change', 'L1 a line the checker removed stays locked in the correction draft');   -- mut:dsr_correct_lock
select lives_ok($$ select pg_temp.save('c4', '2026-03-06', jsonb_build_array(
    jsonb_build_object('id', (select v from ids where k = 'z1'), 'work_order_line_id', '31840000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('id', (select v from ids where k = 'z2'), 'work_order_line_id', '31840000-0000-0000-0000-000000000602'),
    jsonb_build_object('work_order_line_id', '31840000-0000-0000-0000-000000000602', 'quantity', 6))) $$,
  'L1 the author adds a new line for the same item instead');

-- the scheduled report text counts the lines that are not removed: three reports hold eight lines, two of them removed
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a1');
select ok((select body from public.scheduled_report_content('daily_progress', '31840000-0000-0000-0000-00000000000a', '31840000-0000-0000-0000-0000000000a2', '2026-03-01', '2026-03-31', 'en', 'LM')
  ) like '%LM Site: 3 reports (2 validated), 6 progress lines%', 'L1 the scheduled report text does not count a removed line');   -- mut:dsr_scheduled_removed
select pg_temp.as_su('31840000-0000-0000-0000-0000000000a1');
create temp table want_history on commit drop as select count(*)::int as n from dsr_line_changes where org_id = '31840000-0000-0000-0000-00000000000a';
grant select on want_history to authenticated;
select pg_temp.as_user('31840000-0000-0000-0000-0000000000a1');
-- ── 10. who sees the history, and the other organisation ─────────────────────────────────────────────────────────────────
select is((select string_agg(field || ':' || party || ':' || round, ',' order by field) from dsr_line_changes where report_id = (select v from ids where k = 'r3')), 'quantity:author:1,removed:checker:1',
  'L1 the history of the third report is the author''s quantity change and the checker''s removal, both in round 1');
select is((select count(*)::int from dsr_line_changes), (select n from want_history), 'L1 a member of the organisation reads every history row of the organisation');
select pg_temp.as_user('31840000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from dsr_line_changes), 0, 'L1 a member of another organisation reads none of it');
select is((select count(*)::int from dsr_progress_lines where org_id = '31840000-0000-0000-0000-00000000000a'), 0, 'L1 nor the lines of the first organisation');

select * from finish();
rollback;
