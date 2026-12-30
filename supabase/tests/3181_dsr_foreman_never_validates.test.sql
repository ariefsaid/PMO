-- 3181_dsr_foreman_never_validates.test.sql. Migration under test: 3181_dsr_foreman_never_validates.sql.
-- A daily site report can name its foreman. The named foreman never validates that report, even when they hold the validate
-- right, and the report is not in their validation queue or their waiting list. A person of another organisation cannot be
-- named. Nobody sets the column through the app yet.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:dsr_foreman_never ............ 'F1 the named foreman cannot validate the report, even holding the validate right'
--   mut:dsr_foreman_queue ............ 'F1 the report is not in the named foreman''s queue'
--   mut:dsr_return_foreman ........... 'F1 the named foreman cannot return the report'
--   mut:dsr_validate_foreman ......... 'F1 the named foreman cannot validate the report, even holding the validate right'
--   mut:dsr_waiting_foreman_key ...... 'F1 nor in their waiting list, while the reports of the same project, work order and author are'
--   mut:dsr_foreman_helper_light / _active ... 'F1 a field account is refused', 'F1 an inactive member is refused'
--   mut:dsr_route_foreman_pm / _role / _admin ... the route assertions 'F1 the foreman who is the Project Manager is not named as the approver', 'F1 a key only the foreman fills is not named: nobody can validate'
--   mut:dsr_foreman_validator_count .. 'F1 a report whose only other validator is the foreman shows that nobody can validate it'
begin;
create extension if not exists pgtap;
select plan(39);

