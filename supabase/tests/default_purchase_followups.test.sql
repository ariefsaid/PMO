-- A top-up, its eligibility answer, a PO variation and the variation's shown route follow the same rule as the purchase
-- (default-approvers.spec.md): the route on dev stays (flat: everyone dev admits still decides); where dev's route would be
-- Admin-only the default approvers decide; neither the person who raised the variation nor the purchase's own requester is named.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   approve_procurement_amount: drop the trailing purchase id of spend_approval_route .. 'A: the default approver approves a top-up where dev said Admin-only'
--   procurement_amount_eligibility: drop the trailing purchase id ........................ 'A: eligibility allows the default approver'
--   decide_po_variation: drop the trailing purchase id ................................... 'A: the default approver decides a variation'
--   po_variation_route: drop the trailing purchase id ................................... 'A: the shown variation route names the default approver'
--   purchase_default_approver_ids: drop the purchase-requester exclusion ... 'N1 the deputy who raised the purchase is not the approver' and 'N1 the deputy cannot decide'
begin;
create extension if not exists pgtap;
select plan(21);
insert into organizations (id,name,default_currency,built_in_roles_enabled) values ('fa050000-0000-0000-0000-000000000001','Default follow-ups','USD',true);
insert into auth.users(id,email) values ('fa050000-0000-0000-0000-000000000011','fu-admin@example.test'),('fa050000-0000-0000-0000-000000000012','fu-requester@example.test'),('fa050000-0000-0000-0000-000000000013','fu-deputy@example.test'),
  ('fa050000-0000-0000-0000-000000000014','fu-manager@example.test'),('fa050000-0000-0000-0000-000000000015','fu-other@example.test'),('fa050000-0000-0000-0000-000000000016','fu-gone@example.test');
insert into profiles (id,org_id,full_name,email,role,status,built_in_role) values
  ('fa050000-0000-0000-0000-000000000011','fa050000-0000-0000-0000-000000000001','Admin','fu-admin@example.test','Admin','active',null),
  ('fa050000-0000-0000-0000-000000000012','fa050000-0000-0000-0000-000000000001','Requester','fu-requester@example.test','Project Manager','active',null),
  ('fa050000-0000-0000-0000-000000000013','fa050000-0000-0000-0000-000000000001','Deputy','fu-deputy@example.test','Project Manager','active','deputy_project_manager'),
  ('fa050000-0000-0000-0000-000000000014','fa050000-0000-0000-0000-000000000001','Manager','fu-manager@example.test','Project Manager','active',null),
  ('fa050000-0000-0000-0000-000000000015','fa050000-0000-0000-0000-000000000001','Other PM','fu-other@example.test','Project Manager','active',null),
  ('fa050000-0000-0000-0000-000000000016','fa050000-0000-0000-0000-000000000001','Gone approver','fu-gone@example.test','Project Manager','disabled',null);
-- project 21: no named approver, so dev's route is flat. project 22: its only named approver is disabled, so dev's route is Admin-only.
insert into projects(id,org_id,name,status,currency,project_manager_id,deputy_manager_id) values
  ('fa050000-0000-0000-0000-000000000021','fa050000-0000-0000-0000-000000000001','Flat project','Ongoing Project','USD','fa050000-0000-0000-0000-000000000014','fa050000-0000-0000-0000-000000000013'),
  ('fa050000-0000-0000-0000-000000000022','fa050000-0000-0000-0000-000000000001','Admin-only project','Ongoing Project','USD','fa050000-0000-0000-0000-000000000014','fa050000-0000-0000-0000-000000000013');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values
  ('fa050000-0000-0000-0000-000000000031','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000021',1,'budget','Draft','USD'),('fa050000-0000-0000-0000-000000000032','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000022',1,'budget','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000031','Subcontractors',100000),('fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000032','Subcontractors',100000);
