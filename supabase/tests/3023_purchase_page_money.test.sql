-- Money and filter examples use the same inputs and expected results as procurementMoney and needsYou.
begin;
select plan(30);
insert into organizations (id, name) values ('30231000-0000-0000-0000-000000000001', 'Page money');
insert into org_plans (org_id, plan_id) values ('30231000-0000-0000-0000-000000000001', 'enterprise');
insert into org_features (org_id, feature_key, enabled) values ('30231000-0000-0000-0000-000000000001', 'procurement', true);
insert into auth.users (id,email) values
 ('30231000-0000-0000-0000-0000000000a1','page-money-admin@example.com'),
 ('30231000-0000-0000-0000-0000000000a2','page-money-requester@example.com');
insert into profiles (id,org_id,full_name,email,role,status) values
 ('30231000-0000-0000-0000-0000000000a1','30231000-0000-0000-0000-000000000001','Admin','page-money-admin@example.com','Admin','active'),
 ('30231000-0000-0000-0000-0000000000a2','30231000-0000-0000-0000-000000000001','Requester','page-money-requester@example.com','Engineer','active');
insert into procurements (id,org_id,title,status,requested_by_id,total_value,approved_total_value,currency)
select md5('3023-money-' || label)::uuid, '30231000-0000-0000-0000-000000000001', label, state::procurement_status,
       '30231000-0000-0000-0000-0000000000a2', amount, 1000, 'USD'
from (values ('Header only','Draft',100), ('Request unknown','Draft',200), ('Order known','Ordered',999),
 ('Partial payment','Vendor Invoiced',999), ('Unknown invoice with order','Vendor Invoiced',999),
 ('No amount invoice','Vendor Invoiced',999), ('ERP invoice','Vendor Invoiced',999),
 ('Mixed invoice','Vendor Invoiced',999), ('Wait approval','Requested',15), ('No bills','Vendor Invoiced',10),
 ('Paid complete','Paid',75)) x(label,state,amount);
insert into procurements (id,org_id,title,status,requested_by_id,total_value,approved_total_value,currency)
values (md5('3023-money-Euro header')::uuid,'30231000-0000-0000-0000-000000000001','Euro header','Draft',
 '30231000-0000-0000-0000-0000000000a2',30,1000,'EUR');
insert into purchase_requests (org_id,procurement_id,pr_number,status,date,amount,currency,external_ref)
values ('30231000-0000-0000-0000-000000000001',md5('3023-money-Request unknown')::uuid,'PR-MONEY-NULL','Submitted','2026-01-01',null,'USD','REQUEST-REFERENCE');
insert into purchase_orders (org_id,procurement_id,po_number,status,date,amount,currency,external_ref) values
 ('30231000-0000-0000-0000-000000000001',md5('3023-money-Order known')::uuid,'PO-MONEY-1','Issued','2026-01-01',80,'USD','ORDER-REFERENCE'),
 ('30231000-0000-0000-0000-000000000001',md5('3023-money-Unknown invoice with order')::uuid,'PO-MONEY-2','Issued','2026-01-01',70,'USD',null);
insert into procurement_invoices (id,org_id,procurement_id,vi_number,invoice_date,status,amount,tax_treatment,tax_amount,currency,external_ref) values
 ('30231000-0000-0000-0000-000000000101','30231000-0000-0000-0000-000000000001',md5('3023-money-Partial payment')::uuid,'VI-MONEY-1','2026-01-01','Received',100,'exclusive',0,'USD','INVOICE-REFERENCE'),
 ('30231000-0000-0000-0000-000000000102','30231000-0000-0000-0000-000000000001',md5('3023-money-Unknown invoice with order')::uuid,'VI-MONEY-2','2026-01-01','Received',null,'exclusive',0,'USD',null),
 ('30231000-0000-0000-0000-000000000103','30231000-0000-0000-0000-000000000001',md5('3023-money-No amount invoice')::uuid,'VI-MONEY-3','2026-01-01','Received',null,'exclusive',0,'USD',null),
 ('30231000-0000-0000-0000-000000000104','30231000-0000-0000-0000-000000000001',md5('3023-money-Mixed invoice')::uuid,'VI-MONEY-4','2026-01-01','Received',50,'exclusive',0,'USD',null);
insert into payments (org_id,procurement_id,invoice_id,pay_number,status,date,amount,currency)
values ('30231000-0000-0000-0000-000000000001',md5('3023-money-Partial payment')::uuid,
 '30231000-0000-0000-0000-000000000101','PAY-MONEY-1','Paid','2026-01-02',40,'USD'),
 ('30231000-0000-0000-0000-000000000001',md5('3023-money-Partial payment')::uuid,
 '30231000-0000-0000-0000-000000000101','PAY-MONEY-2','Scheduled','2026-01-03',30,'USD');
insert into erp_purchase_documents (id,org_id,erp_doctype,erp_name,currency,grand_total,outstanding_amount,erp_docstatus,erp_modified) values
 ('30231000-0000-0000-0000-000000000201','30231000-0000-0000-0000-000000000001','Purchase Invoice','ERP-MONEY-1','USD',100,60,1,'2026-01-01'),
 ('30231000-0000-0000-0000-000000000202','30231000-0000-0000-0000-000000000001','Purchase Invoice','ERP-MONEY-2','USD',100,60,1,'2026-01-01');