-- org A: Admin e1 (the foreman, with a login), Admin e2, an Engineer author e3. org B: one person.
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31810000-0000-0000-0000-00000000000a', 'FM Org', 'IDR', 'UTC', true),
  ('31810000-0000-0000-0000-00000000000b', 'FM Other', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('31810000-0000-0000-0000-0000000000a1', 'fm-admin1@example.com'),
  ('31810000-0000-0000-0000-0000000000a2', 'fm-admin2@example.com'),
  ('31810000-0000-0000-0000-0000000000a3', 'fm-author@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31810000-0000-0000-0000-0000000000a1', '31810000-0000-0000-0000-00000000000a', 'FM Admin One', 'fm-admin1@example.com', 'Admin', 'active', null),
  ('31810000-0000-0000-0000-0000000000a2', '31810000-0000-0000-0000-00000000000a', 'FM Admin Two', 'fm-admin2@example.com', 'Admin', 'active', null),
  ('31810000-0000-0000-0000-0000000000a3', '31810000-0000-0000-0000-00000000000a', 'FM Author', 'fm-author@example.com', 'Engineer', 'active', null);
insert into people (id, org_id, kind, name, profile_id) values
  ('31810000-0000-0000-0000-0000000000f1', '31810000-0000-0000-0000-00000000000a', 'own', 'FM Foreman With Login', '31810000-0000-0000-0000-0000000000a1'),
  ('31810000-0000-0000-0000-0000000000f2', '31810000-0000-0000-0000-00000000000a', 'own', 'FM Foreman No Login', null),
  ('31810000-0000-0000-0000-0000000000f3', '31810000-0000-0000-0000-00000000000b', 'own', 'FM Other Org Person', null);
insert into projects (id, org_id, name, status) values ('31810000-0000-0000-0000-0000000000e1', '31810000-0000-0000-0000-00000000000a', 'FM Job', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31810000-0000-0000-0000-000000000401', '31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-0000000000e1', 'FM WO', 'Issued', 0, 'exclusive', 0);
-- 601: names the first admin as foreman. 602: names nobody. 603: names the no-login foreman. Same project, work order and author.
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at) values
  ('31810000-0000-0000-0000-000000000601', '31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-0000000000e1', '31810000-0000-0000-0000-000000000401', current_date - 1, '31810000-0000-0000-0000-0000000000a3', 'submitted', now()),
  ('31810000-0000-0000-0000-000000000602', '31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-0000000000e1', '31810000-0000-0000-0000-000000000401', current_date - 2, '31810000-0000-0000-0000-0000000000a3', 'submitted', now()),
  ('31810000-0000-0000-0000-000000000603', '31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-0000000000e1', '31810000-0000-0000-0000-000000000401', current_date - 3, '31810000-0000-0000-0000-0000000000a3', 'submitted', now());
update daily_site_reports set foreman_person_id = '31810000-0000-0000-0000-0000000000f1' where id = '31810000-0000-0000-0000-000000000601';
update daily_site_reports set foreman_person_id = '31810000-0000-0000-0000-0000000000f2' where id = '31810000-0000-0000-0000-000000000603';
insert into storage.objects (bucket_id, name, owner) values
  ('site-report-photos', '31810000-0000-0000-0000-00000000000a'::text || '/' || '31810000-0000-0000-0000-000000000601'::text || '/31810000-0000-0000-0000-0000000006f1/form.jpg', '31810000-0000-0000-0000-0000000000a3'),
  ('site-report-photos', '31810000-0000-0000-0000-00000000000a'::text || '/' || '31810000-0000-0000-0000-000000000602'::text || '/31810000-0000-0000-0000-0000000006f2/form.jpg', '31810000-0000-0000-0000-0000000000a3'),
  ('site-report-photos', '31810000-0000-0000-0000-00000000000a'::text || '/' || '31810000-0000-0000-0000-000000000603'::text || '/31810000-0000-0000-0000-0000000006f3/form.jpg', '31810000-0000-0000-0000-0000000000a3');
insert into dsr_photos (org_id, report_id, kind, file_path) values
  ('31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-000000000601', 'paper_form', '31810000-0000-0000-0000-00000000000a'::text || '/' || '31810000-0000-0000-0000-000000000601'::text || '/31810000-0000-0000-0000-0000000006f1/form.jpg'),
  ('31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-000000000602', 'paper_form', '31810000-0000-0000-0000-00000000000a'::text || '/' || '31810000-0000-0000-0000-000000000602'::text || '/31810000-0000-0000-0000-0000000006f2/form.jpg'),
  ('31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-000000000603', 'paper_form', '31810000-0000-0000-0000-00000000000a'::text || '/' || '31810000-0000-0000-0000-000000000603'::text || '/31810000-0000-0000-0000-0000000006f3/form.jpg');

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.err(p_uid uuid, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_uid);
  execute p_sql;
  reset role;
  return 'ok';
exception when others then
  reset role;
  return split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.val(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_uid);
  execute p_sql into v;
  reset role;
  return coalesce(v, '<null>');
exception when others then
  reset role;
  return 'error ' || sqlerrm;
end $$;

-- ── the column and its same-organisation rule ───────────────────────────────────────────────────────────────────────────
select col_type_is('public', 'daily_site_reports', 'foreman_person_id', 'uuid', 'F1 the report has a foreman column');
select is((select count(*)::text from daily_site_reports where foreman_person_id is not null), '2', 'F1 reports from before the column have no foreman');
select throws_ok($$ update daily_site_reports set foreman_person_id = '31810000-0000-0000-0000-0000000000f3' where id = '31810000-0000-0000-0000-000000000602' $$,
  '42501', 'foreman not in this organization', 'F1 a person of another organisation cannot be the foreman');
select throws_ok($$ insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, foreman_person_id)
  values ('31810000-0000-0000-0000-000000000604', '31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-0000000000e1', '31810000-0000-0000-0000-000000000401', current_date - 9, '31810000-0000-0000-0000-0000000000a3', 'draft', '31810000-0000-0000-0000-0000000000f3') $$,
  '42501', 'foreman not in this organization', 'F1 nor on a new report');
select lives_ok($$ update daily_site_reports set foreman_person_id = '31810000-0000-0000-0000-0000000000f2' where id = '31810000-0000-0000-0000-000000000602' $$, 'F1 a person without a login of this organisation can be the foreman');
update daily_site_reports set foreman_person_id = null where id = '31810000-0000-0000-0000-000000000602';
select is(pg_temp.err('31810000-0000-0000-0000-0000000000a2', $$ update public.daily_site_reports set foreman_person_id = '31810000-0000-0000-0000-0000000000f2' where id = '31810000-0000-0000-0000-000000000602' $$),
  'permission denied for table daily_site_reports', 'F1 nobody sets the foreman through the app');
select is(pg_temp.err('31810000-0000-0000-0000-0000000000a2', $$ insert into public.daily_site_reports (org_id, project_id, work_order_id, work_date, author_id, foreman_person_id)
  values ('31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-0000000000e1', '31810000-0000-0000-0000-000000000401', current_date - 9, '31810000-0000-0000-0000-0000000000a2', '31810000-0000-0000-0000-0000000000f2') $$),
  'permission denied for table daily_site_reports', 'F1 nor on a new report');

