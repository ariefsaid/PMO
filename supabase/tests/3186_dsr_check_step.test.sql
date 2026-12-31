-- 3186_dsr_check_step.test.sql. Migration under test: 3186_dsr_check_step.sql
-- (REQ-08 step on, REQ-12 after a return, REQ-13, REQ-14, REQ-15, REQ-16, REQ-18, REQ-19, REQ-20, REQ-21, REQ-23, REQ-43, INV-3, INV-6).
-- A sent report waits for its check while the step is on. A checker corrects lines and marks the report as checked. Nobody validates a report they entered,
-- checked or changed. The step is off until an Admin turns it on, and an organisation that changes no setting keeps today's flow.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:dsr_step_setting ............ 'C3 a sent report waits for its check while the step is on'
--   mut:dsr_submit_to_check ......... 'C3 a sent report waits for its check while the step is on'
--   mut:dsr_check_named_replace ..... 'C2 a named check role replaces the fixed rights'
--   mut:dsr_enter_named ............. 'C2 a named job role adds to the people who can enter'
--   mut:dsr_check_state ............. 'C5 a checker changes nothing in a draft, returned, checked or validated report'
--   mut:dsr_check_entered ........... 'C4 the author and everyone who saved the draft cannot check it'
--   mut:dsr_check_foreman ........... 'C4 the named foreman cannot check the report'
--   mut:dsr_check_stale ............. 'C3 a save from an older revision is refused'
--   mut:dsr_mark_stale .............. 'C3 a second save from an older revision is refused'
--   mut:dsr_check_line_report ....... 'C6 a line id of another report is refused'
--   mut:dsr_check_people ............ 'C3 the checker who saved a change is in checked_by_ids'
--   mut:dsr_check_reason ............ 'C3 a changed report is not marked as checked without a reason'
--   mut:dsr_check_item_needed ....... 'C6 a line with a quantity and no contract item is refused at the check and named'
--   mut:dsr_validate_checked_needed . 'C7 validation is refused while the step is on and nobody checked the report'
--   mut:dsr_validate_entered ........ 'C8 the person who saved the draft cannot validate the report'
--   mut:dsr_validate_checked ........ 'C8 the checker cannot validate the report'
--   mut:dsr_decide_parties .......... 'C8 the validator who returned the report to the check and then checked it cannot validate it'
--   mut:dsr_queue_parties ........... 'C8 the checked report is not in the checker''s validation queue'
--   mut:dsr_waiting_party_key ....... 'C8 a report the validator did not check is in their waiting list beside one they did, nor in their waiting list'
--   mut:dsr_return_parties .......... 'C9 a person who checked the report cannot return it as validator'
--   mut:dsr_return_to_check ......... 'C9 the validator's return goes back to the check and clears the checked mark'
--   mut:dsr_return_checker .......... 'C9 the checker's return sends the report to its author'
--   mut:dsr_save_enters ............. 'C10 a person who saved the draft cannot validate the report'
--   mut:dsr_people_grow ............. 'C11 the people of a report only grow'
--   mut:dsr_validator_apart ......... 'C11 a validator who entered the report is refused by the table'
--   mut:dsr_checker_apart ........... 'C11 a checker who entered the report is refused by the table'
--   mut:dsr_steps_admin ............. 'C1 only an Admin sets the steps'
--   mut:dsr_steps_valid ............. 'C1 a field job role and an unknown key are refused'
--   mut:dsr_steps_on ................ 'C1 naming job roles needs built-in roles'
--   mut:dsr_steps_nobody ............ 'C1 the step is refused when nobody could check'
--   mut:dsr_steps_move_off .......... 'C12 turning the step off moves the waiting reports to validation'
--   mut:dsr_steps_move_on ........... 'C12 turning the step on moves the reports that wait for validation to the check'
--   mut:dsr_count_waiting ........... 'C13 the count has a column for the reports that wait for their check'
--   mut:dsr_route_parties_pm ........ 'C16 the Project Manager who checked the report is not the approver, the Admin is'
--   mut:dsr_route_parties_admin ..... 'C16 with the Admin among the checkers the approvers are the people who hold the job role'
--   mut:dsr_route_parties_role ...... 'C16 when everyone with a validate right checked the report nobody can validate it'
--   mut:dsr_return_clears ........... 'C12 the person who checked the report saves the returned draft without an error from the table'
--   (the two sessions race of the setting is in 3186_dsr_check_step_race.test.sql: mut:dsr_submit_share, mut:dsr_return_share)
begin;
create extension if not exists pgtap;
select plan(158);

-- org A (built-in roles on): admin, exec, pm (manages P1), pm2 (manages P2), fin, eng (author), eng2, eng3, qs (quantity surveyor), fo (finance officer), light (foreman).
-- org B: one Admin. org C (built-in roles off): an Admin and an Engineer. org D: one Admin alone.
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31850000-0000-0000-0000-00000000000a', 'CK Org', 'IDR', 'UTC', true), ('31850000-0000-0000-0000-00000000000b', 'CK Other', 'IDR', 'UTC', true),
  ('31850000-0000-0000-0000-00000000000c', 'CK NoRoles', 'IDR', 'UTC', false), ('31850000-0000-0000-0000-00000000000d', 'CK Solo', 'IDR', 'UTC', false),
  ('31850000-0000-0000-0000-00000000000e', 'CK Disabled', 'IDR', 'UTC', true), ('31850000-0000-0000-0000-00000000000f', 'CK NoProject', 'IDR', 'UTC', true),
  ('31850000-0000-0000-0000-000000000010', 'CK Route', 'IDR', 'UTC', true);
create temp table u (k text primary key, id uuid not null) on commit drop;
grant select on u to authenticated;
insert into u values
  ('admin', '31850000-0000-0000-0000-0000000000a1'), ('exec', '31850000-0000-0000-0000-0000000000a2'), ('pm', '31850000-0000-0000-0000-0000000000a3'),
  ('pm2', '31850000-0000-0000-0000-0000000000a4'), ('fin', '31850000-0000-0000-0000-0000000000a5'), ('eng', '31850000-0000-0000-0000-0000000000a6'),
  ('eng2', '31850000-0000-0000-0000-0000000000a7'), ('eng3', '31850000-0000-0000-0000-0000000000a8'), ('qs', '31850000-0000-0000-0000-0000000000a9'),
  ('fo', '31850000-0000-0000-0000-0000000000aa'), ('light', '31850000-0000-0000-0000-0000000000ab'), ('other', '31850000-0000-0000-0000-0000000000b1'),
  ('cadmin', '31850000-0000-0000-0000-0000000000c1'), ('ceng', '31850000-0000-0000-0000-0000000000c2'), ('dadmin', '31850000-0000-0000-0000-0000000000d1'),
  ('deng', '31850000-0000-0000-0000-0000000000d2'), ('eadmin', '31850000-0000-0000-0000-0000000000e1'), ('eeng', '31850000-0000-0000-0000-0000000000e2'),
  ('fadmin', '31850000-0000-0000-0000-0000000000f1'), ('fpm', '31850000-0000-0000-0000-0000000000f2'), ('radm', '31850000-0000-0000-0000-0000000001a1'),
  ('rpm', '31850000-0000-0000-0000-0000000001a2'), ('re', '31850000-0000-0000-0000-0000000001a3'), ('rqs', '31850000-0000-0000-0000-0000000001a4');
