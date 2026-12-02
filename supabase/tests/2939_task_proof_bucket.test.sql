-- 2939_task_proof_bucket.test.sql — #3123: the task-proofs bucket takes email files and still refuses the rest; org path scope holds.
-- Migration under test: 2939_task_proof_email_files.sql. Size and type caps are enforced by Storage from the bucket row, so they are read from it.
begin;
create extension if not exists pgtap;
select plan(8);

select is((select public from storage.buckets where id = 'task-proofs'), false, '#3123 the bucket is private');
select is((select file_size_limit from storage.buckets where id = 'task-proofs'), 15728640::bigint, '#3123 the cap is 15 MiB');
select ok((select allowed_mime_types @> array['message/rfc822','application/vnd.ms-outlook','application/pdf','image/png'] from storage.buckets where id = 'task-proofs'),
  '#3123 .eml, .msg, PDF and images are allowed');
select ok(not (select allowed_mime_types && array['text/html','image/svg+xml','application/javascript','application/x-msdownload'] from storage.buckets where id = 'task-proofs'),
  '#3123 script-capable types stay refused');

insert into organizations (id, name, default_currency, default_timezone) values
  ('29390000-0000-0000-0000-0000000000a1', 'TP Org A', 'USD', 'UTC'),
  ('29390000-0000-0000-0000-0000000000a2', 'TP Org B', 'USD', 'UTC');
insert into auth.users (id, email) values
  ('29390000-0000-0000-0000-0000000000b1', 'tp-pm@example.com'),
  ('29390000-0000-0000-0000-0000000000b2', 'tp-foreign@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29390000-0000-0000-0000-0000000000b1', '29390000-0000-0000-0000-0000000000a1', 'TP PM', 'tp-pm@example.com', 'Project Manager', 'active'),
  ('29390000-0000-0000-0000-0000000000b2', '29390000-0000-0000-0000-0000000000a2', 'TP Foreign', 'tp-foreign@example.com', 'Project Manager', 'active');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('29390000-0000-0000-0000-0000000000c1', '29390000-0000-0000-0000-0000000000a1', 'TP Project', 'Ongoing Project', 'USD', '29390000-0000-0000-0000-0000000000b1');
insert into tasks (id, org_id, project_id, name, status) values
  ('29390000-0000-0000-0000-0000000000d1', '29390000-0000-0000-0000-0000000000a1', '29390000-0000-0000-0000-0000000000c1', 'TP task', 'To Do');

set local role authenticated;
set local request.jwt.claims = '{"sub":"29390000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select lives_ok($$insert into storage.objects (bucket_id, name, owner) values
  ('task-proofs', '29390000-0000-0000-0000-0000000000a1/29390000-0000-0000-0000-0000000000d1/29390000-0000-0000-0000-000000000001/mail.eml', auth.uid())$$,
  '#3123 a manager uploads a proof under their org and task');
select throws_ok($$insert into storage.objects (bucket_id, name, owner) values
  ('task-proofs', '29390000-0000-0000-0000-0000000000a2/29390000-0000-0000-0000-0000000000d1/29390000-0000-0000-0000-000000000002/mail.eml', auth.uid())$$,
  '42501', null, '#3123 a proof under another organisation''s path is refused');
set local request.jwt.claims = '{"sub":"29390000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select throws_ok($$insert into storage.objects (bucket_id, name, owner) values
  ('task-proofs', '29390000-0000-0000-0000-0000000000a1/29390000-0000-0000-0000-0000000000d1/29390000-0000-0000-0000-000000000003/mail.eml', auth.uid())$$,
  '42501', null, '#3123 another organisation cannot upload a proof to this task');
select is((select count(*)::int from storage.objects where bucket_id = 'task-proofs'), 0, '#3123 another organisation reads no proof');

select * from finish();
rollback;