-- ── the foreman who holds the validate right: no queue row, no waiting row, no validation ───────────────────────────────
select is(pg_temp.val('31810000-0000-0000-0000-0000000000a1', $$ select string_agg(report_id::text, ',' order by report_id) from public.dsr_validation_queue() $$),
  '31810000-0000-0000-0000-000000000602,31810000-0000-0000-0000-000000000603', 'F1 the report is not in the named foreman''s queue');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000a1', $$ select string_agg(record_id::text, ',' order by record_id) from public.my_waiting_decisions() where kind = 'daily_report' $$),
  '31810000-0000-0000-0000-000000000602,31810000-0000-0000-0000-000000000603', 'F1 nor in their waiting list, while the reports of the same project, work order and author are');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000a2', $$ select count(*)::text from public.dsr_validation_queue() $$),
  '3', 'F1 another validator has all three reports in the queue');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000a2', $$ select count(*)::text from public.my_waiting_decisions() where kind = 'daily_report' $$),
  '3', 'F1 and in the waiting list');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000a2', $$ select count(*)::text from public.dsr_validation_queue() where waiting_for_validator $$),
  '0', 'F1 no report shows that nobody can validate it');
select is(pg_temp.err('31810000-0000-0000-0000-0000000000a1', $$ select public.dsr_validate('31810000-0000-0000-0000-000000000601') $$),
  'the foreman named on a report cannot validate it', 'F1 the named foreman cannot validate the report, even holding the validate right');
select is((select status from daily_site_reports where id = '31810000-0000-0000-0000-000000000601'), 'submitted', 'F1 the refused report is still submitted');
select is(pg_temp.err('31810000-0000-0000-0000-0000000000a1', $$ select public.dsr_validate('31810000-0000-0000-0000-000000000602') $$), 'ok', 'F1 the same person validates a report that does not name them');
select is(pg_temp.err('31810000-0000-0000-0000-0000000000a1', $$ select public.dsr_validate('31810000-0000-0000-0000-000000000603') $$), 'ok', 'F1 and one that names another foreman');
select is(pg_temp.err('31810000-0000-0000-0000-0000000000a2', $$ select public.dsr_validate('31810000-0000-0000-0000-000000000601') $$), 'ok', 'F1 another validator validates the report');

-- ── return: the named foreman is refused where the author is; another validator returns ─────────────────────────────────
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at, foreman_person_id) values
  ('31810000-0000-0000-0000-000000000605', '31810000-0000-0000-0000-00000000000a', '31810000-0000-0000-0000-0000000000e1', '31810000-0000-0000-0000-000000000401', current_date - 5, '31810000-0000-0000-0000-0000000000a3', 'submitted', now(), '31810000-0000-0000-0000-0000000000f1');
select is(pg_temp.err('31810000-0000-0000-0000-0000000000a1', $$ select public.dsr_return('31810000-0000-0000-0000-000000000605', 'redo') $$),
  'you cannot return this report', 'F1 the named foreman cannot return the report');                                -- mut:dsr_return_foreman
select is((select status from daily_site_reports where id = '31810000-0000-0000-0000-000000000605'), 'submitted', 'F1 the refused return leaves the report submitted');
select is(pg_temp.err('31810000-0000-0000-0000-0000000000a2', $$ select public.dsr_return('31810000-0000-0000-0000-000000000605', 'redo') $$), 'ok', 'F1 another validator returns the report');