insert into auth.users (id, email) select id, 'ck-' || k || '@example.com' from u;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31850000-0000-0000-0000-0000000000a1', '31850000-0000-0000-0000-00000000000a', 'CK Admin', 'ck-admin@example.com', 'Admin', 'active', null),
  ('31850000-0000-0000-0000-0000000000a2', '31850000-0000-0000-0000-00000000000a', 'CK Exec', 'ck-exec@example.com', 'Executive', 'active', null),
  ('31850000-0000-0000-0000-0000000000a3', '31850000-0000-0000-0000-00000000000a', 'CK PM', 'ck-pm@example.com', 'Project Manager', 'active', null),
  ('31850000-0000-0000-0000-0000000000a4', '31850000-0000-0000-0000-00000000000a', 'CK PM Two', 'ck-pm2@example.com', 'Project Manager', 'active', null),
  ('31850000-0000-0000-0000-0000000000a5', '31850000-0000-0000-0000-00000000000a', 'CK Finance', 'ck-fin@example.com', 'Finance', 'active', null),
  ('31850000-0000-0000-0000-0000000000a6', '31850000-0000-0000-0000-00000000000a', 'CK Eng', 'ck-eng@example.com', 'Engineer', 'active', null),
  ('31850000-0000-0000-0000-0000000000a7', '31850000-0000-0000-0000-00000000000a', 'CK Eng Two', 'ck-eng2@example.com', 'Engineer', 'active', null),
  ('31850000-0000-0000-0000-0000000000a8', '31850000-0000-0000-0000-00000000000a', 'CK Eng Three', 'ck-eng3@example.com', 'Engineer', 'active', null),
  ('31850000-0000-0000-0000-0000000000a9', '31850000-0000-0000-0000-00000000000a', 'CK QS', 'ck-qs@example.com', 'Engineer', 'active', 'quantity_surveyor'),
  ('31850000-0000-0000-0000-0000000000aa', '31850000-0000-0000-0000-00000000000a', 'CK Finance Officer', 'ck-fo@example.com', 'Finance', 'active', 'finance_officer'),
  ('31850000-0000-0000-0000-0000000000ab', '31850000-0000-0000-0000-00000000000a', 'CK Light', 'ck-light@example.com', 'Engineer', 'active', 'foreman'),
  ('31850000-0000-0000-0000-0000000000b1', '31850000-0000-0000-0000-00000000000b', 'CK Other Admin', 'ck-other@example.com', 'Admin', 'active', null),
  ('31850000-0000-0000-0000-0000000000c1', '31850000-0000-0000-0000-00000000000c', 'CK C Admin', 'ck-cadmin@example.com', 'Admin', 'active', null),
  ('31850000-0000-0000-0000-0000000000c2', '31850000-0000-0000-0000-00000000000c', 'CK C Eng', 'ck-ceng@example.com', 'Engineer', 'active', null),
  ('31850000-0000-0000-0000-0000000000d1', '31850000-0000-0000-0000-00000000000d', 'CK D Admin', 'ck-dadmin@example.com', 'Admin', 'active', null),
  ('31850000-0000-0000-0000-0000000000e1', '31850000-0000-0000-0000-00000000000e', 'CK E Admin', 'ck-eadmin@example.com', 'Admin', 'active', null),
  ('31850000-0000-0000-0000-0000000000e2', '31850000-0000-0000-0000-00000000000e', 'CK E Eng', 'ck-eeng@example.com', 'Engineer', 'disabled', null),
  ('31850000-0000-0000-0000-0000000000f1', '31850000-0000-0000-0000-00000000000f', 'CK F Admin', 'ck-fadmin@example.com', 'Admin', 'active', null),
  ('31850000-0000-0000-0000-0000000000f2', '31850000-0000-0000-0000-00000000000f', 'CK F PM', 'ck-fpm@example.com', 'Project Manager', 'active', null),
  ('31850000-0000-0000-0000-0000000001a1', '31850000-0000-0000-0000-000000000010', 'CK R Admin', 'ck-radm@example.com', 'Admin', 'active', null),
  ('31850000-0000-0000-0000-0000000001a2', '31850000-0000-0000-0000-000000000010', 'CK R PM', 'ck-rpm@example.com', 'Project Manager', 'active', null),
  ('31850000-0000-0000-0000-0000000001a3', '31850000-0000-0000-0000-000000000010', 'CK R Eng', 'ck-re@example.com', 'Engineer', 'active', null),
  ('31850000-0000-0000-0000-0000000001a4', '31850000-0000-0000-0000-000000000010', 'CK R QS', 'ck-rqs@example.com', 'Engineer', 'active', 'quantity_surveyor');
insert into people (id, org_id, kind, name, profile_id) values
  ('31850000-0000-0000-0000-0000000000f1', '31850000-0000-0000-0000-00000000000a', 'own', 'CK Foreman PM', '31850000-0000-0000-0000-0000000000a3'),
  ('31850000-0000-0000-0000-0000000000f2', '31850000-0000-0000-0000-00000000000a', 'own', 'CK Foreman Eng Three', '31850000-0000-0000-0000-0000000000a8');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('31850000-0000-0000-0000-0000000000e1', '31850000-0000-0000-0000-00000000000a', 'CK Site', 'Ongoing Project', 'IDR', '31850000-0000-0000-0000-0000000000a3'),
  ('31850000-0000-0000-0000-0000000000e2', '31850000-0000-0000-0000-00000000000a', 'CK Site Two', 'Ongoing Project', 'IDR', '31850000-0000-0000-0000-0000000000a4'),
  ('31850000-0000-0000-0000-0000000000e3', '31850000-0000-0000-0000-00000000000c', 'CK C Site', 'Ongoing Project', 'IDR', null),
  ('31850000-0000-0000-0000-0000000000e4', '31850000-0000-0000-0000-000000000010', 'CK R Site', 'Ongoing Project', 'IDR', '31850000-0000-0000-0000-0000000001a2');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000e1', 'WO-K', 'Check', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-03-01', '2026-03-31');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31850000-0000-0000-0000-000000000501', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000e1', 'K1', 'Pipe', 'm', 1000, 10),
  ('31850000-0000-0000-0000-000000000502', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-0000000000e1', 'K2', 'Cable', 'm', 1000, 20);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31850000-0000-0000-0000-000000000601', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-000000000501', 500),
  ('31850000-0000-0000-0000-000000000602', '31850000-0000-0000-0000-00000000000a', '31850000-0000-0000-0000-000000000401', '31850000-0000-0000-0000-000000000502', 500);

insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31850000-0000-0000-0000-000000000411', '31850000-0000-0000-0000-000000000010', '31850000-0000-0000-0000-0000000000e4', 'WO-R', 'Route', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-03-01', '2026-03-31');
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
create temp table revs (k text primary key, v timestamptz) on commit drop;
grant all on revs to authenticated;
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from u where k = p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- 'ok', or the refusal code before the colon (the whole message when it has no code)
create function pg_temp.err(p_k text, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_k);
  execute p_sql;
  reset role;
  return 'ok';
exception when others then
  reset role;
  return case when split_part(sqlerrm, ':', 1) ~ '^[A-Z][A-Z0-9_]+$' then split_part(sqlerrm, ':', 1) else sqlerrm end;
end $$;
-- the whole message of a refusal
create function pg_temp.msg(p_k text, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_k);
  execute p_sql;
  reset role;
  return 'ok';
exception when others then
  reset role;
  return sqlerrm;
end $$;
create function pg_temp.val(p_k text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_k);
  execute p_sql into v;
  reset role;
  return coalesce(v, '<null>');
exception when others then
  reset role;
  return 'error ' || sqlerrm;
end $$;
-- run a statement that returns one uuid as a person and keep it under a name
create function pg_temp.mk(p_k text, p_key text, p_sql text) returns void language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.as_user(p_k);
  execute p_sql into v;
  reset role;
  insert into ids values (p_key, v) on conflict (k) do update set v = excluded.v;
end $$;
create function pg_temp.rev(p_key text) returns timestamptz language sql stable as $$
  select updated_at from daily_site_reports where id = (select v from ids where k = $1)
$$;
create function pg_temp.keep_rev(p_key text) returns void language sql as $$
  insert into revs values ($1, pg_temp.rev($1)) on conflict (k) do update set v = excluded.v
$$;
create function pg_temp.line(p_key text, p_pos int) returns uuid language sql stable as $$
  select id from dsr_progress_lines where report_id = (select v from ids where k = $1) order by position offset $2 - 1 limit 1
$$;
-- the lines of a report as a save payload: every line with its id, item, quantity and description (a removed line is left out), the quantity of line 1 replaced when given
create function pg_temp.lines(p_key text, p_qty1 numeric default null) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', l.id, 'work_order_line_id', l.work_order_line_id,
           'quantity', case when l.position = 1 and $2 is not null then $2 else l.quantity end, 'unit', l.unit, 'description', l.description)) order by l.position), '[]'::jsonb)
    from dsr_progress_lines l where l.report_id = (select v from ids where k = $1) and not l.removed
