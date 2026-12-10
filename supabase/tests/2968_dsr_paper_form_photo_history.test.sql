-- 2968_dsr_paper_form_photo_history.test.sql — #3297: removing a submitted report's paper-form photo
-- leaves a report-history entry that names who removed it, when, and which file.
-- Migration under test: 2968_dsr_paper_form_photo_history.sql.
-- Mutation check: drop the dsr_log call from dsr_remove_paper_form_photo -> the "in the report history"
-- assertions go red; log before the delete -> the refused-removal assertion goes red; log the whole path
-- instead of the file name -> the "names the file" assertion goes red.
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, default_currency, default_timezone) values
  ('29680000-0000-0000-0000-0000000000a1', 'PH Org', 'USD', 'UTC');
insert into auth.users (id, email) values
  ('29680000-0000-0000-0000-0000000000b1', 'ph-eng@example.com'),
  ('29680000-0000-0000-0000-0000000000b2', 'ph-admin@example.com'),
  ('29680000-0000-0000-0000-0000000000b3', 'ph-fin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29680000-0000-0000-0000-0000000000b1', '29680000-0000-0000-0000-0000000000a1', 'PH Engineer', 'ph-eng@example.com', 'Engineer', 'active'),
  ('29680000-0000-0000-0000-0000000000b2', '29680000-0000-0000-0000-0000000000a1', 'PH Admin', 'ph-admin@example.com', 'Admin', 'active'),
  ('29680000-0000-0000-0000-0000000000b3', '29680000-0000-0000-0000-0000000000a1', 'PH Finance', 'ph-fin@example.com', 'Finance', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('29680000-0000-0000-0000-0000000000c1', '29680000-0000-0000-0000-0000000000a1', 'PH Contract', 'Ongoing Project', 'USD');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29680000-0000-0000-0000-0000000000e1', '29680000-0000-0000-0000-0000000000a1', '29680000-0000-0000-0000-0000000000c1', 'PH WO', 'Issued', 10000, 'exclusive', 0);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"29680000-0000-0000-0000-0000000000b1","role":"authenticated"}';
insert into ids select 'r1', public.dsr_save_draft(jsonb_build_object('work_order_id', '29680000-0000-0000-0000-0000000000e1', 'work_date', '2026-03-10'));
reset role;

-- Three paper-form photos on a submitted report: two by the author, one by the Admin (written as the owner;
-- 2938 proves the upload rule and 2944 proves the removal rule).
insert into storage.objects (bucket_id, name, owner) select 'site-report-photos',
  '29680000-0000-0000-0000-0000000000a1/' || (select v from ids where k='r1') || '/29680000-0000-0000-00000000000' || n || '/form-' || n || '.jpg',
  '29680000-0000-0000-0000-0000000000b1' from generate_series(1,3) n;
insert into dsr_photos (org_id, report_id, kind, file_path, uploaded_by_id)
  select '29680000-0000-0000-0000-0000000000a1', (select v from ids where k='r1'), 'paper_form',
    '29680000-0000-0000-0000-0000000000a1/' || (select v from ids where k='r1') || '/29680000-0000-0000-00000000000' || n || '/form-' || n || '.jpg',
    case when n = 3 then '29680000-0000-0000-0000-0000000000b2'::uuid else '29680000-0000-0000-0000-0000000000b1'::uuid end
  from generate_series(1,3) n;
update daily_site_reports set status = 'submitted' where id = (select v from ids where k='r1');

-- The uploader removes their own photo: the report history says who, when and which file.
set local role authenticated;
set local request.jwt.claims = '{"sub":"29680000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select lives_ok($$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where file_path like '%form-1.jpg')) $$,
  'the uploader removes a paper-form photo from a submitted report');
select is((select count(*)::int from dsr_events e where e.report_id = (select v from ids where k='r1') and e.action = 'photo_removed'),
  1, '#3297 the removal is in the report history');
select is((select e.actor_id from dsr_events e where e.report_id = (select v from ids where k='r1') and e.action = 'photo_removed'),
  '29680000-0000-0000-0000-0000000000b1'::uuid, '#3297 the entry names who removed it');
select is((select e.reason from dsr_events e where e.report_id = (select v from ids where k='r1') and e.action = 'photo_removed'),
  'form-1.jpg', '#3297 the entry names the file, not the whole path');
select is((select count(*)::int from dsr_events e where e.report_id = (select v from ids where k='r1')
  and e.action = 'photo_removed' and e.at >= now() - interval '1 minute'),
  1, '#3297 the entry is stamped with the moment of removal');

-- A refused removal leaves no entry.
set local request.jwt.claims = '{"sub":"29680000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select throws_ok($$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where file_path like '%form-2.jpg')) $$, '42501', null,
  'a member who is neither uploader nor Admin cannot remove it');
select is((select count(*)::int from dsr_events e where e.report_id = (select v from ids where k='r1') and e.action = 'photo_removed'),
  1, '#3297 a refused removal leaves no history entry');

-- An Admin removes another member's photo: the entry names the Admin and that file.
set local request.jwt.claims = '{"sub":"29680000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select lives_ok($$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where file_path like '%form-2.jpg')) $$,
  'an Admin removes another member''s paper-form photo');
select is((select e.actor_id from dsr_events e where e.report_id = (select v from ids where k='r1') and e.action = 'photo_removed'
  order by e.at desc, e.id desc limit 1),
  '29680000-0000-0000-0000-0000000000b2'::uuid, '#3297 the Admin''s removal names the Admin');
select is((select e.reason from dsr_events e where e.report_id = (select v from ids where k='r1') and e.action = 'photo_removed'
  order by e.at desc, e.id desc limit 1),
  'form-2.jpg', '#3297 the Admin''s entry names the second file');

-- The last paper-form photo cannot be removed, and the refusal leaves no entry.
select throws_ok($$ select public.dsr_remove_paper_form_photo((select id from dsr_photos where file_path like '%form-3.jpg')) $$, '23514',
  'a submitted report keeps one paper-form photo', 'the last paper-form photo cannot be removed');
select is((select count(*)::int from dsr_events e where e.report_id = (select v from ids where k='r1') and e.action = 'photo_removed'),
  2, '#3297 the kept photo''s refusal leaves no history entry');

select * from finish();
rollback;
