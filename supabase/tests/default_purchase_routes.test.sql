-- Default purchase approvers (default-approvers.spec.md AC-003..AC-006): the shown route, and transition_procurement deciding it.
-- The default ADDS to the route on dev: a flat route stays flat (everyone dev admits still decides) and names the default approvers;
-- where dev's route would be Admin-only the default approvers decide; a named or senior route is untouched. The requester never decides.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   spend_approval_route_from_figures mut:default_named -> return dev's route unnamed ... 'AC-003 goods name the deputy', 'AC-004 service'
--   spend_approval_route_from_figures mut:default_admin_filled -> keep 'admin' ......... 'A1' (display and the default approver deciding)
--   transition_procurement: drop the trailing p_id of spend_approval_route ............. 'A1 the default approver decides where dev said Admin-only'
--   purchase_default_approver_ids: drop `pf.id is distinct from p_requester` ........... 'AC-005 the requester is the only candidate'
--   purchase_default_approver_ids: coalesce(deputy, manager) -> deputy only ............ 'M2' and 'AC-003 no deputy'
--   purchase_default_approver_ids: (is_service or is_rental) -> is_rental .............. 'AC-004 service'
--   spend_approval_route_from_figures: mut:default_senior_guard -> `and false` ........ 'R1' (the senior set's Admin-only route is filled by the default)
--   spend_approval_route_from_figures: flat -> project for flat results ................ 'E1', 'E3' (dev's approvers no longer admitted)
begin;
select plan(30);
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
('fa040000-0000-0000-0000-000000000044','Over budget',2000::numeric,'fa040000-0000-0000-0000-000000000012','Goods'),
('fa040000-0000-0000-0000-000000000053','Deputy decides',100::numeric,'fa040000-0000-0000-0000-000000000012','Goods'),
('fa040000-0000-0000-0000-000000000061','Senior is the requester',2000::numeric,'fa040000-0000-0000-0000-000000000015','Goods')) x(id,title,amount,requester,type_name)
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
select is((select route from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000041']::uuid[])),'flat','AC-003 goods: the route stays open to everyone dev admits');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000041']::uuid[])),'fa040000-0000-0000-0000-000000000013','AC-003 goods name the deputy as the default approver');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000042']::uuid[])),'fa040000-0000-0000-0000-000000000014','AC-004 service names the Procurement Manager as the default approver');
select is((select route||'/'||coalesce(approvers->0->>'id','none') from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000043']::uuid[])),'flat/none','AC-005 the requester is the only candidate: nobody is named and the route is as on dev');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000044']::uuid[])),'fa040000-0000-0000-0000-000000000015','AC-006 over budget remains senior first');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000045']::uuid[])),'fa040000-0000-0000-0000-000000000016','AC-003 no deputy: the project manager');
select is((select jsonb_array_length(approvers) from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000046']::uuid[])),1,'AC-004 rental: active Procurement Managers only (an inactive holder is skipped)');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000046']::uuid[])),'fa040000-0000-0000-0000-000000000014','AC-004 rental names the Procurement Manager');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000047']::uuid[])),'fa040000-0000-0000-0000-000000000014','AC-003 a named project approver is used, never the default');
select is((select count(*)::int from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000047']::uuid[]) where route='project'),1,'AC-003 named approver keeps the project route');
-- M2 (deputy named but cannot decide) and I3 (no senior set) fixtures; org 2 has no senior set at all.
reset role;
select set_config('request.jwt.claims','',true);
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
 ('fa040000-0000-0000-0000-000000000113','rr4b-deputy@example.test'),('fa040000-0000-0000-0000-000000000114','rr4b-other-pm@example.test'),('fa040000-0000-0000-0000-000000000115','rr4b-gone@example.test');
insert into profiles (id,org_id,full_name,email,role,status,built_in_role) values
('fa040000-0000-0000-0000-000000000111','fa040000-0000-0000-0000-000000000101','Admin B','rr4b-admin@example.test','Admin','active',null),
('fa040000-0000-0000-0000-000000000112','fa040000-0000-0000-0000-000000000101','Requester B','rr4b-requester@example.test','Engineer','active',null),
('fa040000-0000-0000-0000-000000000113','fa040000-0000-0000-0000-000000000101','Deputy B','rr4b-deputy@example.test','Project Manager','active','deputy_project_manager'),
('fa040000-0000-0000-0000-000000000114','fa040000-0000-0000-0000-000000000101','Other PM B','rr4b-other-pm@example.test','Project Manager','active',null),
('fa040000-0000-0000-0000-000000000115','fa040000-0000-0000-0000-000000000101','Gone approver B','rr4b-gone@example.test','Project Manager','disabled',null);
insert into projects(id,org_id,name,status,currency,deputy_manager_id) values ('fa040000-0000-0000-0000-000000000121','fa040000-0000-0000-0000-000000000101','Project B','Ongoing Project','USD','fa040000-0000-0000-0000-000000000113');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values ('fa040000-0000-0000-0000-000000000131','fa040000-0000-0000-0000-000000000101','fa040000-0000-0000-0000-000000000121',1,'bb','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa040000-0000-0000-0000-000000000101','fa040000-0000-0000-0000-000000000131','Materials',1000);
update budget_versions set status='Active' where id='fa040000-0000-0000-0000-000000000131';
-- Project C: within budget, its only named approver is disabled, so dev's route is Admin-only.
insert into projects(id,org_id,name,status,currency,deputy_manager_id) values ('fa040000-0000-0000-0000-000000000122','fa040000-0000-0000-0000-000000000101','Project C','Ongoing Project','USD','fa040000-0000-0000-0000-000000000113');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values ('fa040000-0000-0000-0000-000000000132','fa040000-0000-0000-0000-000000000101','fa040000-0000-0000-0000-000000000122',1,'bc','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa040000-0000-0000-0000-000000000101','fa040000-0000-0000-0000-000000000132','Materials',1000);
update budget_versions set status='Active' where id='fa040000-0000-0000-0000-000000000132';
insert into spend_approvers(org_id,project_id,profile_id) values ('fa040000-0000-0000-0000-000000000101','fa040000-0000-0000-0000-000000000122','fa040000-0000-0000-0000-000000000115');
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select x.id::uuid,'fa040000-0000-0000-0000-000000000101',x.title,'Requested',x.amount,x.project::uuid,'USD','Materials','fa040000-0000-0000-0000-000000000112',t.id
from (values ('fa040000-0000-0000-0000-000000000141','Over budget no senior set',2000::numeric,'fa040000-0000-0000-0000-000000000121'),
 ('fa040000-0000-0000-0000-000000000144','Over budget second',2000::numeric,'fa040000-0000-0000-0000-000000000121'),
 ('fa040000-0000-0000-0000-000000000142','Admin-only on dev',100::numeric,'fa040000-0000-0000-0000-000000000122')) x(id,title,amount,project)
join purchase_types t on t.org_id='fa040000-0000-0000-0000-000000000101' and t.name='Goods';
set local role authenticated;

set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000048']::uuid[])),'fa040000-0000-0000-0000-000000000016','M2 a deputy who is no longer active: the project manager decides');
select is((select approvers->0->>'id' from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000049']::uuid[])),'fa040000-0000-0000-0000-000000000016','M2 a deputy who is the requester: the project manager decides');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000111","role":"authenticated"}';
select is((select route||'/'||(approvers->0->>'id') from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000141']::uuid[])),'flat/fa040000-0000-0000-0000-000000000113','I3 over budget with no senior set: the route is as on dev and names the deputy');
-- A1: where dev's route would be Admin-only (the project's only named approver is disabled), the default approver is routed.
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000111","role":"authenticated"}';
select is((select route||'/'||(approvers->0->>'id') from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000142']::uuid[])),'project/fa040000-0000-0000-0000-000000000113','A1 dev says Admin-only: the default approver is named');
-- ── enforcement: transition_procurement itself. The default never takes a decision away from anyone dev admits. ──
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000041','Approved')$$,'E1 a Project Manager who is not the named default still approves goods, as on dev');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000014","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000042','Approved')$$,'E2 the Procurement Manager approves a service');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000015","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000046','Approved')$$,'E3 Finance still approves, as on dev');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000013","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000053','Approved')$$,'E4 the default approver (deputy) approves goods');
select throws_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000043','Approved')$$,'42501','separation of duties: requester cannot approve/reject own procurement','E5 a deputy who is the requester cannot approve');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000048','Approved')$$,'M2 the project manager approves when the deputy is inactive');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000114","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000141','Approved')$$,'I3 another Project Manager still approves an over-budget purchase when no senior set exists, as on dev');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000113","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000144','Approved')$$,'I3 the named deputy approves it as well');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000114","role":"authenticated"}';
select throws_like($$select transition_procurement('fa040000-0000-0000-0000-000000000142','Approved')$$,'approval routing: % requires a named approver','A1 a Project Manager who is not the default stays refused where dev said Admin-only');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000113","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000142','Approved')$$,'A1 the default approver decides where dev said Admin-only');
-- Q1: the submission notice reaches the default approvers: on a flat route (everyone dev admits, which includes the deputy), and where dev said Admin-only.
reset role;
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select x.id::uuid,x.org::uuid,x.title,'Draft',100,x.project::uuid,'USD','Materials',x.requester::uuid,t.id
from (values ('fa040000-0000-0000-0000-000000000051','fa040000-0000-0000-0000-000000000001','Notify engineer submission','fa040000-0000-0000-0000-000000000021','fa040000-0000-0000-0000-000000000012'),('fa040000-0000-0000-0000-000000000052','fa040000-0000-0000-0000-000000000001','Notify manager submission','fa040000-0000-0000-0000-000000000021','fa040000-0000-0000-0000-000000000016'),
             ('fa040000-0000-0000-0000-000000000150','fa040000-0000-0000-0000-000000000101','Notify admin-only submission','fa040000-0000-0000-0000-000000000122','fa040000-0000-0000-0000-000000000112')) x(id,org,title,project,requester)