$$;
-- save a draft as the signed-in person: the revision is read from the report
create function pg_temp.draft(p_key text, p_date text, p_progress jsonb, p_extra jsonb default '{}'::jsonb) returns uuid language plpgsql as $$
declare v_id uuid := (select v from ids where k = p_key); v_rev timestamptz;
begin
  if v_id is not null then select updated_at into v_rev from daily_site_reports where id = v_id; end if;
  return public.dsr_save_draft(jsonb_build_object('work_order_id', '31850000-0000-0000-0000-000000000401', 'work_date', p_date, 'progress', p_progress) || p_extra
    || case when v_id is null then '{}'::jsonb else jsonb_build_object('id', v_id, 'expected_revision', v_rev) end);
end $$;
create function pg_temp.save_check(p_key text, p_lines jsonb) returns timestamptz language sql as $$
  select public.dsr_save_check((select v from ids where k = $1), pg_temp.rev($1), $2)
$$;
create function pg_temp.mark(p_key text, p_reason text default null) returns void language sql as $$
  select public.dsr_mark_checked((select v from ids where k = $1), pg_temp.rev($1), $2)
$$;
grant execute on function pg_temp.as_user(text), pg_temp.err(text, text), pg_temp.msg(text, text), pg_temp.val(text, text), pg_temp.mk(text, text, text),
  pg_temp.rev(text), pg_temp.keep_rev(text), pg_temp.line(text, int), pg_temp.lines(text, numeric), pg_temp.draft(text, text, jsonb, jsonb),
  pg_temp.save_check(text, jsonb), pg_temp.mark(text, text) to authenticated;
create function pg_temp.raw(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
-- a paper form photo, as the owner of the table
create function pg_temp.photo(p_key text) returns void language plpgsql as $$
declare v_r uuid := (select v from ids where k = p_key); v_org uuid; v_path text;
begin
  select org_id into v_org from daily_site_reports where id = v_r;
  v_path := v_org::text || '/' || v_r::text || '/' || gen_random_uuid()::text || '/form.jpg';
  insert into storage.objects (bucket_id, name, owner) values ('site-report-photos', v_path, (select id from u where k = 'eng'));
  insert into dsr_photos (org_id, report_id, kind, file_path) values (v_org, v_r, 'paper_form', v_path);
end $$;
create function pg_temp.status(p_key text) returns text language sql stable as $$ select status from daily_site_reports where id = (select v from ids where k = $1) $$;
create function pg_temp.events(p_key text) returns text language sql stable as $$
  select string_agg(action, ',' order by at, id) from dsr_events where report_id = (select v from ids where k = $1) $$;
create function pg_temp.sum_for(p_sql text) returns text language plpgsql as $$
declare v text; begin execute p_sql into v; return v; end $$;
-- one entry for each person: the answer of a statement for them, in a fixed order
create function pg_temp.each(p_keys text[], p_sql text) returns text language plpgsql as $$
declare k text; out text := '';
begin
  foreach k in array p_keys loop out := out || case when out = '' then '' else ',' end || k || '=' || pg_temp.err(k, p_sql); end loop;
  return out;
end $$;
create function pg_temp.each_val(p_keys text[], p_sql text) returns text language plpgsql as $$
declare k text; out text := '';
begin
  foreach k in array p_keys loop out := out || case when out = '' then '' else ',' end || k || '=' || pg_temp.val(k, p_sql); end loop;
  return out;
end $$;

-- ── C1. who sets the steps, and what they may set (REQ-14, REQ-23) ───────────────────────────────────────────────────────
select is(pg_temp.val('eng', $$ select (public.get_daily_report_steps())::text $$)::jsonb,
  '{"check_step": false, "enter_roles": [], "check_roles": [], "validate_roles": [], "checker_sees_revenue": false, "built_in_roles_enabled": true}'::jsonb,
  'C1 an organisation that changes no setting has the step off and no named roles');
select is(pg_temp.each(array['exec', 'pm', 'pm2', 'fin', 'eng', 'qs', 'fo'], $$ select public.set_daily_report_steps(true, '{}', '{}', false) $$),
  'exec=DSR_STEPS_ADMIN,pm=DSR_STEPS_ADMIN,pm2=DSR_STEPS_ADMIN,fin=DSR_STEPS_ADMIN,eng=DSR_STEPS_ADMIN,qs=DSR_STEPS_ADMIN,fo=DSR_STEPS_ADMIN',
  'C1 only an Admin sets the steps');
select is(pg_temp.err('light', $$ select public.set_daily_report_steps(true, '{}', '{}', false) $$), 'LIGHT_ACCOUNT', 'C1 a field account sets nothing and reads nothing');
select is(pg_temp.err('light', $$ select public.get_daily_report_steps() $$), 'LIGHT_ACCOUNT', 'C1 a field account does not read the settings');
select is(pg_temp.err('other', $$ select public.get_daily_report_steps() $$), 'ok', 'C1 a member of another organisation reads its own settings');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(false, array['foreman'], '{}', false) $$), 'DSR_STEPS_INVALID',
  'C1 a field job role and an unknown key are refused (a field role)');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(false, '{}', array['no_such_role'], false) $$), 'DSR_STEPS_INVALID', 'C1 a field job role and an unknown key are refused (an unknown key)');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(false, array[null]::text[], '{}', false) $$), 'DSR_STEPS_INVALID', 'C1 an empty key is refused');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(null, '{}', '{}', false) $$), 'DSR_STEPS_INVALID', 'C1 a missing step value is refused');
select is(pg_temp.err('cadmin', $$ select public.set_daily_report_steps(false, array['finance_officer'], '{}', false) $$), 'DSR_STEPS_ROLE_OFF', 'C1 naming job roles needs built-in roles');
select is(pg_temp.err('cadmin', $$ select public.set_daily_report_steps(true, '{}', '{}', false) $$), 'ok', 'C1 the step works with built-in roles off');
select is(pg_temp.err('dadmin', $$ select public.set_daily_report_steps(true, '{}', '{}', false) $$), 'DSR_CHECK_NOBODY', 'C1 the step is refused when nobody could check');
select is((select daily_report_check_step from organizations where id = '31850000-0000-0000-0000-00000000000d'), false, 'C1 a refused step leaves the setting off');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31850000-0000-0000-0000-0000000000d2', '31850000-0000-0000-0000-00000000000d', 'CK D Eng', 'ck-deng@example.com', 'Engineer', 'active');
select is(pg_temp.err('dadmin', $$ select public.set_daily_report_steps(true, '{}', '{}', false) $$), 'ok', 'C1 a second person who can check lets the step turn on');
select is(pg_temp.err('admin', $$ update public.organizations set daily_report_check_step = true where id = auth_org_id() $$), 'permission denied for table organizations',
  'C1 nobody writes the setting directly');

-- ── C2. the enter right and the check right, over every role ──────────────────────────────────────────────────────────────
select is(pg_temp.each_val(array['admin', 'eng', 'eng2', 'exec', 'fin', 'fo', 'pm', 'pm2', 'qs'], $$ select public.dsr_may_enter('31850000-0000-0000-0000-0000000000e1') $$),
  'admin=true,eng=true,eng2=true,exec=false,fin=false,fo=false,pm=true,pm2=false,qs=true', 'C2 with no role named, entering is as it was before');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(false, array['finance_officer', 'quantity_surveyor', 'finance_officer'], '{}', false) $$), 'ok',
  'C2 an Admin names job roles that enter');
select is(pg_temp.val('eng', $$ select (public.get_daily_report_steps()->'enter_roles')::text $$), '["finance_officer", "quantity_surveyor"]', 'C2 the named roles are kept once and in order');
select is(pg_temp.each_val(array['admin', 'eng', 'eng2', 'exec', 'fin', 'fo', 'pm', 'pm2', 'qs'], $$ select public.dsr_may_enter('31850000-0000-0000-0000-0000000000e1') $$),
  'admin=true,eng=true,eng2=true,exec=false,fin=false,fo=true,pm=true,pm2=false,qs=true', 'C2 a named job role adds to the people who can enter');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(true, '{}', '{}', false) $$), 'ok', 'C2 the Admin clears the named roles and turns the step on');
select is(pg_temp.each_val(array['admin', 'eng', 'eng2', 'exec', 'fin', 'fo', 'pm', 'pm2', 'qs'], $$ select public.dsr_may_enter('31850000-0000-0000-0000-0000000000e1') $$),
  'admin=true,eng=true,eng2=true,exec=false,fin=false,fo=false,pm=true,pm2=false,qs=true', 'C2 clearing the list gives back the rights as they were');

