-- 2944_incident_video_type_paper_form_remove.test.sql
-- Migration under test: 2944_incident_video_type_paper_form_remove.sql.
-- Mutation check: drop the extension test in guard_incident_file_size -> the "video type on a photo name" assertion goes red;
-- drop the "another paper form exists" test in dsr_remove_paper_form_photo -> the "keeps one" assertion goes red;
-- drop the uploader/Admin test -> the "other member" assertion goes red.
begin;
-- Match the Storage API session while still exercising authenticated RLS.
set local storage.allow_delete_query = 'true';
create extension if not exists pgtap;
select plan(10);

select ok(not has_function_privilege('anon', 'public.dsr_remove_paper_form_photo(uuid)', 'execute'),
  'anonymous callers cannot execute the removal action');
select ok(not has_function_privilege('authenticated', 'public.guard_incident_file_size(text)', 'execute'),
  'the size guard is called through the attachment trigger only');

insert into organizations (id, name, default_currency, default_timezone) values
  ('29440000-0000-0000-0000-0000000000a1', 'PR Org', 'USD', 'UTC');
insert into auth.users (id, email) values
  ('29440000-0000-0000-0000-0000000000b1', 'pr-eng@example.com'),
  ('29440000-0000-0000-0000-0000000000b2', 'pr-admin@example.com'),
  ('29440000-0000-0000-0000-0000000000b3', 'pr-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29440000-0000-0000-0000-0000000000b1', '29440000-0000-0000-0000-0000000000a1', 'PR Engineer', 'pr-eng@example.com', 'Engineer', 'active'),
  ('29440000-0000-0000-0000-0000000000b2', '29440000-0000-0000-0000-0000000000a1', 'PR Admin', 'pr-admin@example.com', 'Admin', 'active'),
  ('29440000-0000-0000-0000-0000000000b3', '29440000-0000-0000-0000-0000000000a1', 'PR Other', 'pr-other@example.com', 'Finance', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('29440000-0000-0000-0000-0000000000c1', '29440000-0000-0000-0000-0000000000a1', 'PR Contract', 'Ongoing Project', 'USD');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29440000-0000-0000-0000-0000000000e1', '29440000-0000-0000-0000-0000000000a1', '29440000-0000-0000-0000-0000000000c1', 'WO', 'Issued', 10000, 'exclusive', 0);

-- ── incident: a video type needs a video file name ──
insert into incident_reports (id, org_id, incident_date, type, severity, project_id, reported_by) values
  ('29440000-0000-0000-0000-000000000a01', '29440000-0000-0000-0000-0000000000a1', '2026-12-01', 'Defect', 'Low',
   '29440000-0000-0000-0000-0000000000c1', '29440000-0000-0000-0000-0000000000b1');
insert into storage.objects (bucket_id, name, metadata) values
  ('incident-files', '29440000-0000-0000-0000-0000000000a1/29440000-0000-0000-0000-000000000a01/o1/fake.png',
   jsonb_build_object('size', 40 * 1024 * 1024, 'mimetype', 'video/mp4')),
  ('incident-files', '29440000-0000-0000-0000-0000000000a1/29440000-0000-0000-0000-000000000a01/o2/clip.MOV',
   jsonb_build_object('size', 40 * 1024 * 1024, 'mimetype', 'video/quicktime'));
select throws_ok(
  $$ insert into incident_files (id, incident_id, kind, file_path) values ('29440000-0000-0000-0000-000000000f01',
     '29440000-0000-0000-0000-000000000a01', 'at_raise', '29440000-0000-0000-0000-0000000000a1/29440000-0000-0000-0000-000000000a01/o1/fake.png') $$,
  '23514', 'an attachment can be at most 15 MB', 'a video type on a photo file name gets the 15 MB cap');
select lives_ok(
  $$ insert into incident_files (id, incident_id, kind, file_path) values ('29440000-0000-0000-0000-000000000f02',
     '29440000-0000-0000-0000-000000000a01', 'at_raise', '29440000-0000-0000-0000-0000000000a1/29440000-0000-0000-0000-000000000a01/o2/clip.MOV') $$,
  'a real video name keeps the 50 MB cap');

-- ── submitted report: remove a paper-form photo ──
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"29440000-0000-0000-0000-0000000000b1","role":"authenticated"}';
insert into ids select 'r1', public.dsr_save_draft(jsonb_build_object('work_order_id', '29440000-0000-0000-0000-0000000000e1', 'work_date', '2026-03-10'));
reset role;
-- rows written as owner (the object-before-row order is proven by 2938); two paper forms by the author, one by the Admin
insert into storage.objects (bucket_id, name, owner) select 'site-report-photos',
  '29440000-0000-0000-0000-0000000000a1/' || (select v from ids where k='r1') || '/29440000-0000-0000-0000-00000000000' || n || '/f.jpg',
  '29440000-0000-0000-0000-0000000000b1' from generate_series(1,3) n;
insert into dsr_photos (org_id, report_id, kind, file_path, uploaded_by_id)
  select '29440000-0000-0000-0000-0000000000a1', (select v from ids where k='r1'), 'paper_form',
    '29440000-0000-0000-0000-0000000000a1/' || (select v from ids where k='r1') || '/29440000-0000-0000-0000-00000000000' || n || '/f.jpg',
    case when n = 3 then '29440000-0000-0000-0000-0000000000b2'::uuid else '29440000-0000-0000-0000-0000000000b1'::uuid end
  from generate_series(1,3) n;
update daily_site_reports set status = 'submitted' where id = (select v from ids where k='r1');

set local role authenticated;
set local request.jwt.claims = '{"sub":"29440000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select throws_ok($$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where file_path like '%00001/f.jpg')) $$, '42501', null,
  'a member who is neither uploader nor Admin cannot remove it');
set local request.jwt.claims = '{"sub":"29440000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select lives_ok($$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where file_path like '%00001/f.jpg')) $$,
  'the uploader removes their paper-form photo from a submitted report');
select is((select count(*) from storage.objects where bucket_id = 'site-report-photos' and name like '%00001/f.jpg')::int,
  1, 'the stored object is still there until deleted');
delete from storage.objects where bucket_id = 'site-report-photos' and name like '%00001/f.jpg';
select is((select count(*) from storage.objects where bucket_id = 'site-report-photos' and name like '%00001/f.jpg')::int, 0,
  'then the uploader deletes the unreferenced object');
-- Admin removes the Admin's own... then the author's second; the last one is kept
set local request.jwt.claims = '{"sub":"29440000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select lives_ok($$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where file_path like '%00002/f.jpg')) $$,
  'an Admin removes another member''s paper-form photo');
select throws_ok($$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where file_path like '%00003/f.jpg')) $$, '23514',
  'a submitted report keeps one paper-form photo', 'the last paper-form photo cannot be removed');

select * from finish();
rollback;
