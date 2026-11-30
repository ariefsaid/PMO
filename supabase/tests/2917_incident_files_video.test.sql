-- 2917_incident_files_video.test.sql — #3235: issue attachments accept video as proof.
-- Migration under test: 2917_incident_files_video.sql.
-- Mutation check: drop the size rule from guard_incident_file (or make guard_incident_file_size return
-- early) and the four refusal assertions go red; restore the 15 MB-only bucket row and the bucket
-- assertions go red.
-- Orgs: A (the issue's org) and B (a second org, for the storage-path shape). The row writes here run as
-- the table owner (no JWT), which is the guard's org-stamping path; the size rule binds on both paths.
begin;
create extension if not exists pgtap;
select plan(8);

insert into organizations (id, name, default_currency) values
  ('28770000-0000-0000-0000-00000000000a', 'Video Org A', 'IDR'),
  ('28770000-0000-0000-0000-00000000000b', 'Video Org B', 'IDR');
insert into auth.users (id, email) values
  ('28770000-0000-0000-0000-0000000000a1', 'vid-reporter@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28770000-0000-0000-0000-0000000000a1', '28770000-0000-0000-0000-00000000000a', 'Vid Reporter', 'vid-reporter@example.com', 'Engineer', 'active');
insert into projects (id, org_id, name, status) values
  ('28770000-0000-0000-0000-0000000000d1', '28770000-0000-0000-0000-00000000000a', 'Video Site', 'Ongoing Project');
insert into incident_reports (id, org_id, incident_date, type, severity, project_id, reported_by) values
  ('28770000-0000-0000-0000-000000000a01', '28770000-0000-0000-0000-00000000000a', '2026-12-01', 'Defect', 'Low',
   '28770000-0000-0000-0000-0000000000d1', '28770000-0000-0000-0000-0000000000a1');

-- ── the bucket takes video and its ceiling is the 50 MB one ─────────────────────────────────────────
select is(
  (select allowed_mime_types @> array['video/mp4','video/quicktime','video/webm']
     from storage.buckets where id = 'incident-files'), true,
  'the incident-files bucket accepts the common phone-camera video formats');
select is((select file_size_limit from storage.buckets where id = 'incident-files'), 52428800::bigint,
  'the incident-files bucket ceiling is 50 MB');

-- ── evidence objects at the size rules' edges ───────────────────────────────────────────────────────
insert into storage.objects (bucket_id, name, metadata) values
  ('incident-files', '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o1/clip-ok.mp4',
   jsonb_build_object('size', 45 * 1024 * 1024, 'mimetype', 'video/mp4')),
  ('incident-files', '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o2/clip-big.mp4',
   jsonb_build_object('size', 51 * 1024 * 1024, 'mimetype', 'video/mp4')),
  ('incident-files', '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o3/photo-ok.png',
   jsonb_build_object('size', 14 * 1024 * 1024, 'mimetype', 'image/png')),
  ('incident-files', '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o5/photo-big.png',
   jsonb_build_object('size', 16 * 1024 * 1024, 'mimetype', 'image/png')),
  ('incident-files', '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o6/scan-big.pdf',
   jsonb_build_object('size', 20 * 1024 * 1024, 'mimetype', 'application/pdf'));

-- A clip inside the video cap records as proof.
insert into incident_files (id, incident_id, kind, file_path) values
  ('28770000-0000-0000-0000-000000000f01', '28770000-0000-0000-0000-000000000a01', 'at_raise',
   '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o1/clip-ok.mp4');
select ok(true, 'a video clip within the cap records as evidence');

select throws_ok(
  $$ insert into incident_files (id, incident_id, kind, file_path) values (
       '28770000-0000-0000-0000-000000000f02', '28770000-0000-0000-0000-000000000a01', 'at_raise',
       '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o2/clip-big.mp4') $$,
  '23514', 'a video can be at most 50 MB',
  'a clip over the 50 MB cap is refused');

select throws_ok(
  $$ insert into incident_files (id, incident_id, kind, file_path) values (
       '28770000-0000-0000-0000-000000000f03', '28770000-0000-0000-0000-000000000a01', 'at_raise',
       '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o5/photo-big.png') $$,
  '23514', 'an attachment can be at most 15 MB',
  'a photo over its 15 MB cap is refused even though the bucket grew');

select throws_ok(
  $$ insert into incident_files (id, incident_id, kind, file_path) values (
       '28770000-0000-0000-0000-000000000f04', '28770000-0000-0000-0000-000000000a01', 'at_raise',
       '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o6/scan-big.pdf') $$,
  '23514', 'an attachment can be at most 15 MB',
  'a PDF keeps its 15 MB cap');

select lives_ok(
  $$ insert into incident_files (id, incident_id, kind, file_path) values (
       '28770000-0000-0000-0000-000000000f05', '28770000-0000-0000-0000-000000000a01', 'at_raise',
       '28770000-0000-0000-0000-00000000000a/28770000-0000-0000-0000-000000000a01/o3/photo-ok.png') $$,
  'a photo within its 15 MB cap still records');

-- The per-type rule is a function no client may call.
select is(has_function_privilege('authenticated', 'public.guard_incident_file_size(text)', 'EXECUTE'), false,
  'the size rule is not client-executable');

rollback;