-- dsr_check_possible: somebody holds the check right beside a different person who can enter (REQ-14)
select is(public.dsr_check_possible('31850000-0000-0000-0000-00000000000e'), false, 'C2 a disabled person does not count: an Admin and a disabled Engineer leave nobody to check');
update organizations set daily_report_check_roles = array['quantity_surveyor'] where id = '31850000-0000-0000-0000-00000000000e';
select is(public.dsr_check_possible('31850000-0000-0000-0000-00000000000e'), false, 'C2 named check roles nobody holds leave the Admin alone, so nobody else can enter');
update profiles set status = 'active' where id = '31850000-0000-0000-0000-0000000000e2';
select is(public.dsr_check_possible('31850000-0000-0000-0000-00000000000e'), true, 'C2 named check roles nobody holds still leave the Admin to check what an active Engineer entered');
select is(public.dsr_check_possible('31850000-0000-0000-0000-00000000000f'), false, 'C2 a Project Manager without a project cannot enter and cannot check');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('31850000-0000-0000-0000-0000000000e5', '31850000-0000-0000-0000-00000000000f', 'CK F Site', 'Ongoing Project', 'IDR', '31850000-0000-0000-0000-0000000000f2');
select is(public.dsr_check_possible('31850000-0000-0000-0000-00000000000f'), true, 'C2 a Project Manager with a project can enter beside the Admin who checks');
-- a report waits for its check: every role tries to save at the check
select pg_temp.mk('eng', 'mx', $$ select pg_temp.draft('mx', '2026-03-02', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 36))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'mx')); reset role;
select is(pg_temp.status('mx'), 'waiting_check', 'C3 a sent report waits for its check while the step is on');
select is(pg_temp.each(array['admin', 'exec', 'pm', 'pm2', 'fin', 'eng', 'eng2', 'qs', 'fo', 'light'], $$ select pg_temp.save_check('mx', '[]'::jsonb) $$),
  'admin=ok,exec=DSR_CHECK_ROLE,pm=ok,pm2=DSR_CHECK_ROLE,fin=DSR_CHECK_ROLE,eng=DSR_CHECK_ENTERED,eng2=ok,qs=ok,fo=DSR_CHECK_ROLE,light=LIGHT_ACCOUNT',
  'C2 with no role named, Admin, the Engineer level and the project''s own Project Manager may check');
select is(pg_temp.err('other', $$ select pg_temp.save_check('mx', '[]'::jsonb) $$), 'report not found', 'C2 a person of another organisation finds no report');
select pg_temp.as_user('admin'); select public.set_daily_report_steps(true, '{}', array['quantity_surveyor'], false); reset role;
select is(pg_temp.each(array['admin', 'exec', 'pm', 'pm2', 'fin', 'eng', 'eng2', 'qs', 'fo', 'light'], $$ select pg_temp.save_check('mx', '[]'::jsonb) $$),
  'admin=ok,exec=DSR_CHECK_ROLE,pm=DSR_CHECK_ROLE,pm2=DSR_CHECK_ROLE,fin=DSR_CHECK_ROLE,eng=DSR_CHECK_ROLE,eng2=DSR_CHECK_ROLE,qs=ok,fo=DSR_CHECK_ROLE,light=LIGHT_ACCOUNT',
  'C2 a named check role replaces the fixed rights, and Admin stays');
select pg_temp.as_user('admin'); select public.set_daily_report_steps(true, '{}', '{}', false); reset role;

-- ── C3. the check: correct, give a reason, mark as checked (REQ-12, REQ-15, REQ-16, REQ-17, REQ-18) ───────────────────────
select pg_temp.mk('eng', 'on1', $$ select pg_temp.draft('on1', '2026-03-03', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 36))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'on1')); reset role;
select is(pg_temp.status('on1'), 'waiting_check', 'C3 a sent report waits for its check while the step is on');
select is((select reported_quantity::text from dsr_progress_lines where id = pg_temp.line('on1', 1)), '36.000', 'C3 the first quantity is the reported quantity');
select is(pg_temp.err('admin', $$ select public.dsr_validate((select v from ids where k = 'on1')) $$), 'only a submitted report can be validated',
  'C3 a report that waits for its check is not validated');
select is(pg_temp.val('admin', $$ select count(*)::text from public.dsr_validation_queue() where report_id = (select v from ids where k = 'on1') $$), '0',
  'C3 and is not in the validator''s queue');
select pg_temp.keep_rev('on1');
select is(pg_temp.err('eng2', $$ select pg_temp.save_check('on1', jsonb_build_array(jsonb_build_object('id', pg_temp.line('on1', 1), 'quantity', 34))) $$), 'ok',
  'C3 the checker corrects the quantity');
select is((select row(quantity, reported_quantity)::text from dsr_progress_lines where id = pg_temp.line('on1', 1)), '(34.000,36.000)', 'C3 the checked quantity is 34 and the reported quantity stays 36');
select is((select checked_by_ids = array['31850000-0000-0000-0000-0000000000a7'::uuid] from daily_site_reports where id = (select v from ids where k = 'on1')), true,
  'C3 the checker who saved a change is in checked_by_ids');
select is((select row(c.party, c.field, (c.old_value#>>'{}')::numeric::int, (c.new_value#>>'{}')::numeric::int, c.changed_by)::text from dsr_line_changes c where c.line_id = pg_temp.line('on1', 1)),
  '(checker,quantity,36,34,31850000-0000-0000-0000-0000000000a7)', 'C3 the history holds the earlier value, the new value and the person');
select is(pg_temp.err('eng2', $$ select public.dsr_mark_checked((select v from ids where k = 'on1'), (select v from revs where k = 'on1')) $$), 'DSR_STALE',
  'C3 a second save from an older revision is refused');
select is(pg_temp.err('eng2', $$ select pg_temp.mark('on1') $$), 'DSR_CHECK_REASON', 'C3 a changed report is not marked as checked without a reason');
select is(pg_temp.status('on1'), 'waiting_check', 'C3 the report still waits for its check');
select is(pg_temp.err('eng2', $$ select pg_temp.mark('on1', 'Measured on site') $$), 'ok', 'C3 the checker marks the report as checked with one reason');
select is(pg_temp.status('on1'), 'submitted', 'C3 a checked report waits for validation');
select is((select row(checked_by, checked_at is not null)::text from daily_site_reports where id = (select v from ids where k = 'on1')), '(31850000-0000-0000-0000-0000000000a7,t)', 'C3 the report names its checker');
select is(pg_temp.events('on1'), 'created,submitted,checked', 'C3 the history holds the check');
select is((select reason from dsr_events where report_id = (select v from ids where k = 'on1') and action = 'checked'), 'Measured on site', 'C3 the check keeps its reason');
select is(pg_temp.val('admin', $$ select count(*)::text from public.dsr_validation_queue() where report_id = (select v from ids where k = 'on1') $$), '1', 'C3 a checked report is in the validator''s queue');

-- ── C8. nobody validates a report they entered, checked or changed (INV-3) ───────────────────────────────────────────────
select is(pg_temp.err('eng2', $$ select public.dsr_validate((select v from ids where k = 'on1')) $$), 'DSR_VALIDATE_CHECKED', 'C8 the checker cannot validate the report');
select is(pg_temp.err('eng', $$ select public.dsr_validate((select v from ids where k = 'on1')) $$), 'the author of a report cannot validate it', 'C8 nor can its author');
select pg_temp.photo('on1');
select is(pg_temp.err('admin', $$ select public.dsr_validate((select v from ids where k = 'on1')) $$), 'ok', 'C8 a person who did neither validates it');
select is((select row(quantity, reported_quantity)::text from dsr_progress_lines where id = pg_temp.line('on1', 1)), '(34.000,36.000)', 'C8 validation keeps the checked quantity and the reported quantity');

-- a second checker finishes the check: both checkers are refused as validators
select pg_temp.mk('eng', 'on2', $$ select pg_temp.draft('on2', '2026-03-04', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 36))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'on2')); reset role;
select pg_temp.as_user('eng2'); select pg_temp.save_check('on2', jsonb_build_array(jsonb_build_object('id', pg_temp.line('on2', 1), 'quantity', 30))); reset role;
select is(pg_temp.err('eng3', $$ select pg_temp.mark('on2', 'Second look') $$), 'ok', 'C3 a second checker finishes the check');
select is((select checked_by_ids @> array['31850000-0000-0000-0000-0000000000a7'::uuid, '31850000-0000-0000-0000-0000000000a8'::uuid] from daily_site_reports where id = (select v from ids where k = 'on2')), true,
  'C3 both checkers are in checked_by_ids');
select pg_temp.photo('on2');
select is(pg_temp.each(array['eng2', 'eng3', 'eng', 'pm', 'admin'], $$ select public.dsr_validate((select v from ids where k = 'on2')) $$),
  'eng2=DSR_VALIDATE_CHECKED,eng3=DSR_VALIDATE_CHECKED,eng=the author of a report cannot validate it,pm=ok,admin=only a submitted report can be validated',
  'C8 neither checker validates, and a third person does');

-- ── C9. return by the validator and by the checker (REQ-21), and a new check (REQ-15) ─────────────────────────────────────
select pg_temp.mk('eng', 'on3', $$ select pg_temp.draft('on3', '2026-03-05', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 36))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'on3')); reset role;
select pg_temp.keep_rev('on3');
select pg_temp.as_user('eng2'); select pg_temp.save_check('on3', jsonb_build_array(jsonb_build_object('id', pg_temp.line('on3', 1), 'quantity', 33))); reset role;
select is(pg_temp.err('eng2', $$ select public.dsr_save_check((select v from ids where k = 'on3'), (select v from revs where k = 'on3'), '[]'::jsonb) $$), 'DSR_STALE',
  'C3 a save from an older revision is refused');
