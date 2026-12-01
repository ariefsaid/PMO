-- LOCAL ONLY (#3121). Times the three clearance reads (people list summary, due batch, one person's checklist) at the size of
-- a contractor organisation: 150 people, 12 checklist items (9 tied to a document type, one of the three types medical), about 60% ticked.
-- Run as the HR Officer job role and as an Admin, so the two can be compared. Everything is rolled back; invented names only.
--   scripts/with-db-lock.sh bash -c 'supabase db reset && psql "$LOCAL_DB_URL" -f scripts/perf/clearance-explain.sql'
\set ON_ERROR_STOP on
\timing on
begin;
insert into auth.users (id, email) values ('c1ea0000-0000-0000-0000-0000000000a1', 'clr-admin@example.com'), ('c1ea0000-0000-0000-0000-0000000000a2', 'clr-hr@example.com');
insert into public.profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('c1ea0000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'Clr Admin', 'clr-admin@example.com', 'Admin', 'active', null),
  ('c1ea0000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000001', 'Clr HR', 'clr-hr@example.com', 'Engineer', 'active', 'hr_officer');
insert into public.people (id, org_id, code, name)
select md5('clr-p-' || n)::uuid, '00000000-0000-0000-0000-000000000001', 'CLR-' || n, 'Clearance person ' || n from generate_series(1, 150) n;
insert into public.document_types (id, org_id, name, applies_to, is_medical) values
  (md5('clr-t1')::uuid, '00000000-0000-0000-0000-000000000001', 'Clr site pass', 'person', false),
  (md5('clr-t2')::uuid, '00000000-0000-0000-0000-000000000001', 'Clr safety licence', 'person', false),
  (md5('clr-t3')::uuid, '00000000-0000-0000-0000-000000000001', 'Clr medical check', 'person', true);
insert into public.clearance_items (id, org_id, name, is_required, sort_order, document_type_id, target_days)
select md5('clr-i-' || n)::uuid, '00000000-0000-0000-0000-000000000001', 'Clr item ' || n, n % 4 <> 0, n,
       case when n >= 4 then md5('clr-t' || (1 + (n - 4) % 3))::uuid end, case when n % 3 = 0 then 14 end
  from generate_series(1, 12) n;
insert into public.person_clearances (person_id, item_id, done_on, expires_on)
select md5('clr-p-' || p)::uuid, md5('clr-i-' || i)::uuid, current_date - 5, case when i % 5 = 0 then current_date + 200 end
  from generate_series(1, 150) p, generate_series(1, 3) i where (p + i) % 5 < 3;
insert into public.expiry_documents (subject_kind, person_id, type_id, expires_on, is_medical, medical_status)
select 'person', md5('clr-p-' || p)::uuid, md5('clr-t' || t)::uuid, current_date + 90, t = 3, case when t = 3 then 'fit' end
  from generate_series(1, 150) p, generate_series(1, 3) t where (p + t) % 5 < 3;
analyze public.people; analyze public.person_clearances; analyze public.expiry_documents; analyze public.clearance_items;

\echo '## HR Officer job role'
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1ea0000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
explain (analyze, costs off, timing off, summary on) select count(*) from public.person_clearance_summary();
explain (analyze, costs off, timing off, summary on) select count(*) from public.person_clearance_due();
explain (analyze, costs off, timing off, summary on) select count(*) from public.person_clearance_items(md5('clr-p-1')::uuid);
reset role;

\echo '## Admin'
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1ea0000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
explain (analyze, costs off, timing off, summary on) select count(*) from public.person_clearance_summary();
explain (analyze, costs off, timing off, summary on) select count(*) from public.person_clearance_due();
explain (analyze, costs off, timing off, summary on) select count(*) from public.person_clearance_items(md5('clr-p-1')::uuid);
reset role;
rollback;
