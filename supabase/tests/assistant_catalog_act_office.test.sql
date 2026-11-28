-- assistant_catalog_act_office.test.sql — AC-ACG-029: each office act target, called under a user's own session with
-- the payload the catalog builds (see actions.entries.test.ts), succeeds for the roles the app lets do it and is
-- refused for the others. Fixture namespace 4a020000-…; org is the default test org.
begin;
create extension if not exists pgtap;
select plan(8);

insert into auth.users (id, email) values
  ('4a020000-0000-0000-0000-0000000000a1','acg-o-pm@example.com'),
  ('4a020000-0000-0000-0000-0000000000a2','acg-o-eng@example.com'),
  ('4a020000-0000-0000-0000-0000000000a3','acg-o-nomember@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('4a020000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000001','ACG PM','acg-o-pm@example.com','Project Manager','active'),
  ('4a020000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-000000000001','ACG Eng','acg-o-eng@example.com','Engineer','active');
insert into companies (id, org_id, name, type) values
  ('4a020000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','ACG Client','Client');
insert into projects (id, org_id, code, name, status, client_id, project_manager_id, contract_value, tax_treatment, tax_amount) values
  ('4a020000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000001','ACG-O1','ACG Office Project','Ongoing Project','4a020000-0000-0000-0000-000000000010','4a020000-0000-0000-0000-0000000000a1',1000000,'exclusive',0);

set local role authenticated;
set local request.jwt.claims = '{"sub":"4a020000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- create_phase payload { project_id, name, sort_order, weight }
select lives_ok($$ insert into project_milestones (project_id, name, sort_order, weight) values ('4a020000-0000-0000-0000-000000000020','Design',0,1) $$,
  'AC-ACG-029 create_phase: a Project Manager adds a phase');
-- create_meeting payload { title, project_id }
select lives_ok($$ insert into meetings (title, project_id) values ('Kickoff','4a020000-0000-0000-0000-000000000020') $$,
  'AC-ACG-029 create_meeting: a Project Manager creates a meeting');
-- create_purchase_request_draft: p_id = approval id, p_header, p_items
select lives_ok($$ select create_procurement_with_items('4a020000-0000-0000-0000-000000000a01'::uuid,
  jsonb_build_object('title','Cement','project_id','4a020000-0000-0000-0000-000000000020'::uuid),
  jsonb_build_array(jsonb_build_object('id','4a020000-0000-0000-0000-000000000b01','name','Cement','quantity',10,'rate',0))) $$,
  'AC-ACG-029 create_purchase_request_draft: a Project Manager raises a draft with its lines');
select is((select status::text from procurements where id = '4a020000-0000-0000-0000-000000000a01'), 'Draft',
  'AC-ACG-029 create_purchase_request_draft: the request is a Draft; nothing is submitted');

set local request.jwt.claims = '{"sub":"4a020000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$ insert into project_milestones (project_id, name, sort_order, weight) values ('4a020000-0000-0000-0000-000000000020','Build',1,1) $$, '42501', null,
  'AC-ACG-029 create_phase: an Engineer is refused');
select lives_ok($$ insert into meetings (title) values ('Toolbox talk') $$,
  'AC-ACG-029 create_meeting: an Engineer may create a meeting (every role)');

set local request.jwt.claims = '{"sub":"4a020000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok($$ insert into meetings (title) values ('Intruder') $$, null, null,
  'AC-ACG-029 create_meeting: a user with no membership is refused');
select throws_ok($$ select create_procurement_with_items('4a020000-0000-0000-0000-000000000a02'::uuid,
  jsonb_build_object('title','X'), jsonb_build_array()) $$, '42501', null,
  'AC-ACG-029 create_purchase_request_draft: a user with no membership is refused');

select * from finish();
rollback;