select pg_temp.as_user('eng2'); select pg_temp.mark('on3', 'Recount'); reset role;
select is(pg_temp.err('eng2', $$ select public.dsr_return((select v from ids where k = 'on3'), 'Not mine to return') $$), 'you cannot return this report',
  'C9 a person who checked the report cannot return it as validator');
select is(pg_temp.err('admin', $$ select public.dsr_return((select v from ids where k = 'on3'), 'Measure again') $$), 'ok', 'C9 the validator returns the report');
select is(pg_temp.status('on3'), 'waiting_check', 'C9 the validator''s return goes back to the check and clears the checked mark');
select is((select row(checked_by, checked_at, returned_reason)::text from daily_site_reports where id = (select v from ids where k = 'on3')), '(,,"Measure again")', 'C9 the checked mark is clear and the reason stays');
select is(pg_temp.events('on3'), 'created,submitted,checked,returned_to_check', 'C9 the history holds the return to the check');
select is(pg_temp.err('admin', $$ select public.dsr_validate((select v from ids where k = 'on3')) $$), 'only a submitted report can be validated', 'C7 a report that waits for its check is not validated');
select is(pg_temp.err('admin', $$ select pg_temp.mark('on3') $$), 'ok', 'C9 the validator who returned the report may check it, with no change and no reason');
select is(pg_temp.err('admin', $$ select public.dsr_validate((select v from ids where k = 'on3')) $$), 'DSR_VALIDATE_CHECKED',
  'C8 the validator who returned the report to the check and then checked it cannot validate it');
select is(pg_temp.val('admin', $$ select count(*)::text from public.dsr_validation_queue() where report_id = (select v from ids where k = 'on3') $$), '0',
  'C8 the checked report is not in the checker''s validation queue');
select is(pg_temp.val('admin', $$ select count(*)::text from public.my_waiting_decisions() where record_id = (select v from ids where k = 'on3') $$), '0', 'C8 nor in their waiting list');
-- a second sent report by the same author, which the validator did not check: the two reports share project, work order, author and foreman
select pg_temp.mk('eng', 'pty', $$ select pg_temp.draft('pty', '2026-03-19', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 4))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'pty')); reset role;
select pg_temp.as_user('eng2'); select pg_temp.mark('pty'); reset role;
select is(pg_temp.val('admin', $$ select count(*)::text from public.my_waiting_decisions() where record_id in ((select v from ids where k = 'pty'), (select v from ids where k = 'on3')) $$), '1',
  'C8 a report the validator did not check is in their waiting list beside one they did, nor in their waiting list');
select is(pg_temp.val('pm', $$ select count(*)::text from public.dsr_validation_queue() where report_id = (select v from ids where k = 'on3') $$), '1', 'C8 another validator has it in the queue');
select is(pg_temp.val('pm', $$ select count(*)::text from public.my_waiting_decisions() where record_id = (select v from ids where k = 'on3') $$), '1', 'C8 and in the waiting list');
select pg_temp.photo('on3');
select is(pg_temp.err('pm', $$ select public.dsr_validate((select v from ids where k = 'on3')) $$), 'ok', 'C8 the project''s own Project Manager validates it');

-- the checker returns a report to its author, the author changes it, and sends it again
select pg_temp.mk('eng', 'on4', $$ select pg_temp.draft('on4', '2026-03-06', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 36))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'on4')); reset role;
select is(pg_temp.err('eng', $$ select public.dsr_return((select v from ids where k = 'on4'), 'I return my own report') $$), 'you cannot return this report', 'C9 the author does not return their own report');
select is(pg_temp.err('pm2', $$ select public.dsr_return((select v from ids where k = 'on4'), 'Not my project') $$), 'you cannot return this report', 'C9 nor does a person without the check right');
select pg_temp.as_user('eng2'); select pg_temp.save_check('on4', jsonb_build_array(jsonb_build_object('id', pg_temp.line('on4', 1), 'quantity', 34))); reset role;
select is(pg_temp.err('eng2', $$ select public.dsr_return((select v from ids where k = 'on4'), 'Measure it again') $$), 'ok', 'C9 the checker returns the report');
select is(pg_temp.status('on4'), 'returned', 'C9 the checker''s return sends the report to its author');
select is((select count(*)::int from notifications where owner_id = '31850000-0000-0000-0000-0000000000a6' and title = 'Your daily report was sent back' and metadata->'entity'->>'id' = (select v::text from ids where k = 'on4')), 1,
  'C9 the author is told');
select pg_temp.as_user('eng'); select pg_temp.draft('on4', '2026-03-06', pg_temp.lines('on4', 35)); reset role;
select is((select row(quantity, reported_quantity)::text from dsr_progress_lines where id = pg_temp.line('on4', 1)), '(35.000,36.000)', 'C3 REQ-12 the author''s quantity is 35 and the reported quantity stays 36');
select is((select string_agg(c.party || ':' || c.field || ':' || ((c.old_value#>>'{}')::numeric::int)::text || '>' || ((c.new_value#>>'{}')::numeric::int)::text, ',' order by c.changed_at, c.id) from dsr_line_changes c where c.line_id = pg_temp.line('on4', 1)),
  'checker:quantity:36>34,author:quantity:34>35', 'C3 REQ-17 the history holds both changes with their party');
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'on4')); reset role;
select is(pg_temp.status('on4'), 'waiting_check', 'C7 a report sent again needs a new check');
select is((select reported_quantity::text from dsr_progress_lines where id = pg_temp.line('on4', 1)), '36.000', 'C3 REQ-12 the report sent again keeps the first reported quantity');
select pg_temp.as_user('eng'); select public.dsr_withdraw((select v from ids where k = 'on4')); reset role;
select is(pg_temp.status('on4'), 'draft', 'C7 the author withdraws a report that waits for its check');
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'on4')); reset role;
select is(pg_temp.status('on4'), 'waiting_check', 'C7 a report withdrawn and sent again waits for its check');
select pg_temp.as_user('eng2'); select pg_temp.mark('on4', 'Checked again'); reset role;
select pg_temp.as_user('eng'); select public.dsr_withdraw((select v from ids where k = 'on4')); reset role;
select is((select row(status, checked_by)::text from daily_site_reports where id = (select v from ids where k = 'on4')), '(draft,)', 'C7 a withdrawn report loses its checked mark');
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'on4')); reset role;
select is(pg_temp.err('admin', $$ select public.dsr_validate((select v from ids where k = 'on4')) $$), 'only a submitted report can be validated', 'C7 a report sent again after a withdrawal is not validated while it waits for its check');