-- ── the validation route: org H has a Project Manager who is a foreman, a quantity surveyor who is a foreman, an author ──────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values ('31810000-0000-0000-0000-00000000000c', 'FM Route', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('31810000-0000-0000-0000-0000000000c1', 'fm-pm@example.com'), ('31810000-0000-0000-0000-0000000000c3', 'fm-eng@example.com'), ('31810000-0000-0000-0000-0000000000c4', 'fm-qs@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31810000-0000-0000-0000-0000000000c1', '31810000-0000-0000-0000-00000000000c', 'FM PM', 'fm-pm@example.com', 'Project Manager', 'active', 'project_manager'),
  ('31810000-0000-0000-0000-0000000000c3', '31810000-0000-0000-0000-00000000000c', 'FM Eng', 'fm-eng@example.com', 'Engineer', 'active', null),
  ('31810000-0000-0000-0000-0000000000c4', '31810000-0000-0000-0000-00000000000c', 'FM QS', 'fm-qs@example.com', 'Engineer', 'active', 'quantity_surveyor');
insert into people (id, org_id, kind, name, profile_id) values
  ('31810000-0000-0000-0000-0000000000f4', '31810000-0000-0000-0000-00000000000c', 'own', 'FM PM Person', '31810000-0000-0000-0000-0000000000c1'),
  ('31810000-0000-0000-0000-0000000000f5', '31810000-0000-0000-0000-00000000000c', 'own', 'FM QS Person', '31810000-0000-0000-0000-0000000000c4');
insert into projects (id, org_id, name, status, project_manager_id) values
  ('31810000-0000-0000-0000-0000000000e2', '31810000-0000-0000-0000-00000000000c', 'FM Route Job', 'Ongoing Project', '31810000-0000-0000-0000-0000000000c1'),
  ('31810000-0000-0000-0000-0000000000e3', '31810000-0000-0000-0000-00000000000c', 'FM Route No PM', 'Ongoing Project', null);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31810000-0000-0000-0000-000000000411', '31810000-0000-0000-0000-00000000000c', '31810000-0000-0000-0000-0000000000e2', 'FM Route WO', 'Issued', 0, 'exclusive', 0),
  ('31810000-0000-0000-0000-000000000412', '31810000-0000-0000-0000-00000000000c', '31810000-0000-0000-0000-0000000000e3', 'FM Route WO two', 'Issued', 0, 'exclusive', 0);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at, foreman_person_id) values
  ('31810000-0000-0000-0000-000000000701', '31810000-0000-0000-0000-00000000000c', '31810000-0000-0000-0000-0000000000e2', '31810000-0000-0000-0000-000000000411', current_date - 1, '31810000-0000-0000-0000-0000000000c3', 'submitted', now(), '31810000-0000-0000-0000-0000000000f4'),
  ('31810000-0000-0000-0000-000000000702', '31810000-0000-0000-0000-00000000000c', '31810000-0000-0000-0000-0000000000e2', '31810000-0000-0000-0000-000000000411', current_date - 2, '31810000-0000-0000-0000-0000000000c3', 'submitted', now(), null),
  ('31810000-0000-0000-0000-000000000703', '31810000-0000-0000-0000-00000000000c', '31810000-0000-0000-0000-0000000000e3', '31810000-0000-0000-0000-000000000412', current_date - 1, '31810000-0000-0000-0000-0000000000c3', 'submitted', now(), '31810000-0000-0000-0000-0000000000f5'),
  ('31810000-0000-0000-0000-000000000704', '31810000-0000-0000-0000-00000000000c', '31810000-0000-0000-0000-0000000000e3', '31810000-0000-0000-0000-000000000412', current_date - 2, '31810000-0000-0000-0000-0000000000c3', 'submitted', now(), null);
select is(pg_temp.val('31810000-0000-0000-0000-0000000000c3', $$ select public.get_dsr_validation_route('31810000-0000-0000-0000-000000000702')->>'route_kind' $$),
  'project_manager', 'F1 a report with no foreman is routed to its Project Manager');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000c3', $$ select public.get_dsr_validation_route('31810000-0000-0000-0000-000000000701')->>'route_kind' $$),
  'job_roles', 'F1 the foreman who is the Project Manager is not named as the approver');                          -- mut:dsr_route_foreman_pm
select is(pg_temp.val('31810000-0000-0000-0000-0000000000c3', $$ select (public.get_dsr_validation_route('31810000-0000-0000-0000-000000000701')->'approvers')::text $$),
  '[]', 'F1 and no approver is listed');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000c3', $$ select (public.get_dsr_validation_route('31810000-0000-0000-0000-000000000704')->'validate_roles')::text $$),
  '["quantity_surveyor"]', 'F1 a report with no foreman names the quantity surveyor key');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000c3', $$ select public.get_dsr_validation_route('31810000-0000-0000-0000-000000000703')->>'route_kind' $$),
  'nobody', 'F1 a key only the foreman fills is not named: nobody can validate');                                  -- mut:dsr_route_foreman_role
