-- Default purchase approvers also decide what follows a purchase (default-approvers.spec.md): a billed-amount top-up, its
-- eligibility answer, a PO variation, and the variation's shown route. Each refuses a Project Manager who is not the default and
-- the person who raised it, and follows the deputy, else the project manager.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   approve_procurement_amount: drop the trailing purchase id of spend_approval_route .. 'follow-up: a Project Manager who is not the default cannot approve a top-up'
--   procurement_amount_eligibility: drop the trailing purchase id ........................ 'follow-up: eligibility says routing for a Project Manager who is not the default'
--   decide_po_variation: drop the trailing purchase id ................................... 'follow-up: a Project Manager who is not the default cannot decide a variation'
--   purchase_default_approver_ids: drop the purchase-requester exclusion ... 'N1 the deputy who raised the purchase is not the approver' and 'N1 the deputy cannot decide'
--   po_variation_route: drop the trailing purchase id ................................... 'follow-up: the shown variation route names the deputy'
begin;
create extension if not exists pgtap;
select plan(17);
insert into organizations (id,name,default_currency,built_in_roles_enabled) values ('fa050000-0000-0000-0000-000000000001','Default follow-ups','USD',true);
insert into auth.users(id,email) values ('fa050000-0000-0000-0000-000000000011','fu-admin@example.test'),('fa050000-0000-0000-0000-000000000012','fu-requester@example.test'),('fa050000-0000-0000-0000-000000000013','fu-deputy@example.test'),
  ('fa050000-0000-0000-0000-000000000014','fu-manager@example.test'),('fa050000-0000-0000-0000-000000000015','fu-other@example.test');
insert into profiles (id,org_id,full_name,email,role,status,built_in_role) values
  ('fa050000-0000-0000-0000-000000000011','fa050000-0000-0000-0000-000000000001','Admin','fu-admin@example.test','Admin','active',null),
  ('fa050000-0000-0000-0000-000000000012','fa050000-0000-0000-0000-000000000001','Requester','fu-requester@example.test','Project Manager','active',null),
  ('fa050000-0000-0000-0000-000000000013','fa050000-0000-0000-0000-000000000001','Deputy','fu-deputy@example.test','Project Manager','active','deputy_project_manager'),
  ('fa050000-0000-0000-0000-000000000014','fa050000-0000-0000-0000-000000000001','Manager','fu-manager@example.test','Project Manager','active',null),
  ('fa050000-0000-0000-0000-000000000015','fa050000-0000-0000-0000-000000000001','Other PM','fu-other@example.test','Project Manager','active',null);
insert into projects(id,org_id,name,status,currency,project_manager_id,deputy_manager_id) values
  ('fa050000-0000-0000-0000-000000000021','fa050000-0000-0000-0000-000000000001','Follow-up project','Ongoing Project','USD','fa050000-0000-0000-0000-000000000014','fa050000-0000-0000-0000-000000000013');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values ('fa050000-0000-0000-0000-000000000031','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000021',1,'budget','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000031','Subcontractors',100000);