-- a report in the checked state while the step is on and nobody checked it (a stored row, not reachable by the functions)
select pg_temp.mk('eng', 'nochk', $$ select pg_temp.draft('nochk', '2026-03-07', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 5))) $$);
update daily_site_reports set status = 'submitted', submitted_at = now() where id = (select v from ids where k = 'nochk');
select pg_temp.photo('nochk');
select is(pg_temp.err('admin', $$ select public.dsr_validate((select v from ids where k = 'nochk')) $$), 'DSR_NOT_CHECKED', 'C7 validation is refused while the step is on and nobody checked the report');
update daily_site_reports set status = 'waiting_check' where id = (select v from ids where k = 'nochk');

-- ── C5. the state of the report (REQ-16) ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.mk('eng', 'st_draft', $$ select pg_temp.draft('st_draft', '2026-03-08', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 5))) $$);
select is((select string_agg(x.k || '=' || pg_temp.err('eng2', format($$ select pg_temp.save_check(%L, '[]'::jsonb) $$, x.k)), ',' order by x.k)
             from (values ('st_draft'), ('on1'), ('on2')) x(k)), 'on1=DSR_CHECK_STATE,on2=DSR_CHECK_STATE,st_draft=DSR_CHECK_STATE',
  'C5 a checker changes nothing in a draft, returned, checked or validated report');
select is(pg_temp.err('eng2', $$ select pg_temp.mark('st_draft') $$), 'DSR_CHECK_STATE', 'C5 nor marks a draft as checked');
select is(pg_temp.err('eng2', $$ select public.dsr_return((select v from ids where k = 'st_draft'), 'x') $$), 'only a submitted report can be returned', 'C5 nor returns a draft');

-- ── C6. lines at the check (REQ-13, REQ-17, REQ-43) ─────────────────────────────────────────────────────────────────────
select pg_temp.mk('eng', 'ln', $$ select pg_temp.draft('ln', '2026-03-09', jsonb_build_array(
  jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 10),
  jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000602', 'quantity', 20))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'ln')); reset role;
select is(pg_temp.err('eng2', format($$ select pg_temp.save_check('ln', jsonb_build_array(jsonb_build_object('id', %L, 'quantity', 5))) $$, (select id from dsr_progress_lines where report_id = (select v from ids where k = 'on1') limit 1))),
  'DSR_LINE_UNKNOWN', 'C6 a line id of another report is refused');
select is(pg_temp.err('eng2', $$ select pg_temp.save_check('ln', jsonb_build_array(jsonb_build_object('id', pg_temp.line('ln', 1), 'quantity', 5), jsonb_build_object('id', pg_temp.line('ln', 1), 'quantity', 6))) $$),
  'progress line 2 repeats a line id', 'C6 a line id sent twice is refused');
select is(pg_temp.err('eng2', $$ select pg_temp.save_check('ln', jsonb_build_array(jsonb_build_object('id', pg_temp.line('ln', 1), 'quantity', 0))) $$),
  'progress line 1 needs a positive quantity with at most 3 decimals', 'C6 a checker removes a line by the removed mark, not by a zero quantity');
select is((select quantity::text from dsr_progress_lines where id = pg_temp.line('ln', 1)), '10.000', 'C6 a refused save changes nothing');
select pg_temp.as_user('eng2');
select pg_temp.save_check('ln', jsonb_build_array(
  jsonb_build_object('id', pg_temp.line('ln', 2), 'removed', true),
  jsonb_build_object('description', 'Extra trench', 'unit', 'm', 'quantity', 5)));
reset role;
select is((select row(removed, quantity, reported_quantity)::text from dsr_progress_lines where id = pg_temp.line('ln', 2)), '(t,0.000,20.000)', 'C6 REQ-13 a removed line stays with quantity 0 and its reported quantity');
select is((select row(origin, reported_quantity, reported_at is null, quantity, unit, work_order_line_id)::text from dsr_progress_lines where id = pg_temp.line('ln', 3)),
  '(checker,,t,5.000,m,)', 'C6 REQ-13 a line added by a checker has an empty reported quantity and no item');
select is((select string_agg(c.field || ':' || c.party, ',' order by c.field) from dsr_line_changes c where c.report_id = (select v from ids where k = 'ln')), 'added:checker,removed:checker',
  'C6 REQ-17 the history holds the removal and the added line');
select is(pg_temp.msg('eng2', $$ select pg_temp.mark('ln', 'Trench measured') $$), 'DSR_LINE_NEEDS_ITEM: progress line 3 has a quantity and no contract item',
  'C6 a line with a quantity and no contract item is refused at the check and named');
select is(pg_temp.err('eng2', $$ select pg_temp.save_check('ln', jsonb_build_array(jsonb_build_object('id', pg_temp.line('ln', 3), 'work_order_line_id', '31850000-0000-0000-0000-000000000602'))) $$), 'ok',
  'C6 the checker chooses the contract item');
select is((select row(work_order_line_id, unit)::text from dsr_progress_lines where id = pg_temp.line('ln', 3)), '(31850000-0000-0000-0000-000000000602,m)', 'C6 the unit follows the item');
select is(pg_temp.err('eng2', $$ select pg_temp.save_check('ln', jsonb_build_array(jsonb_build_object('id', pg_temp.line('ln', 2), 'removed', false))) $$), 'ok', 'C6 the checker restores a removed line');
select is((select row(removed, quantity)::text from dsr_progress_lines where id = pg_temp.line('ln', 2)), '(f,20.000)', 'C6 the restored line has the earlier quantity back');
select is((select count(*)::int from dsr_line_changes c where c.line_id = pg_temp.line('ln', 2)), 0, 'C6 a removal and its restore in one round leave no history');
select is(pg_temp.err('eng2', $$ select pg_temp.save_check('ln', jsonb_build_array(jsonb_build_object('id', pg_temp.line('ln', 2), 'removed', true))) $$), 'ok', 'C6 the checker removes the line again');
select is(pg_temp.err('eng2', $$ select pg_temp.mark('ln', 'Trench measured') $$), 'ok', 'C6 the report is marked as checked once every quantity has its item');
select is(pg_temp.err('eng2', $$ select pg_temp.mark('ln', 'Again') $$), 'DSR_CHECK_STATE', 'C5 a checked report is marked once');
-- REQ-13 author: the checker removed a line, the author cannot bring it back
select pg_temp.mk('eng', 'lk', $$ select pg_temp.draft('lk', '2026-03-10', jsonb_build_array(
  jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 10),
  jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000602', 'quantity', 20))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'lk')); reset role;
select pg_temp.as_user('eng2');
select pg_temp.save_check('lk', jsonb_build_array(jsonb_build_object('id', pg_temp.line('lk', 2), 'removed', true)));
select public.dsr_return((select v from ids where k = 'lk'), 'Cable not done'); reset role;
select is(pg_temp.err('eng', $$ select pg_temp.draft('lk', '2026-03-10', jsonb_build_array(
    jsonb_build_object('id', pg_temp.line('lk', 1), 'work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 10),
    jsonb_build_object('id', pg_temp.line('lk', 2), 'work_order_line_id', '31850000-0000-0000-0000-000000000602', 'quantity', 20))) $$),
  'DSR_LINE_LOCKED', 'C6 REQ-13 the author cannot restore a line that a checker removed');

select is((select string_agg(x.k || '=' || pg_temp.err('eng2', format($$ select pg_temp.save_check(%L, '[]'::jsonb) $$, x.k)), ',' order by x.k) from (values ('lk'), ('ln')) x(k)),
  'lk=DSR_CHECK_STATE,ln=DSR_CHECK_STATE', 'C5 a checker changes nothing in a draft, returned, checked or validated report (a returned and a checked report)');

-- ── C4. separate people at the check (REQ-19) ────────────────────────────────────────────────────────────────────────────
select pg_temp.mk('eng', 'fm', $$ select pg_temp.draft('fm', '2026-03-11', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 8)),
  '{"foreman_person_id": "31850000-0000-0000-0000-0000000000f2"}'::jsonb) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'fm')); reset role;
select is(pg_temp.err('eng3', $$ select pg_temp.save_check('fm', '[]'::jsonb) $$), 'DSR_CHECK_FOREMAN', 'C4 the named foreman cannot check the report');
select is(pg_temp.err('eng3', $$ select pg_temp.mark('fm') $$), 'DSR_CHECK_FOREMAN', 'C4 nor mark it as checked');
select is(pg_temp.err('eng', $$ select pg_temp.save_check('fm', '[]'::jsonb) $$), 'DSR_CHECK_ENTERED', 'C4 the author and everyone who saved the draft cannot check it');
select is(pg_temp.err('eng3', $$ select public.dsr_return((select v from ids where k = 'fm'), 'x') $$), 'you cannot return this report', 'C4 the foreman does not return it either');
select is(pg_temp.err('eng2', $$ select pg_temp.mark('fm') $$), 'ok', 'C4 another checker checks it');
select pg_temp.photo('fm');
select is(pg_temp.err('eng3', $$ select public.dsr_validate((select v from ids where k = 'fm')) $$), 'the foreman named on a report cannot validate it', 'C4 the foreman does not validate it');
-- an Admin who entered the report does not check it
select pg_temp.mk('admin', 'ad', $$ select pg_temp.draft('ad', '2026-03-21', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 4))) $$);
select pg_temp.as_user('admin'); select public.dsr_submit((select v from ids where k = 'ad')); reset role;
select is(pg_temp.err('admin', $$ select pg_temp.save_check('ad', '[]'::jsonb) $$), 'DSR_CHECK_ENTERED', 'C4 an Admin who entered the report cannot save a check');
select is(pg_temp.err('admin', $$ select pg_temp.mark('ad') $$), 'DSR_CHECK_ENTERED', 'C4 nor mark it as checked');
select is(pg_temp.err('eng2', $$ select pg_temp.mark('ad') $$), 'ok', 'C4 another person checks the report the Admin entered');

