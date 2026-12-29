-- 3121_clearance_summary_medical_right.test.sql — #3856 (migration 3121): a required checklist item linked to a medical document type.
-- AC-CMR-001 what each role reads while the document is live: the person's checklist, the list and the manpower need counts.
-- AC-CMR-002 the same after the document expires. AC-CMR-003 the checklist carries the date and the state only.
-- AC-CMR-004 a non-medical document and a read without a signed-in person answer as before.
-- AC-CMR-005 the mutation check: without the condition of 3121 (the 2901 body) the manpower counts of a role without the right change.
begin;
create extension if not exists pgtap;
select plan(26);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31210000-0000-0000-0000-00000000000a', 'CMR Org', 'IDR', 'UTC', true);
insert into auth.users (id, email)
select ('31210000-0000-0000-0000-0000000000' || k)::uuid, 'cmr-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31210000-0000-0000-0000-0000000000a1', '31210000-0000-0000-0000-00000000000a', 'Admin',      'cmr-a1@example.com', 'Admin', 'active', null),
  ('31210000-0000-0000-0000-0000000000a2', '31210000-0000-0000-0000-00000000000a', 'HR officer', 'cmr-a2@example.com', 'Engineer', 'active', 'hr_officer'),
  ('31210000-0000-0000-0000-0000000000a3', '31210000-0000-0000-0000-00000000000a', 'HR manager', 'cmr-a3@example.com', 'Project Manager', 'active', 'hr_manager'),
  ('31210000-0000-0000-0000-0000000000a4', '31210000-0000-0000-0000-00000000000a', 'PM',         'cmr-a4@example.com', 'Project Manager', 'active', null),
  ('31210000-0000-0000-0000-0000000000a5', '31210000-0000-0000-0000-00000000000a', 'PM manager', 'cmr-a5@example.com', 'Project Manager', 'active', null),
  ('31210000-0000-0000-0000-0000000000a6', '31210000-0000-0000-0000-00000000000a', 'Finance',    'cmr-a6@example.com', 'Finance', 'active', null),
  ('31210000-0000-0000-0000-0000000000a7', '31210000-0000-0000-0000-00000000000a', 'Executive',  'cmr-a7@example.com', 'Executive', 'active', null),
  ('31210000-0000-0000-0000-0000000000a8', '31210000-0000-0000-0000-00000000000a', 'Engineer',   'cmr-a8@example.com', 'Engineer', 'active', null);
-- a5 is the worker's direct manager, who reads the worker's other documents but not the medical one.
insert into people (id, org_id, code, name, manager_id) values
  ('31210000-0000-0000-0000-0000000000c1', '31210000-0000-0000-0000-00000000000a', 'W1', 'Worker one', '31210000-0000-0000-0000-0000000000a5'),
  ('31210000-0000-0000-0000-0000000000c2', '31210000-0000-0000-0000-00000000000a', 'W2', 'Worker two', null);
insert into document_types (id, org_id, name, applies_to, is_medical) values
  ('31210000-0000-0000-0000-0000000000b1', '31210000-0000-0000-0000-00000000000a', 'Medical check', 'person', true),
  ('31210000-0000-0000-0000-0000000000b2', '31210000-0000-0000-0000-00000000000a', 'Site pass', 'person', false);
insert into expiry_documents (org_id, subject_kind, person_id, type_id, issued_on, expires_on, medical_status) values
  ('31210000-0000-0000-0000-00000000000a', 'person', '31210000-0000-0000-0000-0000000000c1', '31210000-0000-0000-0000-0000000000b1', current_date - 100, current_date + 400, 'unfit'),
  ('31210000-0000-0000-0000-00000000000a', 'person', '31210000-0000-0000-0000-0000000000c1', '31210000-0000-0000-0000-0000000000b2', current_date - 100, current_date + 400, null);