update budget_versions set status='Active' where id='fa050000-0000-0000-0000-000000000031';
-- a purchase awaiting payment (for the top-up) and an ordered subcontract with a PO (for the variations)
insert into procurements(id,org_id,title,project_id,requested_by_id,status,total_value,approved_total_value,approved_by_id,budget_category,currency,is_subcontract) values
  ('fa050000-0000-0000-0000-000000000041','fa050000-0000-0000-0000-000000000001','Awaiting payment','fa050000-0000-0000-0000-000000000021','fa050000-0000-0000-0000-000000000012','Vendor Invoiced',100,100,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',false),
  ('fa050000-0000-0000-0000-000000000042','fa050000-0000-0000-0000-000000000001','Subcontract','fa050000-0000-0000-0000-000000000021','fa050000-0000-0000-0000-000000000012','Ordered',1000,1000,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',true);
insert into purchase_orders (id,org_id,procurement_id,po_number,status,date,currency) values ('fa050000-0000-0000-0000-000000000051','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000042','PO-FU-1','Issued',current_date,'USD');
-- N1: the deputy raised this purchase; a variation on it is raised by someone else
insert into procurements(id,org_id,title,project_id,requested_by_id,status,total_value,approved_total_value,approved_by_id,budget_category,currency,is_subcontract) values
  ('fa050000-0000-0000-0000-000000000043','fa050000-0000-0000-0000-000000000001','Subcontract raised by the deputy','fa050000-0000-0000-0000-000000000021','fa050000-0000-0000-0000-000000000013','Ordered',1000,1000,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',true);
insert into purchase_orders (id,org_id,procurement_id,po_number,status,date,currency) values ('fa050000-0000-0000-0000-000000000052','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000043','PO-FU-2','Issued',current_date,'USD');
select set_config('pmo.po_variation_write','on',true);
insert into po_variations(id,org_id,po_id,procurement_id,project_id,number,origin,reason,amount,requested_by) values
  ('fa050000-0000-0000-0000-000000000063','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000052','fa050000-0000-0000-0000-000000000043','fa050000-0000-0000-0000-000000000021','V-3','pre_work','Raised by an engineer on the deputys purchase',50,'fa050000-0000-0000-0000-000000000012');
insert into po_variations(id,org_id,po_id,procurement_id,project_id,number,origin,reason,amount,requested_by) values
  ('fa050000-0000-0000-0000-000000000061','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000051','fa050000-0000-0000-0000-000000000042','fa050000-0000-0000-0000-000000000021','V-1','pre_work','Raised by the requester',50,'fa050000-0000-0000-0000-000000000012'),
  ('fa050000-0000-0000-0000-000000000062','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000051','fa050000-0000-0000-0000-000000000042','fa050000-0000-0000-0000-000000000021','V-2','pre_work','Raised by the deputy',50,'fa050000-0000-0000-0000-000000000013');
select set_config('pmo.po_variation_write','',true);
set local role authenticated;
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select is(public.procurement_amount_eligibility('fa050000-0000-0000-0000-000000000041',150),'routing','follow-up: eligibility says routing for a Project Manager who is not the default');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select is(public.procurement_amount_eligibility('fa050000-0000-0000-0000-000000000041',150),'allowed','follow-up: eligibility allows the deputy');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000012","role":"authenticated"}';
select is(public.procurement_amount_eligibility('fa050000-0000-0000-0000-000000000041',150),'requester','follow-up: eligibility refuses the requester');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select throws_like($$select approve_procurement_amount('fa050000-0000-0000-0000-000000000041',150)$$,'approval routing: % requires a named approver','follow-up: a Project Manager who is not the default cannot approve a top-up');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000012","role":"authenticated"}';
select throws_ok($$select approve_procurement_amount('fa050000-0000-0000-0000-000000000041',150)$$,'42501','separation of duties: requester cannot approve the procurement amount','follow-up: the requester cannot approve a top-up');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select lives_ok($$select approve_procurement_amount('fa050000-0000-0000-0000-000000000041',150)$$,'follow-up: the deputy approves the top-up');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select route||'/'||(approver_ids[1])::text from po_variation_route('fa050000-0000-0000-0000-000000000061')),'project/fa050000-0000-0000-0000-000000000013','follow-up: the shown variation route names the deputy');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select throws_like($$select decide_po_variation('fa050000-0000-0000-0000-000000000061',true,null)$$,'approval routing: % requires a named approver','follow-up: a Project Manager who is not the default cannot decide a variation');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000014","role":"authenticated"}';
select throws_like($$select decide_po_variation('fa050000-0000-0000-0000-000000000061',true,null)$$,'approval routing: % requires a named approver','follow-up: the project manager is second to an eligible deputy');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select lives_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000061',true,null)$$,'follow-up: the deputy decides a variation');
select throws_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000062',true,null)$$,'42501','separation of duties: the requester cannot approve or reject their own variation','follow-up: a deputy cannot decide the variation they raised');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select approver_ids[1]::text from po_variation_route('fa050000-0000-0000-0000-000000000062')),'fa050000-0000-0000-0000-000000000014','follow-up: with the deputy as requester the project manager is named');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select throws_like($$select decide_po_variation('fa050000-0000-0000-0000-000000000062',true,null)$$,'approval routing: % requires a named approver','follow-up: a Project Manager who is not the default cannot decide the deputys variation');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000014","role":"authenticated"}';
select lives_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000062',true,null)$$,'follow-up: the project manager decides the deputys variation');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select approver_ids[1]::text||'/'||cardinality(approver_ids) from po_variation_route('fa050000-0000-0000-0000-000000000063')),'fa050000-0000-0000-0000-000000000014/1','N1 the deputy who raised the purchase is not the approver of a variation on it: the project manager is');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select throws_like($$select decide_po_variation('fa050000-0000-0000-0000-000000000063',true,null)$$,'approval routing: % requires a named approver','N1 the deputy cannot decide a variation on their own purchase');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000014","role":"authenticated"}';
select lives_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000063',true,null)$$,'N1 the project manager decides it');
select * from finish();
rollback;