-- ── C10. a person who saved the draft does not validate the report ────────────────────────────────────────────────────
-- The author names the Project Manager of the project as foreman. The Project Manager saves the draft with the foreman field changed.
select pg_temp.mk('eng', 'cl', $$ select pg_temp.draft('cl', '2026-03-12', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 12)),
  '{"foreman_person_id": "31850000-0000-0000-0000-0000000000f1"}'::jsonb) $$);
select is(pg_temp.err('pm', $$ select pg_temp.draft('cl', '2026-03-12', pg_temp.lines('cl'), '{"foreman_person_id": null}'::jsonb) $$), 'ok', 'C10 the Project Manager saves the draft');
select is((select foreman_person_id is null from daily_site_reports where id = (select v from ids where k = 'cl')), true, 'C10 the saved draft names no foreman');
select is((select entered_by_ids @> array['31850000-0000-0000-0000-0000000000a6'::uuid, '31850000-0000-0000-0000-0000000000a3'::uuid] and cardinality(entered_by_ids) = 2 from daily_site_reports where id = (select v from ids where k = 'cl')), true,
  'C10 the author and the person who saved the draft are in entered_by_ids');
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'cl')); reset role;
select pg_temp.as_user('eng2'); select pg_temp.mark('cl'); reset role;
select pg_temp.photo('cl');
select is(pg_temp.err('pm', $$ select public.dsr_validate((select v from ids where k = 'cl')) $$), 'DSR_VALIDATE_ENTERED',
  'C10 a person who saved the draft cannot validate the report');
create function pg_temp.decide(p_k text, p_key text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from u where k = p_k), 'role', 'authenticated')::text, true);
  return public.daily_report_may_decide((select v from ids where k = p_key))::text;
end $$;
select is(pg_temp.decide('pm', 'cl') || ',' || pg_temp.decide('admin', 'cl'), 'false,true', 'C10 the decision rule refuses them and allows another validator');
select is(pg_temp.err('pm', $$ select public.dsr_return((select v from ids where k = 'cl'), 'x') $$), 'you cannot return this report', 'C10 nor may they return it');
select is(pg_temp.val('pm', $$ select count(*)::text from public.dsr_validation_queue() where report_id = (select v from ids where k = 'cl') $$), '0', 'C10 it is not in their queue');
select is(pg_temp.err('admin', $$ select public.dsr_validate((select v from ids where k = 'cl')) $$), 'ok', 'C10 another validator validates it');
select is(pg_temp.err('pm', $$ select pg_temp.save_check('cl', '[]'::jsonb) $$), 'DSR_CHECK_STATE', 'C10 the report is validated, so nobody saves a check');

-- a person who sent the report is one of those who entered it
select pg_temp.mk('eng', 'sd', $$ select pg_temp.draft('sd', '2026-03-13', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 3))) $$);
select pg_temp.as_user('pm'); select public.dsr_submit((select v from ids where k = 'sd')); reset role;
select is((select entered_by_ids @> array['31850000-0000-0000-0000-0000000000a3'::uuid] from daily_site_reports where id = (select v from ids where k = 'sd')), true,
  'C10 the person who sends the report is one of those who entered it');

-- ── C11. the people of a report only grow, and the table keeps the validator and the checker out of them ────────────────
select throws_ok($$ update daily_site_reports set entered_by_ids = '{}' where id = (select v from ids where k = 'cl') $$, '42501', 'the people of a report only grow', 'C11 the people of a report only grow');
select throws_ok($$ update daily_site_reports set checked_by_ids = '{}' where id = (select v from ids where k = 'on1') $$, '42501', 'the people of a report only grow', 'C11 the people who checked only grow');
select alike(pg_temp.raw(format($$ update daily_site_reports set status = 'validated', validated_by = %L, validated_at = now() where id = (select v from ids where k = 'sd') $$, (select id from u where k = 'pm'))), '%daily_site_reports_validator_apart%',
  'C11 a validator who entered the report is refused by the table');
select alike(pg_temp.raw(format($$ update daily_site_reports set checked_by = %L, checked_at = now() where id = (select v from ids where k = 'sd') $$, (select id from u where k = 'pm'))), '%daily_site_reports_checker_apart%',
  'C11 a checker who entered the report is refused by the table');
select alike(pg_temp.raw($$ update daily_site_reports set checked_by = (select id from u where k = 'eng3') where id = (select v from ids where k = 'sd') $$), '%daily_site_reports_checked_stamped%',
  'C11 a checked mark has its time');
select is((select count(*)::int from daily_site_reports where not (author_id = any (entered_by_ids))), 0, 'C11 every report names its author among those who entered it');

-- ── C12. changing the step while reports wait (REQ-14) ───────────────────────────────────────────────────────────────────
select pg_temp.mk('eng', 'w1', $$ select pg_temp.draft('w1', '2026-03-16', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 1))) $$);
select pg_temp.mk('eng', 'w2', $$ select pg_temp.draft('w2', '2026-03-17', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 2))) $$);
select pg_temp.mk('eng', 'w3', $$ select pg_temp.draft('w3', '2026-03-18', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 3))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'w1')); select public.dsr_submit((select v from ids where k = 'w2')); select public.dsr_submit((select v from ids where k = 'w3')); reset role;
select pg_temp.as_user('eng2'); select pg_temp.mark('w3'); reset role;
select is((select string_agg(x.k || '=' || pg_temp.status(x.k), ',' order by x.k) from (values ('w1'), ('w2'), ('w3')) x(k)), 'w1=waiting_check,w2=waiting_check,w3=submitted',
  'C12 two reports wait for the check and one for validation');
select is(pg_temp.val('eng', $$ select waiting_check::text from public.count_daily_reports_by_status() $$),
  (select count(*)::text from daily_site_reports where status = 'waiting_check' and archived_at is null and org_id = '31850000-0000-0000-0000-00000000000a'),
  'C13 the count has a column for the reports that wait for their check');
select is(pg_temp.val('eng', $$ select count(*)::text from public.daily_site_reports where status = 'waiting_check' $$),
  (select count(*)::text from daily_site_reports where status = 'waiting_check' and org_id = '31850000-0000-0000-0000-00000000000a'), 'C13 the list filter finds the reports that wait');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(false, '{}', '{}', false) $$), 'ok', 'C12 the Admin turns the step off');
select is((select string_agg(x.k || '=' || pg_temp.status(x.k), ',' order by x.k) from (values ('w1'), ('w2'), ('w3')) x(k)), 'w1=submitted,w2=submitted,w3=submitted',
  'C12 turning the step off moves the waiting reports to validation');