select is(pg_temp.val('31810000-0000-0000-0000-0000000000c3', $$ select (public.get_dsr_validation_route('31810000-0000-0000-0000-000000000703') ? 'validate_roles')::text $$),
  'false', 'F1 and the route carries no validate_roles');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000c3', $$ select count(*)::text from public.people $$), '0',
  'F1 the caller reads no people row, so the route needs no wider read');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000a2', $$ select public.dsr_report_foreman_profile('31810000-0000-0000-0000-000000000701') $$), '<null>',
  'F1 a member of another organisation learns no foreman');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000c3', $$ select public.dsr_report_foreman_profile('31810000-0000-0000-0000-000000000701') $$), '31810000-0000-0000-0000-0000000000c1',
  'F1 a member of the organisation gets the one id and no other field');

-- ── the helper answers only an active, full account about a report of its own organisation ──────────────────────────────
insert into auth.users (id, email) values ('31810000-0000-0000-0000-0000000000a5', 'fm-field@example.com'), ('31810000-0000-0000-0000-0000000000a6', 'fm-gone@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31810000-0000-0000-0000-0000000000a5', '31810000-0000-0000-0000-00000000000a', 'FM Field', 'fm-field@example.com', 'Engineer', 'active', 'field_user'),
  ('31810000-0000-0000-0000-0000000000a6', '31810000-0000-0000-0000-00000000000a', 'FM Gone', 'fm-gone@example.com', 'Engineer', 'disabled', null);
select alike(pg_temp.val('31810000-0000-0000-0000-0000000000a5', $$ select public.dsr_report_foreman_profile('31810000-0000-0000-0000-000000000601')::text $$), 'error%', 'F1 a field account is refused');   -- mut:dsr_foreman_helper_light
select alike(pg_temp.val('31810000-0000-0000-0000-0000000000a6', $$ select public.dsr_report_foreman_profile('31810000-0000-0000-0000-000000000601')::text $$), 'error%', 'F1 an inactive member is refused');   -- mut:dsr_foreman_helper_active
select is(pg_temp.val('31810000-0000-0000-0000-0000000000a3', $$ select public.dsr_report_foreman_profile('31810000-0000-0000-0000-00000000ffff')::text $$), '<null>', 'F1 an unknown report answers nothing');

-- ── the validator count: the only other validator is the foreman ────────────────────────────────────────────────────────────
-- org J: the Project Manager is the foreman and the author is an Engineer. A project control manager sees the report in the queue
-- but is not counted by the validator count, which reads the Admin's list (the quantity surveyor only).
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values ('31810000-0000-0000-0000-00000000000d', 'FM Count', 'IDR', 'UTC', true);
-- The Admin's list names the quantity surveyor only. The project control manager still reaches the queue (the screen rule names that job role
-- itself), but the validator count looks at the list, so the viewer is not counted and the project's own manager (the foreman) is the only counted validator.
update organizations set daily_report_validate_roles = array['quantity_surveyor'] where id = '31810000-0000-0000-0000-00000000000d';
insert into auth.users (id, email) values ('31810000-0000-0000-0000-0000000000d1', 'fm-j-pm@example.com'), ('31810000-0000-0000-0000-0000000000d3', 'fm-j-eng@example.com'), ('31810000-0000-0000-0000-0000000000d5', 'fm-j-sup@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31810000-0000-0000-0000-0000000000d1', '31810000-0000-0000-0000-00000000000d', 'FM J PM', 'fm-j-pm@example.com', 'Project Manager', 'active', 'project_manager'),
  ('31810000-0000-0000-0000-0000000000d3', '31810000-0000-0000-0000-00000000000d', 'FM J Eng', 'fm-j-eng@example.com', 'Engineer', 'active', null),
  ('31810000-0000-0000-0000-0000000000d5', '31810000-0000-0000-0000-00000000000d', 'FM J Control', 'fm-j-sup@example.com', 'Project Manager', 'active', 'project_control_manager');