insert into projects (id, org_id, name, status) values
  ('31210000-0000-0000-0000-0000000000d1', '31210000-0000-0000-0000-00000000000a', 'CMR Site', 'Ongoing Project');
insert into cost_disciplines (id, org_id, code, name) values
  ('31210000-0000-0000-0000-000000000e01', '31210000-0000-0000-0000-00000000000a', 'WLD', 'Welder');
insert into manpower_needs (id, org_id, project_id, discipline_id, headcount, needed_by) values
  ('31210000-0000-0000-0000-000000000f01', '31210000-0000-0000-0000-00000000000a', '31210000-0000-0000-0000-0000000000d1', '31210000-0000-0000-0000-000000000e01', 2, current_date + 14);
insert into manpower_need_people (org_id, need_id, person_id) values
  ('31210000-0000-0000-0000-00000000000a', '31210000-0000-0000-0000-000000000f01', '31210000-0000-0000-0000-0000000000c1'),
  ('31210000-0000-0000-0000-00000000000a', '31210000-0000-0000-0000-000000000f01', '31210000-0000-0000-0000-0000000000c2');

create function pg_temp.val(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"sub":"31210000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  return v;
end $$;

-- The link itself, made by the signed-in Admin. An earlier record on the item keeps its note, reference and file, and none may show.
select is(pg_temp.val('a1', $$with i as (insert into clearance_items (name, document_type_id) values ('Medical', '31210000-0000-0000-0000-0000000000b1') returning document_type_id) select document_type_id::text from i$$),
  '31210000-0000-0000-0000-0000000000b1', 'AC-CMR-001 an Admin links an item to a medical document type');
insert into person_clearances (org_id, person_id, item_id, done_on, note, reference, file_path)
select org_id, '31210000-0000-0000-0000-0000000000c1', id, current_date - 200, 'light duty only', 'REF-1',
       org_id || '/clearance/31210000-0000-0000-0000-0000000000c1/31210000-0000-0000-0000-0000000000f9/result.pdf'
  from clearance_items where org_id = '31210000-0000-0000-0000-00000000000a';

-- One line per role: the person's checklist state | done of required for the person | people cleared on the whole list | need: filled, in progress.
create function pg_temp.sees(p_user text) returns text language sql as $$
  select coalesce(pg_temp.val(p_user, 'select state from person_clearance_items(''31210000-0000-0000-0000-0000000000c1'')'), 'none')
    || '|' || coalesce(pg_temp.val(p_user, 'select satisfied_count || ''/'' || required_count from person_clearance_summary() where person_id = ''31210000-0000-0000-0000-0000000000c1'''), 'none')
    || '|' || pg_temp.val(p_user, 'select count(*) filter (where cleared) from person_clearance_summary()')
    || '|' || pg_temp.val(p_user, 'select coalesce(filled::text, ''-'') || '','' || coalesce(in_progress::text, ''-'') from manpower_need_progress()')
$$;

-- AC-CMR-001 while the document is live
select is(pg_temp.sees('a1'), 'done|1/1|1|1,1', 'AC-CMR-001 Admin (medical right): done, cleared and filled');
select is(pg_temp.sees('a2'), 'done|1/1|1|1,1', 'AC-CMR-001 HR Officer (medical right): done, cleared and filled');
select is(pg_temp.sees('a3'), 'done|1/1|1|1,1', 'AC-CMR-001 HR Manager (medical right): done, cleared and filled');
select is(pg_temp.sees('a4'), 'missing|0/1|0|0,2', 'AC-CMR-001 Project Manager (no medical right): not done, and the need count agrees');
select is(pg_temp.sees('a5'), 'missing|0/1|0|0,2', 'AC-CMR-001 the direct manager (no medical right): not done, and the need count agrees');
select is(pg_temp.sees('a6'), 'missing|0/1|0|0,2', 'AC-CMR-001 Finance (no medical right): not done, and the need count agrees');
select is(pg_temp.sees('a7'), 'missing|0/1|0|0,2', 'AC-CMR-001 Executive (no medical right): not done, and the need count agrees');
select is(pg_temp.sees('a8'), 'none|none|0|-,-', 'AC-CMR-001 Engineer (no medical right): no checklist and no clearance counts');

-- AC-CMR-003 the date and the state only
select is(pg_temp.val('a1', $$select (done_on, expires_on)::text from person_clearance_items('31210000-0000-0000-0000-0000000000c1')$$),
  (current_date - 100, current_date + 400)::text, 'AC-CMR-003 the checklist shows the document''s dates');
select is(pg_temp.val('a1', $$select (note is null and reference is null and file_path is null)::text from person_clearance_items('31210000-0000-0000-0000-0000000000c1')$$),
  'true', 'AC-CMR-003 no note, reference or file for a linked item');
select unalike(pg_temp.val('a1', $$select to_jsonb(i)::text from person_clearance_items('31210000-0000-0000-0000-0000000000c1') i$$),
  '%fit%', 'AC-CMR-003 neither fit nor unfit reaches the checklist');

-- AC-CMR-005 the mutation check. The condition is taken out, which is the 2901 body, and the need count for a role without the right moves.
create temp table kept as select pg_get_functiondef('public.person_clearance_summary()'::regprocedure) as def;
create temp table bare as select replace(def, 'and (not d.is_medical or (select public.actor_may_see_medical_documents()))', '') as def from kept;
select isnt((select def from bare), (select def from kept), 'AC-CMR-005 the condition is in the function');
do $$ begin execute (select def from bare); end $$;
select is(pg_temp.sees('a4'), 'missing|0/1|0|1,1', 'AC-CMR-005 on the old body the Project Manager line above would fail');
do $$ begin execute (select def from kept); end $$;
select is(pg_temp.sees('a4'), 'missing|0/1|0|0,2', 'AC-CMR-005 and it holds again with the condition back');

-- AC-CMR-002 after the document expires
update expiry_documents set expires_on = current_date - 1 where type_id = '31210000-0000-0000-0000-0000000000b1';
select is(pg_temp.sees('a1'), 'expired|0/1|0|0,2', 'AC-CMR-002 Admin: expired, not cleared, not filled');
select is(pg_temp.sees('a2'), 'expired|0/1|0|0,2', 'AC-CMR-002 HR Officer: expired, not cleared, not filled');
select is(pg_temp.sees('a3'), 'expired|0/1|0|0,2', 'AC-CMR-002 HR Manager: expired, not cleared, not filled');
select is(pg_temp.sees('a4'), 'missing|0/1|0|0,2', 'AC-CMR-002 Project Manager: the same line as before the expiry');
select is(pg_temp.sees('a5'), 'missing|0/1|0|0,2', 'AC-CMR-002 the direct manager: the same line as before the expiry');
select is(pg_temp.sees('a6'), 'missing|0/1|0|0,2', 'AC-CMR-002 Finance: the same line as before the expiry');
select is(pg_temp.sees('a7'), 'missing|0/1|0|0,2', 'AC-CMR-002 Executive: the same line as before the expiry');
select is(pg_temp.sees('a8'), 'none|none|0|-,-', 'AC-CMR-002 Engineer: the same line as before the expiry');

-- AC-CMR-004 what 3121 leaves alone: the item now takes its dates from a document that is not medical.
update clearance_items set document_type_id = '31210000-0000-0000-0000-0000000000b2' where org_id = '31210000-0000-0000-0000-00000000000a';
select is(pg_temp.sees('a5'), 'done|1/1|1|1,1', 'AC-CMR-004 the direct manager still counts a non-medical document');
select is(pg_temp.val('a4', 'select filled from manpower_need_progress()'), '1', 'AC-CMR-004 the need count of a non-medical document is unchanged for a Project Manager');
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from person_clearance_summary()), 0, 'AC-CMR-004 without a signed-in person the summary returns no rows, as before');

select * from finish();
rollback;