select is((select count(*)::int from dsr_events where action = 'moved_to_validation' and report_id in (select v from ids where k in ('w1', 'w2', 'w3'))), 2, 'C12 each moved report has one entry in its history');
select is(pg_temp.val('eng', $$ select waiting_check::text from public.count_daily_reports_by_status() $$), '0', 'C13 no report waits while the step is off');
select pg_temp.photo('w1');
select is(pg_temp.err('admin', $$ select public.dsr_validate((select v from ids where k = 'w1')) $$), 'ok', 'INV-6 with the step off a sent report goes straight to validation');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(true, '{}', '{}', false) $$), 'ok', 'C12 the Admin turns the step on');
select is((select string_agg(x.k || '=' || pg_temp.status(x.k), ',' order by x.k) from (values ('w1'), ('w2'), ('w3')) x(k)), 'w1=validated,w2=waiting_check,w3=waiting_check',
  'C12 turning the step on moves the reports that wait for validation to the check');
select is((select checked_by is null from daily_site_reports where id = (select v from ids where k = 'w3')), true, 'C12 and clears the checked mark');
select is((select count(*)::int from dsr_events where action = 'moved_to_check' and report_id in (select v from ids where k in ('w1', 'w2', 'w3'))), 2, 'C12 each moved report has one entry in its history');

-- the validator's return while the step is off clears the checked mark, so the checker can save the returned draft (REQ-21)
select pg_temp.mk('eng', 'l2', $$ select pg_temp.draft('l2', '2026-03-20', jsonb_build_array(jsonb_build_object('work_order_line_id', '31850000-0000-0000-0000-000000000601', 'quantity', 6))) $$);
select pg_temp.as_user('eng'); select public.dsr_submit((select v from ids where k = 'l2')); reset role;
select pg_temp.as_user('eng2'); select pg_temp.mark('l2'); reset role;
select is((select row(status, checked_by)::text from daily_site_reports where id = (select v from ids where k = 'l2')), '(submitted,31850000-0000-0000-0000-0000000000a7)', 'C12 a checked report waits for validation');
select is(pg_temp.err('admin', $$ select public.set_daily_report_steps(false, '{}', '{}', false) $$), 'ok', 'C12 the Admin turns the step off again');
select is(pg_temp.err('admin', $$ select public.dsr_return((select v from ids where k = 'l2'), 'Measure again') $$), 'ok', 'C12 the validator returns the checked report with the step off');
select is((select row(status, checked_by, checked_at)::text from daily_site_reports where id = (select v from ids where k = 'l2')), '(returned,,)', 'C12 the validator''s return with the step off clears the checked mark');
select is(pg_temp.err('eng2', $$ select pg_temp.draft('l2', '2026-03-20', pg_temp.lines('l2')) $$), 'ok', 'C12 the person who checked the report saves the returned draft without an error from the table');
select pg_temp.as_user('admin'); select public.set_daily_report_steps(true, '{}', '{}', false); reset role;

-- ── C16. the validation route names nobody who entered or checked the report (INV-3) ────────────────────────────────────────
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, version, submitted_at, checked_by, checked_at, checked_by_ids) values
  ('31850000-0000-0000-0000-000000000801', '31850000-0000-0000-0000-000000000010', '31850000-0000-0000-0000-0000000000e4', '31850000-0000-0000-0000-000000000411', '2026-03-22', 'submitted',
   '31850000-0000-0000-0000-0000000001a3', 1, now(), '31850000-0000-0000-0000-0000000001a2', now(), array['31850000-0000-0000-0000-0000000001a2']::uuid[]),
  ('31850000-0000-0000-0000-000000000802', '31850000-0000-0000-0000-000000000010', '31850000-0000-0000-0000-0000000000e4', '31850000-0000-0000-0000-000000000411', '2026-03-23', 'submitted',
   '31850000-0000-0000-0000-0000000001a3', 1, now(), '31850000-0000-0000-0000-0000000001a2', now(), array['31850000-0000-0000-0000-0000000001a2', '31850000-0000-0000-0000-0000000001a1']::uuid[]),
  ('31850000-0000-0000-0000-000000000803', '31850000-0000-0000-0000-000000000010', '31850000-0000-0000-0000-0000000000e4', '31850000-0000-0000-0000-000000000411', '2026-03-24', 'submitted',
   '31850000-0000-0000-0000-0000000001a3', 1, now(), '31850000-0000-0000-0000-0000000001a2', now(),
   array['31850000-0000-0000-0000-0000000001a2', '31850000-0000-0000-0000-0000000001a1', '31850000-0000-0000-0000-0000000001a4']::uuid[]),
  ('31850000-0000-0000-0000-000000000804', '31850000-0000-0000-0000-000000000010', '31850000-0000-0000-0000-0000000000e4', '31850000-0000-0000-0000-000000000411', '2026-03-25', 'waiting_check',
   '31850000-0000-0000-0000-0000000001a3', 1, now(), null, null, '{}');
select is(pg_temp.val('re', $$ select public.get_dsr_validation_route('31850000-0000-0000-0000-000000000801')->>'route_kind' $$), 'finance_admin',
  'C16 the Project Manager who checked the report is not the approver, the Admin is');
select is(pg_temp.val('re', $$ select public.get_dsr_validation_route('31850000-0000-0000-0000-000000000802')->>'route_kind' $$), 'job_roles',
  'C16 with the Admin among the checkers the approvers are the people who hold the job role');
select is(pg_temp.val('re', $$ select public.get_dsr_validation_route('31850000-0000-0000-0000-000000000803')->>'route_kind' $$), 'nobody',
  'C16 when everyone with a validate right checked the report nobody can validate it');
select is(pg_temp.val('re', $$ select public.get_dsr_validation_route('31850000-0000-0000-0000-000000000804')->>'route_kind' $$), 'unavailable',
  'C16 a report that waits for its check has no validation route yet');

-- ── C14. the rest of the readers of status ───────────────────────────────────────────────────────────────────────────────
select is((select pending_reports::text from public.wrp_figures('31850000-0000-0000-0000-000000000401', '2026-03-31')),
  (select count(*)::text from daily_site_reports where work_order_id = '31850000-0000-0000-0000-000000000401' and status in ('waiting_check', 'submitted') and superseded_at is null and archived_at is null),
  'C14 the pending count includes the reports that wait for their check');
select is(pg_temp.val('admin', $$ select (public.site_lost_time_by_cause('2026-03-01', '2026-03-31')->>'report_count') $$),
  (select count(*)::text from daily_site_reports where org_id = '31850000-0000-0000-0000-00000000000a' and archived_at is null and status in ('waiting_check', 'submitted', 'validated') and superseded_at is null
      and work_date between '2026-03-01' and '2026-03-31'), 'C14 lost time counts a report while it waits for its check');
select is(pg_temp.err('light', $$ select public.site_lost_time_by_cause('2026-03-01', '2026-03-31') $$), 'LIGHT_ACCOUNT', 'C14 a field account is still refused by the lost time read');
select is(pg_temp.val('eng', $$ select public.dsr_photo_addable((select v from ids where k = 'w2'), 'paper_form')::text $$), 'true', 'C14 a report that waits for its check takes the paper form photo');
select is(pg_temp.val('eng', $$ select public.dsr_photo_addable((select v from ids where k = 'w2'), 'other')::text $$), 'false', 'C14 and no other photo');
select pg_temp.photo('w2'); select pg_temp.photo('w2');
select is(pg_temp.err('admin', $$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where report_id = (select v from ids where k = 'w2') order by id limit 1)) $$), 'ok',
  'C14 a photo of a report that waits for its check can be removed while another stays');

-- ── C15. a field account and an inactive member do nothing at the check ───────────────────────────────────────────────
select is(pg_temp.err('light', $$ select pg_temp.mark('w2') $$), 'LIGHT_ACCOUNT', 'C15 a field account does not mark a report as checked');
update profiles set status = 'disabled' where id = (select id from u where k = 'qs');
select alike(pg_temp.msg('qs', $$ select pg_temp.save_check('w2', '[]'::jsonb) $$), 'your account is not an active member of this organisation%',
  'C15 an inactive member does not save a check');
update profiles set status = 'active' where id = (select id from u where k = 'qs');

select * from finish();
rollback;
