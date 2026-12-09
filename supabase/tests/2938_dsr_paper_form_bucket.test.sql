-- 2938_dsr_paper_form_bucket.test.sql — #3162: who may upload a paper-form photo to a report (bucket policy storage_objects_site_report_photo_write).
-- Migration under test: 2938_dsr_paper_form_photo_after_submit.sql. The object is written before its row, so these insert into storage.objects as the caller.
begin;
create extension if not exists pgtap;
select plan(8);

insert into organizations (id, name, default_currency, default_timezone) values
  ('29380000-0000-0000-0000-0000000000a1', 'PB Org A', 'USD', 'UTC'),
  ('29380000-0000-0000-0000-0000000000a2', 'PB Org B', 'USD', 'UTC');
insert into auth.users (id, email) values
  ('29380000-0000-0000-0000-0000000000b1', 'pb-eng@example.com'),
  ('29380000-0000-0000-0000-0000000000b2', 'pb-pm@example.com'),
  ('29380000-0000-0000-0000-0000000000b3', 'pb-fin@example.com'),
  ('29380000-0000-0000-0000-0000000000b5', 'pb-foreign@example.com'),
  ('29380000-0000-0000-0000-0000000000b6', 'pb-field@example.com'),
  ('29380000-0000-0000-0000-0000000000b7', 'pb-qs@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29380000-0000-0000-0000-0000000000b1', '29380000-0000-0000-0000-0000000000a1', 'PB Engineer', 'pb-eng@example.com', 'Engineer', 'active'),
  ('29380000-0000-0000-0000-0000000000b2', '29380000-0000-0000-0000-0000000000a1', 'PB PM', 'pb-pm@example.com', 'Project Manager', 'active'),
  ('29380000-0000-0000-0000-0000000000b3', '29380000-0000-0000-0000-0000000000a1', 'PB Finance', 'pb-fin@example.com', 'Finance', 'active'),
  ('29380000-0000-0000-0000-0000000000b5', '29380000-0000-0000-0000-0000000000a2', 'PB Foreign', 'pb-foreign@example.com', 'Engineer', 'active'),
  ('29380000-0000-0000-0000-0000000000b6', '29380000-0000-0000-0000-0000000000a1', 'PB Field', 'pb-field@example.com', 'Engineer', 'active'),
  ('29380000-0000-0000-0000-0000000000b7', '29380000-0000-0000-0000-0000000000a1', 'PB QS', 'pb-qs@example.com', 'Engineer', 'active');
update profiles set built_in_role = 'field_user' where id = '29380000-0000-0000-0000-0000000000b6';
update profiles set built_in_role = 'quantity_surveyor' where id = '29380000-0000-0000-0000-0000000000b7';
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('29380000-0000-0000-0000-0000000000c1', '29380000-0000-0000-0000-0000000000a1', 'PB Contract', 'Ongoing Project', 'USD', '29380000-0000-0000-0000-0000000000b2');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29380000-0000-0000-0000-0000000000e1', '29380000-0000-0000-0000-0000000000a1', '29380000-0000-0000-0000-0000000000c1', 'WO one', 'Issued', 10000, 'exclusive', 0);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"29380000-0000-0000-0000-0000000000b1","role":"authenticated"}';
insert into ids select 'r1', public.dsr_save_draft(jsonb_build_object('work_order_id', '29380000-0000-0000-0000-0000000000e1', 'work_date', '2026-03-10', 'start_time', '07:00', 'end_time', '15:00'));  -- hours, so the report is not empty (1620)

create function pg_temp.up(p_org text, p_name text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner)
  select 'site-report-photos', p_org || '/' || (select v from ids where k = 'r1') || '/' || p_name, auth.uid() $$;
grant execute on function pg_temp.up(text, text) to authenticated;

select lives_ok($$select pg_temp.up('29380000-0000-0000-0000-0000000000a1', '29380000-0000-0000-0000-000000000001/draft.jpg')$$,
  '#3162 the author uploads to their draft report');
select public.dsr_submit((select v from ids where k = 'r1'));
select lives_ok($$select pg_temp.up('29380000-0000-0000-0000-0000000000a1', '29380000-0000-0000-0000-000000000002/form.jpg')$$,
  '#3162 the author uploads the paper-form photo to a submitted report');
set local request.jwt.claims = '{"sub":"29380000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select lives_ok($$select pg_temp.up('29380000-0000-0000-0000-0000000000a1', '29380000-0000-0000-0000-000000000003/form.jpg')$$,
  '#3162 the project manager who may enter reports uploads it too');
set local request.jwt.claims = '{"sub":"29380000-0000-0000-0000-0000000000b7","role":"authenticated"}';
select lives_ok($$select pg_temp.up('29380000-0000-0000-0000-0000000000a1', '29380000-0000-0000-0000-000000000008/form.jpg')$$,
  '#3297 a quantity surveyor (a report-enterer job role, not the author) uploads it as authenticated');
set local request.jwt.claims = '{"sub":"29380000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select throws_ok($$select pg_temp.up('29380000-0000-0000-0000-0000000000a1', '29380000-0000-0000-0000-000000000004/form.jpg')$$, '42501', null,
  '#3162 a member who may not enter reports cannot upload to a submitted report');
set local request.jwt.claims = '{"sub":"29380000-0000-0000-0000-0000000000b5","role":"authenticated"}';
select throws_ok($$select pg_temp.up('29380000-0000-0000-0000-0000000000a1', '29380000-0000-0000-0000-000000000005/form.jpg')$$, '42501', null,
  '#3162 another organisation cannot upload under the report path');
select throws_ok($$select pg_temp.up('29380000-0000-0000-0000-0000000000a2', '29380000-0000-0000-0000-000000000006/form.jpg')$$, '42501', null,
  '#3162 another organisation cannot upload to this report under its own org path');
set local request.jwt.claims = '{"sub":"29380000-0000-0000-0000-0000000000b6","role":"authenticated"}';
select throws_ok($$select pg_temp.up('29380000-0000-0000-0000-0000000000a1', '29380000-0000-0000-0000-000000000007/form.jpg')$$, '42501', null,
  '#3162 a field account is refused');

select * from finish();
rollback;