update budget_versions set status='Active' where id in ('fa050000-0000-0000-0000-000000000031','fa050000-0000-0000-0000-000000000032');
insert into spend_approvers(org_id,project_id,profile_id) values ('fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000022','fa050000-0000-0000-0000-000000000016');
-- purchases: 41 awaiting payment, 42 ordered subcontract (flat project); 71 awaiting payment, 72 ordered subcontract (Admin-only project);
-- 43 and 73 raised by the deputy (N1) on the flat and the Admin-only project.
insert into procurements(id,org_id,title,project_id,requested_by_id,status,total_value,approved_total_value,approved_by_id,budget_category,currency,is_subcontract) values
  ('fa050000-0000-0000-0000-000000000041','fa050000-0000-0000-0000-000000000001','Awaiting payment','fa050000-0000-0000-0000-000000000021','fa050000-0000-0000-0000-000000000012','Vendor Invoiced',100,100,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',false),
  ('fa050000-0000-0000-0000-000000000042','fa050000-0000-0000-0000-000000000001','Subcontract','fa050000-0000-0000-0000-000000000021','fa050000-0000-0000-0000-000000000012','Ordered',1000,1000,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',true),
  ('fa050000-0000-0000-0000-000000000043','fa050000-0000-0000-0000-000000000001','Subcontract raised by the deputy','fa050000-0000-0000-0000-000000000021','fa050000-0000-0000-0000-000000000013','Ordered',1000,1000,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',true),
  ('fa050000-0000-0000-0000-000000000071','fa050000-0000-0000-0000-000000000001','Awaiting payment, Admin-only','fa050000-0000-0000-0000-000000000022','fa050000-0000-0000-0000-000000000012','Vendor Invoiced',100,100,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',false),
  ('fa050000-0000-0000-0000-000000000072','fa050000-0000-0000-0000-000000000001','Subcontract, Admin-only','fa050000-0000-0000-0000-000000000022','fa050000-0000-0000-0000-000000000012','Ordered',1000,1000,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',true),
  ('fa050000-0000-0000-0000-000000000073','fa050000-0000-0000-0000-000000000001','Subcontract raised by the deputy, Admin-only','fa050000-0000-0000-0000-000000000022','fa050000-0000-0000-0000-000000000013','Ordered',1000,1000,'fa050000-0000-0000-0000-000000000014','Subcontractors','USD',true);
insert into purchase_orders (id,org_id,procurement_id,po_number,status,date,currency) values
  ('fa050000-0000-0000-0000-000000000051','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000042','PO-FU-1','Issued',current_date,'USD'),('fa050000-0000-0000-0000-000000000052','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000043','PO-FU-2','Issued',current_date,'USD'),
  ('fa050000-0000-0000-0000-000000000053','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000072','PO-FU-3','Issued',current_date,'USD'),('fa050000-0000-0000-0000-000000000054','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000073','PO-FU-4','Issued',current_date,'USD');
select set_config('pmo.po_variation_write','on',true);
-- 61 raised by the requester, 62 by the deputy (on a purchase raised by the requester), 63 by an engineer on the deputy's purchase;
-- 64 and 65 the same on the Admin-only project (64 by the requester, 65 by an engineer on the deputy's purchase)
insert into po_variations(id,org_id,po_id,procurement_id,project_id,number,origin,reason,amount,requested_by) values
  ('fa050000-0000-0000-0000-000000000061','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000051','fa050000-0000-0000-0000-000000000042','fa050000-0000-0000-0000-000000000021','V-1','pre_work','Raised by the requester',50,'fa050000-0000-0000-0000-000000000012'),
  ('fa050000-0000-0000-0000-000000000062','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000051','fa050000-0000-0000-0000-000000000042','fa050000-0000-0000-0000-000000000021','V-2','pre_work','Raised by the deputy',50,'fa050000-0000-0000-0000-000000000013'),
  ('fa050000-0000-0000-0000-000000000063','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000052','fa050000-0000-0000-0000-000000000043','fa050000-0000-0000-0000-000000000021','V-3','pre_work','Raised by an engineer on the deputys purchase',50,'fa050000-0000-0000-0000-000000000012'),
  ('fa050000-0000-0000-0000-000000000064','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000053','fa050000-0000-0000-0000-000000000072','fa050000-0000-0000-0000-000000000022','V-4','pre_work','Raised by the requester, Admin-only project',50,'fa050000-0000-0000-0000-000000000012'),
  ('fa050000-0000-0000-0000-000000000065','fa050000-0000-0000-0000-000000000001','fa050000-0000-0000-0000-000000000054','fa050000-0000-0000-0000-000000000073','fa050000-0000-0000-0000-000000000022','V-5','pre_work','Raised on the deputys purchase, Admin-only project',50,'fa050000-0000-0000-0000-000000000012');
select set_config('pmo.po_variation_write','',true);
set local role authenticated;
-- flat route (project 21): everyone dev admits still decides
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select is(public.procurement_amount_eligibility('fa050000-0000-0000-0000-000000000041',150),'allowed','F: eligibility allows a Project Manager who is not the named default, as on dev');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select is(public.procurement_amount_eligibility('fa050000-0000-0000-0000-000000000041',150),'allowed','F: eligibility allows the deputy');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000012","role":"authenticated"}';
select is(public.procurement_amount_eligibility('fa050000-0000-0000-0000-000000000041',150),'requester','F: eligibility refuses the requester');
select throws_ok($$select approve_procurement_amount('fa050000-0000-0000-0000-000000000041',150)$$,'42501','separation of duties: requester cannot approve the procurement amount','F: the requester cannot approve a top-up');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select lives_ok($$select approve_procurement_amount('fa050000-0000-0000-0000-000000000041',150)$$,'F: a Project Manager who is not the named default approves the top-up, as on dev');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select route||'/'||cardinality(approver_ids)||'/'||coalesce(approver_ids[1]::text,'') from po_variation_route('fa050000-0000-0000-0000-000000000061')),'flat/1/fa050000-0000-0000-0000-000000000013','F: the shown variation route stays flat and names the deputy');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select lives_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000061',true,null)$$,'F: a Project Manager who is not the named default decides the variation, as on dev');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select throws_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000062',true,null)$$,'42501','separation of duties: the requester cannot approve or reject their own variation','F: a deputy cannot decide the variation they raised');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select route||'/'||cardinality(approver_ids)||'/'||coalesce(approver_ids[1]::text,'') from po_variation_route('fa050000-0000-0000-0000-000000000062')),'flat/1/fa050000-0000-0000-0000-000000000014','F: with the deputy as requester the project manager is named');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000014","role":"authenticated"}';
select lives_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000062',true,null)$$,'F: the project manager decides the deputys variation');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select route||'/'||cardinality(approver_ids)||'/'||coalesce(approver_ids[1]::text,'') from po_variation_route('fa050000-0000-0000-0000-000000000063')),'flat/1/fa050000-0000-0000-0000-000000000014','N1 the deputy who raised the purchase is not the approver of a variation on it: the project manager is');
-- Admin-only on dev (project 22): the default approvers decide, nobody else but an Admin
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select is(public.procurement_amount_eligibility('fa050000-0000-0000-0000-000000000071',150),'routing','A: eligibility says routing for a Project Manager who is not the default');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select is(public.procurement_amount_eligibility('fa050000-0000-0000-0000-000000000071',150),'allowed','A: eligibility allows the default approver');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select throws_like($$select approve_procurement_amount('fa050000-0000-0000-0000-000000000071',150)$$,'approval routing: % requires a named approver','A: a Project Manager who is not the default cannot approve a top-up');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select lives_ok($$select approve_procurement_amount('fa050000-0000-0000-0000-000000000071',150)$$,'A: the default approver approves a top-up where dev said Admin-only');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select route||'/'||cardinality(approver_ids)||'/'||coalesce(approver_ids[1]::text,'') from po_variation_route('fa050000-0000-0000-0000-000000000064')),'project/1/fa050000-0000-0000-0000-000000000013','A: the shown variation route names the default approver');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000015","role":"authenticated"}';
select throws_like($$select decide_po_variation('fa050000-0000-0000-0000-000000000064',true,null)$$,'approval routing: % requires a named approver','A: a Project Manager who is not the default cannot decide a variation');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select lives_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000064',true,null)$$,'A: the default approver decides a variation');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select route||'/'||cardinality(approver_ids)||'/'||coalesce(approver_ids[1]::text,'') from po_variation_route('fa050000-0000-0000-0000-000000000065')),'project/1/fa050000-0000-0000-0000-000000000014','N1 the deputy who raised the purchase is not the approver where dev said Admin-only: the project manager is');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000013","role":"authenticated"}';
select throws_like($$select decide_po_variation('fa050000-0000-0000-0000-000000000065',true,null)$$,'approval routing: % requires a named approver','N1 the deputy cannot decide a variation on their own purchase where dev said Admin-only');
set local request.jwt.claims = '{"sub":"fa050000-0000-0000-0000-000000000014","role":"authenticated"}';
select lives_ok($$select decide_po_variation('fa050000-0000-0000-0000-000000000065',true,null)$$,'N1 the project manager decides it');
select * from finish();
rollback;
