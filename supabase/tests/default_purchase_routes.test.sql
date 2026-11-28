-- Default purchase approvers (default-approvers.spec.md AC-003..AC-006): the shown route, and transition_procurement enforcing it.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   transition_procurement: drop the trailing p_id of spend_approval_route .. 'I1a', 'I1b'
--   purchase_default_approver_ids: drop `pf.id is distinct from p_requester` . 'AC-005 sole requester falls to Admin'
--   purchase_default_approver_ids: coalesce(deputy, manager) -> deputy only .. 'M2' and 'AC-003 no deputy'
--   purchase_default_approver_ids: (is_service or is_rental) -> is_rental .... 'AC-004 service'
--   spend_approval_route_from_figures: mut:default_fallback -> false ......... 'I3'
begin;
select plan(24);
insert into organizations (id,name,default_currency,built_in_roles_enabled) values ('fa040000-0000-0000-0000-000000000001','Default purchase routing','USD',true);
insert into auth.users(id,email) values
('fa040000-0000-0000-0000-000000000011','rr4-admin@example.test'),
('fa040000-0000-0000-0000-000000000012','rr4-requester@example.test'),
('fa040000-0000-0000-0000-000000000013','rr4-deputy@example.test'),
('fa040000-0000-0000-0000-000000000014','rr4-procurement@example.test'),
('fa040000-0000-0000-0000-000000000015','rr4-senior@example.test');
insert into auth.users(id,email) values
('fa040000-0000-0000-0000-000000000016','rr4-pm@example.test'),
('fa040000-0000-0000-0000-000000000017','rr4-gone@example.test');
insert into profiles (id,org_id,full_name,email,role,status,built_in_role) values
('fa040000-0000-0000-0000-000000000011','fa040000-0000-0000-0000-000000000001','Admin','rr4-admin@example.test','Admin','active',null),
('fa040000-0000-0000-0000-000000000012','fa040000-0000-0000-0000-000000000001','Buyer','rr4-requester@example.test','Engineer','active','buyer'),
('fa040000-0000-0000-0000-000000000013','fa040000-0000-0000-0000-000000000001','Deputy','rr4-deputy@example.test','Project Manager','active','deputy_project_manager'),
('fa040000-0000-0000-0000-000000000014','fa040000-0000-0000-0000-000000000001','Procurement','rr4-procurement@example.test','Project Manager','active','procurement_manager'),
('fa040000-0000-0000-0000-000000000015','fa040000-0000-0000-0000-000000000001','Senior','rr4-senior@example.test','Finance','active',null),
('fa040000-0000-0000-0000-000000000016','fa040000-0000-0000-0000-000000000001','Manager','rr4-pm@example.test','Project Manager','active',null),
('fa040000-0000-0000-0000-000000000017','fa040000-0000-0000-0000-000000000001','Gone Procurement','rr4-gone@example.test','Project Manager','disabled','procurement_manager');
insert into projects(id,org_id,name,status,currency,deputy_manager_id) values ('fa040000-0000-0000-0000-000000000021','fa040000-0000-0000-0000-000000000001','Default project','Ongoing Project','USD','fa040000-0000-0000-0000-000000000013');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values ('fa040000-0000-0000-0000-000000000031','fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000021',1,'budget','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000031','Materials',1000);
update budget_versions set status='Active' where id='fa040000-0000-0000-0000-000000000031';
insert into spend_approvers(org_id,project_id,profile_id) values ('fa040000-0000-0000-0000-000000000001',null,'fa040000-0000-0000-0000-000000000015');
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select x.id::uuid, 'fa040000-0000-0000-0000-000000000001', x.title, 'Requested', x.amount, 'fa040000-0000-0000-0000-000000000021', 'USD', 'Materials', x.requester::uuid, t.id
from (values
('fa040000-0000-0000-0000-000000000041','Goods',100::numeric,'fa040000-0000-0000-0000-000000000012','Goods'),
('fa040000-0000-0000-0000-000000000042','Service',100::numeric,'fa040000-0000-0000-0000-000000000012','Service'),
('fa040000-0000-0000-0000-000000000043','Own request',100::numeric,'fa040000-0000-0000-0000-000000000013','Goods'),
('fa040000-0000-0000-0000-000000000044','Over budget',2000::numeric,'fa040000-0000-0000-0000-000000000012','Goods')) x(id,title,amount,requester,type_name)
join purchase_types t on t.org_id='fa040000-0000-0000-0000-000000000001' and t.name=x.type_name;
insert into projects(id,org_id,name,status,currency,project_manager_id,deputy_manager_id) values
('fa040000-0000-0000-0000-000000000022','fa040000-0000-0000-0000-000000000001','No deputy','Ongoing Project','USD','fa040000-0000-0000-0000-000000000016',null),
('fa040000-0000-0000-0000-000000000023','fa040000-0000-0000-0000-000000000001','Named approver','Ongoing Project','USD','fa040000-0000-0000-0000-000000000016','fa040000-0000-0000-0000-000000000013');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values
('fa040000-0000-0000-0000-000000000032','fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000022',1,'b2','Draft','USD'),('fa040000-0000-0000-0000-000000000033','fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000023',1,'b3','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000032','Materials',1000),('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000033','Materials',1000);
update budget_versions set status='Active' where id in ('fa040000-0000-0000-0000-000000000032','fa040000-0000-0000-0000-000000000033');
insert into spend_approvers(org_id,project_id,profile_id) values ('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000023','fa040000-0000-0000-0000-000000000014');
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select x.id::uuid,'fa040000-0000-0000-0000-000000000001',x.title,'Requested',100,x.project::uuid,'USD','Materials','fa040000-0000-0000-0000-000000000012',t.id
from (values ('fa040000-0000-0000-0000-000000000045','No deputy goods','fa040000-0000-0000-0000-000000000022','Goods'),('fa040000-0000-0000-0000-000000000047','Named approver goods','fa040000-0000-0000-0000-000000000023','Goods')) x(id,title,project,type_name)
join purchase_types t on t.org_id='fa040000-0000-0000-0000-000000000001' and t.name=x.type_name;
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id,rental_from,rental_to)
select 'fa040000-0000-0000-0000-000000000046','fa040000-0000-0000-0000-000000000001','Rental','Requested',100,'fa040000-0000-0000-0000-000000000021','USD','Materials','fa040000-0000-0000-0000-000000000012',t.id,'2026-12-01','2026-12-10'
from purchase_types t where t.org_id='fa040000-0000-0000-0000-000000000001' and t.name='Rental';
set local role authenticated;
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select route from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000041']::uuid[])),'project','AC-003 goods use project default');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000041']::uuid[])),'fa040000-0000-0000-0000-000000000013','AC-003 goods name the deputy');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000042']::uuid[])),'fa040000-0000-0000-0000-000000000014','AC-004 service names Procurement Manager');
select is((select route from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000043']::uuid[])),'admin','AC-005 sole requester falls to Admin');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000044']::uuid[])),'fa040000-0000-0000-0000-000000000015','AC-006 over budget remains senior first');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000045']::uuid[])),'fa040000-0000-0000-0000-000000000016','AC-003 no deputy: the project manager');
select is((select jsonb_array_length(approvers) from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000046']::uuid[])),1,'AC-004 rental: active Procurement Managers only (an inactive holder is skipped)');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000046']::uuid[])),'fa040000-0000-0000-0000-000000000014','AC-004 rental names the Procurement Manager');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000047']::uuid[])),'fa040000-0000-0000-0000-000000000014','AC-003 a named project approver is used, never the default');
select is((select count(*)::int from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000047']::uuid[]) where route='project'),1,'AC-003 named approver keeps the project route');
-- M2 (deputy named but cannot decide) and I3 (no senior set) fixtures; org 2 has no senior set at all.
reset role;
insert into projects(id,org_id,name,status,currency,project_manager_id,deputy_manager_id) values
('fa040000-0000-0000-0000-000000000024','fa040000-0000-0000-0000-000000000001','Deputy disabled','Ongoing Project','USD','fa040000-0000-0000-0000-000000000016','fa040000-0000-0000-0000-000000000017'),
('fa040000-0000-0000-0000-000000000026','fa040000-0000-0000-0000-000000000001','Deputy requests','Ongoing Project','USD','fa040000-0000-0000-0000-000000000016','fa040000-0000-0000-0000-000000000013');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values
('fa040000-0000-0000-0000-000000000034','fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000024',1,'b4','Draft','USD'),('fa040000-0000-0000-0000-000000000036','fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000026',1,'b6','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000034','Materials',1000),('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000036','Materials',1000);
update budget_versions set status='Active' where id in ('fa040000-0000-0000-0000-000000000034','fa040000-0000-0000-0000-000000000036');
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select x.id::uuid,'fa040000-0000-0000-0000-000000000001',x.title,'Requested',100,x.project::uuid,'USD','Materials',x.requester::uuid,t.id
from (values ('fa040000-0000-0000-0000-000000000048','Deputy disabled goods','fa040000-0000-0000-0000-000000000024','fa040000-0000-0000-0000-000000000012'),('fa040000-0000-0000-0000-000000000049','Deputy is requester','fa040000-0000-0000-0000-000000000026','fa040000-0000-0000-0000-000000000013')) x(id,title,project,requester)
join purchase_types t on t.org_id='fa040000-0000-0000-0000-000000000001' and t.name='Goods';
insert into organizations (id,name,default_currency,built_in_roles_enabled) values ('fa040000-0000-0000-0000-000000000101','No senior set','USD',true);
insert into auth.users(id,email) values ('fa040000-0000-0000-0000-000000000111','rr4b-admin@example.test'),('fa040000-0000-0000-0000-000000000112','rr4b-requester@example.test'),
 ('fa040000-0000-0000-0000-000000000113','rr4b-deputy@example.test'),('fa040000-0000-0000-0000-000000000114','rr4b-other-pm@example.test');
insert into profiles (id,org_id,full_name,email,role,status,built_in_role) values
('fa040000-0000-0000-0000-000000000111','fa040000-0000-0000-0000-000000000101','Admin B','rr4b-admin@example.test','Admin','active',null),
('fa040000-0000-0000-0000-000000000112','fa040000-0000-0000-0000-000000000101','Requester B','rr4b-requester@example.test','Engineer','active',null),
('fa040000-0000-0000-0000-000000000113','fa040000-0000-0000-0000-000000000101','Deputy B','rr4b-deputy@example.test','Project Manager','active','deputy_project_manager'),
('fa040000-0000-0000-0000-000000000114','fa040000-0000-0000-0000-000000000101','Other PM B','rr4b-other-pm@example.test','Project Manager','active',null);
insert into projects(id,org_id,name,status,currency,deputy_manager_id) values ('fa040000-0000-0000-0000-000000000121','fa040000-0000-0000-0000-000000000101','Project B','Ongoing Project','USD','fa040000-0000-0000-0000-000000000113');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values ('fa040000-0000-0000-0000-000000000131','fa040000-0000-0000-0000-000000000101','fa040000-0000-0000-0000-000000000121',1,'bb','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa040000-0000-0000-0000-000000000101','fa040000-0000-0000-0000-000000000131','Materials',1000);
update budget_versions set status='Active' where id='fa040000-0000-0000-0000-000000000131';
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select 'fa040000-0000-0000-0000-000000000141','fa040000-0000-0000-0000-000000000101','Over budget no senior set','Requested',2000,'fa040000-0000-0000-0000-000000000121','USD','Materials','fa040000-0000-0000-0000-000000000112',t.id
from purchase_types t where t.org_id='fa040000-0000-0000-0000-000000000101' and t.name='Goods';
set local role authenticated;

set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000011","role":"authenticated"}';
select diag((select route||'/'||reason||'/'||approvers::text from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000048']::uuid[]))); -- DIAG
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000048']::uuid[])),'fa040000-0000-0000-0000-000000000016','M2 a deputy who is no longer active: the project manager decides');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000049']::uuid[])),'fa040000-0000-0000-0000-000000000016','M2 a deputy who is the requester: the project manager decides');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000111","role":"authenticated"}';
select is((select route||'/'||(approvers->0->>'id') from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000141']::uuid[])),'project/fa040000-0000-0000-0000-000000000113','I3 over budget with no senior set: the deputy, not everyone');
-- ── enforcement: transition_procurement itself, not the displayed route ──
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}';
select throws_like($$select transition_procurement('fa040000-0000-0000-0000-000000000041','Approved')$$,'approval routing: % requires a named approver','I1a a Project Manager who is not the default cannot approve goods');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000014","role":"authenticated"}';
select throws_like($$select transition_procurement('fa040000-0000-0000-0000-000000000041','Approved')$$,'approval routing: % requires a named approver','I1b a Procurement Manager cannot approve goods');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000013","role":"authenticated"}';
select throws_like($$select transition_procurement('fa040000-0000-0000-0000-000000000046','Approved')$$,'approval routing: % requires a named approver','I1b the deputy cannot approve a rental');
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000041','Approved')$$,'I1c the deputy approves goods');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000014","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000042','Approved')$$,'I1c the Procurement Manager approves a service');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000013","role":"authenticated"}';
select throws_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000043','Approved')$$,'42501','separation of duties: requester cannot approve/reject own procurement','I1d a deputy who is the requester cannot approve');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000048','Approved')$$,'M2 the project manager approves when the deputy is inactive');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000113","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000141','Approved')$$,'I3 the deputy approves an over-budget purchase when no senior set exists');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000114","role":"authenticated"}';
select throws_like($$select transition_procurement('fa040000-0000-0000-0000-000000000141','Rejected')$$,'approval routing: % requires a named approver','I3 another Project Manager is refused on the over-budget purchase');
-- Q1: the submission notice goes to the default approvers (the notice runs the same route as the decision)
reset role;
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select x.id::uuid,'fa040000-0000-0000-0000-00000000001',x.title,'Draft',100,'fa040000-0000-0000-0000-000000000021','USD','Materials',x.requester::uuid,t.id
from (values ('fa040000-0000-0000-0000-000000000051','Notify engineer submission','fa040000-0000-0000-0000-000000000012'),('fa040000-0000-0000-0000-000000000052','Notify manager submission','fa040000-0000-0000-0000-000000000016')) x(id,title,requester)
join purchase_types t on t.org_id='fa040000-0000-0000-0000-00000000001' and t.name='Goods';
select set_config('request.jwt.claims','{"sub":"fa040000-0000-0000-0000-000000000012","role":"authenticated"}',true);
update procurements set status='Requested' where id='fa040000-0000-0000-0000-000000000051';
select set_config('request.jwt.claims','{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}',true);
update procurements set status='Requested' where id='fa040000-0000-0000-0000-000000000052';
select is((select array_agg(owner_id order by owner_id) from notifications where body='Notify engineer submission' and title='Procurement awaiting your approval'),
  array['fa040000-0000-0000-0000-000000000013','fa040000-0000-0000-0000-000000000015']::uuid[],'Q1 a submission whose figures are hidden notifies the default approvers and the senior set, no other Project Manager');
select is((select array_agg(owner_id order by owner_id) from notifications where body='Notify manager submission' and title='Procurement awaiting your approval'),
  array['fa040000-0000-0000-0000-000000000013']::uuid[],'Q1 a within-budget submission notifies the deputy only');
select * from finish();
rollback;