insert into procurement_erp_links (org_id,procurement_id,erp_purchase_document_id) values
 ('30231000-0000-0000-0000-000000000001',md5('3023-money-ERP invoice')::uuid,'30231000-0000-0000-0000-000000000201'),
 ('30231000-0000-0000-0000-000000000001',md5('3023-money-Mixed invoice')::uuid,'30231000-0000-0000-0000-000000000202');
create function pg_temp.filtered_metric(q text, metric text) returns numeric language sql stable as $$
 select sum((t->>metric)::numeric) from jsonb_array_elements(public.purchase_list_page(null,null,jsonb_build_object('q',q))->'filtered_totals') t
$$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"30231000-0000-0000-0000-0000000000a1","role":"authenticated"}',true);
select is(pg_temp.filtered_metric('Header only','known_amount'),100::numeric,'header fallback is used without later documents');
select is(pg_temp.filtered_metric('Euro header','known_amount'),30::numeric,'foreign currency is kept in its own amount');
select is((select t->>'currency' from jsonb_array_elements(public.purchase_list_page(null,null,'{"q":"Euro header"}'::jsonb)->'filtered_totals') t),'EUR','currency groups are never blended');
select is(pg_temp.filtered_metric('Request unknown','known_amount'),200::numeric,'unknown request falls back to header');
select is(pg_temp.filtered_metric('Order known','known_amount'),80::numeric,'order is more real than header');
select is(pg_temp.filtered_metric('Partial payment','known_amount'),40::numeric,'paid amount takes precedence');
select is(pg_temp.filtered_metric('Partial payment','unpaid_known_amount'),60::numeric,'unpaid subtracts paid amount');
select is(pg_temp.filtered_metric('Partial payment','pay_known_amount'),60::numeric,'pay basis uses unpaid for invoiced purchases');
select is(pg_temp.filtered_metric('Paid complete','pay_known_amount'),0::numeric,'pay basis counts a paid purchase as zero');
select is(pg_temp.filtered_metric('Unknown invoice with order','known_amount'),70::numeric,'unknown invoice falls back to known order');
select is(pg_temp.filtered_metric('Unknown invoice with order','unpaid_unknown_count'),1::numeric,'unknown invoice makes unpaid unknown');
select is(pg_temp.filtered_metric('No amount invoice','unknown_count'),1::numeric,'unrecorded latest value stays unknown');
select is(pg_temp.filtered_metric('ERP invoice','known_amount'),100::numeric,'ERP-only invoice contributes its gross amount');
select is(pg_temp.filtered_metric('ERP invoice','unpaid_known_amount'),60::numeric,'ERP-only invoice uses outstanding');
select is(pg_temp.filtered_metric('Mixed invoice','known_amount'),150::numeric,'native and linked ERP invoices both count');
select is(pg_temp.filtered_metric('Mixed invoice','unpaid_known_amount'),150::numeric,'mixed invoices use aggregate invoiced less paid');
select is((public.purchase_list_page()->>'needs_you_total')::integer,6,'needs-you covers approval, receipt and unpaid native invoice hints');
select is((select sum((t->>'needs_known_amount')::numeric) from jsonb_array_elements(public.purchase_list_page()->'needs_you_totals') t),305::numeric,'needs-you totals combine receipt, approval and unpaid values');
select is((select sum((t->>'needs_unknown_count')::numeric) from jsonb_array_elements(public.purchase_list_page()->'needs_you_totals') t),2::numeric,'needs-you totals retain unknown invoice values');
select is((public.purchase_list_page(null,null,'{"tab":"needs-you","q":"Partial payment"}'::jsonb)->>'filtered_total')::integer,1,'needs-you and search filters compose');
select is((select (t->>'needs_known_amount')::numeric from jsonb_array_elements(public.purchase_list_page(null,null,'{"tab":"needs-you","q":"Partial payment"}'::jsonb)->'filtered_totals') t),60::numeric,'needs-you pay total uses unpaid balance');
select is((public.purchase_list_page(null,null,'{"tab":"needs-you","q":"ERP invoice"}'::jsonb)->>'filtered_total')::integer,0,'linked ERP invoice alone does not create a native invoice queue hint');
select is((public.purchase_list_page(null,null,'{"q":"order-reference"}'::jsonb)->>'filtered_total')::integer,1,'search includes order references, ignoring case');
select is((public.purchase_list_page(null,null,'{"q":"request-reference"}'::jsonb)->>'filtered_total')::integer,1,'search includes purchase request references');
select is((public.purchase_list_page(null,null,'{"q":"invoice-reference"}'::jsonb)->>'filtered_total')::integer,1,'search includes invoice references');
select is((public.purchase_list_page(null,null,'{"statusMode":"group","status":"Ordered"}'::jsonb)->>'filtered_total')::integer,7,'ordered group includes ordered, received and invoiced');
select is((public.purchase_list_page(null,null,'{"statusMode":"exact","status":"Ordered"}'::jsonb)->>'filtered_total')::integer,1,'exact status does not include the group');
select is((public.purchase_list_page(null,null,'{"stage":"pay"}'::jsonb)->>'filtered_total')::integer,7,'pay stage includes invoiced and paid');
select is((public.purchase_list_page(null,null,'{"category":"none","next":"needs-approval"}'::jsonb)->>'filtered_total')::integer,1,'uncategorized and next-step filters compose');
select throws_ok($$select public.purchase_list_page(null,null,'[]'::jsonb)$$,'22023','filters must be an object','non-object filters are refused');
select * from finish();
rollback;