join purchase_types t on t.org_id=x.org::uuid and t.name='Goods';
select set_config('request.jwt.claims','{"sub":"fa040000-0000-0000-0000-000000000012","role":"authenticated"}',true);
update procurements set status='Requested' where id='fa040000-0000-0000-0000-000000000051';
select set_config('request.jwt.claims','{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}',true);
update procurements set status='Requested' where id='fa040000-0000-0000-0000-000000000052';
select set_config('request.jwt.claims','{"sub":"fa040000-0000-0000-0000-000000000112","role":"authenticated"}',true);
update procurements set status='Requested' where id='fa040000-0000-0000-0000-000000000150';
select is((select count(*)::int from notifications where owner_id='fa040000-0000-0000-0000-000000000013' and body in ('Notify engineer submission','Notify manager submission') and title='Procurement awaiting your approval'),2,'Q1 the deputy is notified of both flat submissions');
select is((select count(*)::int from notifications where owner_id='fa040000-0000-0000-0000-000000000113' and body='Notify admin-only submission' and title='Procurement awaiting your approval'),1,'Q1 the default approver is notified where dev said Admin-only');
-- R1 runs last: approving its 2000 uses up project 21's budget, which would reroute the notice purchases above.
set local role authenticated;
-- R1: the organisation configured a senior set and nobody in it can decide (the only senior is the requester): its Admin-only route stands, the default does not override it.
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select route||'/'||coalesce(approvers->0->>'id','none') from get_procurement_approval_routes(array['fa040000-0000-0000-0000-000000000061']::uuid[])),'admin/none','R1 senior set configured, none eligible: the route stays Admin-only');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000013","role":"authenticated"}';
select throws_like($$select transition_procurement('fa040000-0000-0000-0000-000000000061','Approved')$$,'approval routing: % requires an Admin%','R1 the deputy is refused');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}';
select throws_like($$select transition_procurement('fa040000-0000-0000-0000-000000000061','Approved')$$,'approval routing: % requires an Admin%','R1 the project manager is refused');
set local request.jwt.claims = '{"sub":"fa040000-0000-0000-0000-000000000011","role":"authenticated"}';
select lives_ok($$select transition_procurement('fa040000-0000-0000-0000-000000000061','Approved')$$,'R1 an Admin decides');
select * from finish();
rollback;