insert into people (id, org_id, kind, name, profile_id) values ('31810000-0000-0000-0000-0000000000fd', '31810000-0000-0000-0000-00000000000d', 'own', 'FM J Foreman', '31810000-0000-0000-0000-0000000000d1');
insert into projects (id, org_id, name, status, project_manager_id) values ('31810000-0000-0000-0000-0000000000d9', '31810000-0000-0000-0000-00000000000d', 'FM Count Job', 'Ongoing Project', '31810000-0000-0000-0000-0000000000d1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31810000-0000-0000-0000-000000000421', '31810000-0000-0000-0000-00000000000d', '31810000-0000-0000-0000-0000000000d9', 'FM Count WO', 'Issued', 0, 'exclusive', 0);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at, foreman_person_id) values
  ('31810000-0000-0000-0000-000000000801', '31810000-0000-0000-0000-00000000000d', '31810000-0000-0000-0000-0000000000d9', '31810000-0000-0000-0000-000000000421', current_date - 1, '31810000-0000-0000-0000-0000000000d3', 'submitted', now(), '31810000-0000-0000-0000-0000000000fd'),
  ('31810000-0000-0000-0000-000000000802', '31810000-0000-0000-0000-00000000000d', '31810000-0000-0000-0000-0000000000d9', '31810000-0000-0000-0000-000000000421', current_date - 2, '31810000-0000-0000-0000-0000000000d3', 'submitted', now(), null);
select is(pg_temp.val('31810000-0000-0000-0000-0000000000d5', $$ select string_agg(report_id::text || '=' || waiting_for_validator::text, ',' order by report_id) from public.dsr_validation_queue() $$),
  '31810000-0000-0000-0000-000000000801=true,31810000-0000-0000-0000-000000000802=false',
  'F1 a report whose only other validator is the foreman shows that nobody can validate it');   -- mut:dsr_foreman_validator_count
select is(pg_temp.err('31810000-0000-0000-0000-0000000000d1', $$ select public.dsr_validate('31810000-0000-0000-0000-000000000802') $$), 'a photo of the paper form is required to validate',
  'F1 the Project Manager validates a report that does not name them, up to the photo rule');
select is(pg_temp.err('31810000-0000-0000-0000-0000000000d1', $$ select public.dsr_validate('31810000-0000-0000-0000-000000000801') $$), 'the foreman named on a report cannot validate it', 'F1 and not the one that names them');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000d1', $$ select count(*)::text from public.dsr_validation_queue() $$), '1', 'F1 the foreman''s queue holds the other report only');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000d5', $$ select count(*)::text from public.my_waiting_decisions() where kind = 'daily_report' $$), '2', 'F1 the project control manager''s waiting list holds both');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000d1', $$ select count(*)::text from public.my_waiting_decisions() where kind = 'daily_report' $$), '1', 'F1 the foreman''s waiting list holds the other report only');

-- org K: the only Admin is the foreman, so the route does not name Admin or Finance as a way to validate
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values ('31810000-0000-0000-0000-00000000000e', 'FM Admin Route', 'IDR', 'UTC', true);
insert into auth.users (id, email) values ('31810000-0000-0000-0000-0000000000e1', 'fm-k-admin@example.com'), ('31810000-0000-0000-0000-0000000000e3', 'fm-k-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31810000-0000-0000-0000-0000000000e1', '31810000-0000-0000-0000-00000000000e', 'FM K Admin', 'fm-k-admin@example.com', 'Admin', 'active', null),
  ('31810000-0000-0000-0000-0000000000e3', '31810000-0000-0000-0000-00000000000e', 'FM K Eng', 'fm-k-eng@example.com', 'Engineer', 'active', null);
insert into people (id, org_id, kind, name, profile_id) values ('31810000-0000-0000-0000-0000000000fe', '31810000-0000-0000-0000-00000000000e', 'own', 'FM K Foreman', '31810000-0000-0000-0000-0000000000e1');
insert into projects (id, org_id, name, status) values ('31810000-0000-0000-0000-0000000000ea', '31810000-0000-0000-0000-00000000000e', 'FM K Job', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31810000-0000-0000-0000-000000000431', '31810000-0000-0000-0000-00000000000e', '31810000-0000-0000-0000-0000000000ea', 'FM K WO', 'Issued', 0, 'exclusive', 0);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at, foreman_person_id) values
  ('31810000-0000-0000-0000-000000000901', '31810000-0000-0000-0000-00000000000e', '31810000-0000-0000-0000-0000000000ea', '31810000-0000-0000-0000-000000000431', current_date - 1, '31810000-0000-0000-0000-0000000000e3', 'submitted', now(), '31810000-0000-0000-0000-0000000000fe');
select is(pg_temp.val('31810000-0000-0000-0000-0000000000e3', $$ select public.get_dsr_validation_route('31810000-0000-0000-0000-000000000901')->>'route_kind' $$),
  'nobody', 'F1 the only Admin is the foreman: the route does not name Admin or Finance');   -- mut:dsr_route_foreman_admin

select * from finish();
rollback;
