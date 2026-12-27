-- 3114: the stage of a purchase captured from the accounting system follows ALL of its invoices (issue 3812).
-- One capture with a paid and an unpaid invoice must not read paid, whichever invoice the capture reads last.
-- Migration under test: 3114_captured_purchase_stage.sql.
begin;
select plan(29);
insert into organizations (id,name,default_currency) values ('31140000-0000-0000-0000-000000000001','Stage test','USD');
insert into auth.users (id,email) values ('31140000-0000-0000-0000-000000000002','stage-admin@example.test');
insert into profiles (id,org_id,full_name,email,role,status) values ('31140000-0000-0000-0000-000000000002','31140000-0000-0000-0000-000000000001','Admin','stage-admin@example.test','Admin','active');
insert into projects (id,org_id,name,status) values ('31140000-0000-0000-0000-000000000003','31140000-0000-0000-0000-000000000001','Project','Ongoing Project');
insert into companies (id,org_id,name,type) values ('31140000-0000-0000-0000-000000000004','31140000-0000-0000-0000-000000000001','Supplier','Vendor');
insert into external_refs (org_id,domain,pmo_record_id,external_tier,external_record_id) values ('31140000-0000-0000-0000-000000000001','companies','31140000-0000-0000-0000-000000000004','erpnext','Supplier:SUP-1');
insert into external_org_bindings (org_id,external_tier,site_url,secret_ref,config,activated_at,status) values
 ('31140000-0000-0000-0000-000000000001','erpnext','https://example.test','test-ref','{"company":"Example","project_map":{"31140000-0000-0000-0000-000000000003":"PROJECT"}}',now(),'active');
-- Documents. The capture reads orders first, then invoices by erp_modified, so erp_modified fixes the order each capture reads them in.
insert into erp_purchase_documents(org_id,erp_doctype,erp_name,supplier,supplier_name,currency,net_total,grand_total,erp_docstatus,erp_status,erp_project,project_ids,purchase_orders,erp_modified)
select '31140000-0000-0000-0000-000000000001','Purchase Invoice',v.n,'SUP-1','Supplier','USD',100,100,1,v.s,'PROJECT',array['31140000-0000-0000-0000-000000000003'::uuid],
       case when v.o is null then '{}'::text[] else array[v.o] end, v.m::timestamptz
  from (values
    ('A-PAID','Paid',null,'2026-02-01'),('A-UNPAID','Unpaid',null,'2026-02-02'),
    ('B-UNPAID','Unpaid',null,'2026-02-01'),('B-PAID','Paid',null,'2026-02-02'),
    ('C-PAID-1','Paid',null,'2026-02-01'),('C-PAID-2','Paid',null,'2026-02-02'),
    ('D-UNPAID','Unpaid',null,'2026-02-01'),
    ('E-PAID','Paid',null,'2026-02-01'),
    ('F-PART','Partly Paid',null,'2026-02-01'),('F-PAID','Paid',null,'2026-02-02'),
    ('I-UNPAID','Unpaid','I-ORDER','2026-02-01'),
    ('H-PAID','Paid','H-ORDER','2026-02-01'),('H-UNPAID','Unpaid','H-ORDER','2026-02-02')) v(n,s,o,m);
insert into erp_purchase_documents(org_id,erp_doctype,erp_name,supplier,supplier_name,currency,net_total,grand_total,erp_docstatus,erp_status,erp_project,project_ids,erp_modified)
select '31140000-0000-0000-0000-000000000001','Purchase Order',v.n,'SUP-1','Supplier','USD',100,100,1,'To Bill','PROJECT',array['31140000-0000-0000-0000-000000000003'::uuid],'2026-01-01'
  from (values ('G-ORDER'),('H-ORDER'),('I-ORDER')) v(n);
insert into budget_category_account_map (org_id,category,erp_account) values ('31140000-0000-0000-0000-000000000001','Materials','Cost');
insert into erp_account_mirror(org_id,company,erp_name,account_name,root_type,report_type,is_group,account_currency,lft,rgt,refresh_id)
values ('31140000-0000-0000-0000-000000000001','Example','Cost','Cost','Expense','Profit and Loss',false,'USD',1,2,'31140000-0000-0000-0000-000000000012');
insert into erp_gl_entry_mirror (org_id,erp_name,company,account,project,voucher_type,voucher_no,posting_date,debit,credit,is_cancelled,erp_modified)
select org_id,'GL-'||erp_name,'Example','Cost','PROJECT','Purchase Invoice',erp_name,'2026-02-01',100,0,false,'2026-02-01'
  from erp_purchase_documents where org_id='31140000-0000-0000-0000-000000000001' and erp_doctype='Purchase Invoice';
insert into erp_capture_feed_witnesses(org_id,binding_id,feed_kind,started_at,ledger_currency)
select b.org_id,b.id,k.kind,now(),case when k.kind='ledger' then 'USD' end from external_org_bindings b cross join (values ('purchases'),('ledger')) k(kind)
where b.org_id='31140000-0000-0000-0000-000000000001';
insert into erp_financial_statement_snapshot(org_id,company,snapshot_id,source_generation,statement,scope_kind,view_kind,period_kind,current_start,current_end,prior_start,prior_end,currency,as_of,published_at,capture_started_at,capture_completed_at,payload,raw_reports,has_activity,display_precision,display_rounding_method)
values ('31140000-0000-0000-0000-000000000001','Example','31140000-0000-0000-0000-000000000010','31140000-0000-0000-0000-000000000011','trial_balance','company','account_breakdown','month','2026-01-01','2026-01-31','2025-01-01','2025-01-31','IDR',now(),now(),now(),now(),'{"current":{"rows":[]},"prior":{"rows":[]}}','{"current":"{}","prior":"{}"}',false,2,'erpnext_report_output');
insert into erp_financial_statement_published_context(org_id,company,snapshot_id,source_generation,context)
values ('31140000-0000-0000-0000-000000000001','Example','31140000-0000-0000-0000-000000000010','31140000-0000-0000-0000-000000000011','{"presentation":{"context":{"raw":{"company":{"name":"Example","currency":"IDR"}}}}}');
insert into erp_actuals_snapshot(org_id,project_id,account,fiscal_year,net,as_of,snapshot_id,created_at)
values ('31140000-0000-0000-0000-000000000001','31140000-0000-0000-0000-000000000003','Cost','2026',100,now(),'31140000-0000-0000-0000-000000000013',now());

-- One capture of the named documents: the current revision is read as the Admin, the capture runs as the service role.
-- A request is repeated with the revision it first used, as a real retry is (the revision is part of the stored request).
create function pg_temp.cap(p_request uuid, p_names text[], p_dry boolean default false) returns jsonb language plpgsql as $$
declare v_rev text; v_ids jsonb; v_res jsonb;
begin
  select jsonb_agg(id::text order by erp_name) into v_ids from public.erp_purchase_documents
   where org_id='31140000-0000-0000-0000-000000000001' and erp_name = any(p_names);
  set local role authenticated;
  perform set_config('request.jwt.claims','{"sub":"31140000-0000-0000-0000-000000000002","role":"authenticated"}',true);
  v_rev := coalesce(nullif(current_setting('stage.rev_'||replace(p_request::text,'-','_'),true),''),public.purchase_capture_source_page(null,null,500)->>'revision');
  perform set_config('stage.rev_'||replace(p_request::text,'-','_'),v_rev,true);
  reset role;
  set local role service_role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  v_res := public.capture_history_apply('31140000-0000-0000-0000-000000000002','31140000-0000-0000-0000-000000000003',p_request,v_rev,v_ids,
    '{"order":2,"supplier_invoice":2}'::jsonb,p_dry);
  reset role;
  return v_res;
end $$;
create function pg_temp.stage(p_request uuid) returns text language sql as $$
  select p.record_only_stage from public.erp_purchase_captures c join public.procurements p on p.id=c.procurement_id where c.request_id=p_request $$;
create function pg_temp.capture_stage(p_request uuid) returns text language sql as $$
  select c.stage from public.erp_purchase_captures c where c.request_id=p_request $$;

-- A: the paid invoice is read first, the unpaid one last.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000a1',array['A-PAID','A-UNPAID'])->>'outcome','create','a paid and an unpaid invoice capture together');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000a1'),'part_paid','paid read first: the purchase is part paid');
select is(pg_temp.capture_stage('31140000-0000-0000-0000-0000000000a1'),'part_paid','paid read first: the capture row says part paid');
-- B: the unpaid invoice is read first, the paid one last.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000b1',array['B-UNPAID','B-PAID'])->>'outcome','create','an unpaid and a paid invoice capture together');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000b1'),'part_paid','paid read last: the purchase is not paid');
select is(pg_temp.capture_stage('31140000-0000-0000-0000-0000000000b1'),'part_paid','paid read last: the capture row is not paid');
-- C: every invoice is paid.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000c1',array['C-PAID-1','C-PAID-2'])->>'outcome','create','two paid invoices capture together');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000c1'),'paid','all invoices paid: the purchase is paid');
select is(pg_temp.capture_stage('31140000-0000-0000-0000-0000000000c1'),'paid','all invoices paid: the capture row is paid');
-- D, E: one invoice keeps its own state.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000d1',array['D-UNPAID'])->>'outcome','create','one unpaid invoice captures');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000d1'),'invoiced','one unpaid invoice is invoiced');
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000e1',array['E-PAID'])->>'outcome','create','one paid invoice captures');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000e1'),'paid','one paid invoice is paid');
-- F: a part paid and a paid invoice are not paid.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000f1',array['F-PART','F-PAID'])->>'outcome','create','a part paid and a paid invoice capture together');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000f1'),'part_paid','part paid read first: the purchase is part paid');
-- G: an order alone stays ordered.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000a7',array['G-ORDER'])->>'outcome','create','an order captures alone');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000a7'),'ordered','an order alone is ordered');
-- H: an order with a paid and an unpaid invoice.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000b8',array['H-ORDER','H-PAID','H-UNPAID'])->>'outcome','create','an order with a paid and an unpaid invoice captures');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000b8'),'part_paid','an order family with one unpaid invoice is part paid');
-- I: invoices attached later to a captured order count together with the ones already linked.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000c9',array['I-ORDER','I-UNPAID'])->>'outcome','create','an order with an unpaid invoice captures');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000c9'),'invoiced','the captured order is invoiced');
insert into erp_purchase_documents(org_id,erp_doctype,erp_name,supplier,supplier_name,currency,net_total,grand_total,erp_docstatus,erp_status,erp_project,project_ids,purchase_orders,erp_modified)
values ('31140000-0000-0000-0000-000000000001','Purchase Invoice','I-PAID','SUP-1','Supplier','USD',100,100,1,'Paid','PROJECT',array['31140000-0000-0000-0000-000000000003'::uuid],array['I-ORDER'],'2026-02-02');
insert into erp_gl_entry_mirror (org_id,erp_name,company,account,project,voucher_type,voucher_no,posting_date,debit,credit,is_cancelled,erp_modified)
values ('31140000-0000-0000-0000-000000000001','GL-I-PAID','Example','Cost','PROJECT','Purchase Invoice','I-PAID','2026-02-01',100,0,false,'2026-02-01');
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000c8',array['I-ORDER','I-UNPAID','I-PAID'])->>'outcome','create','a paid invoice attaches later');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000c8'),'part_paid','a later paid invoice does not make the purchase paid');
select is(pg_temp.capture_stage('31140000-0000-0000-0000-0000000000c8'),'part_paid','the later capture row says part paid');
select is((select count(distinct procurement_id)::int from erp_purchase_captures where request_id in ('31140000-0000-0000-0000-0000000000c9','31140000-0000-0000-0000-0000000000c8')),1,'both captures are of one purchase');
-- A repeat of the same request, and a new request for the same documents, change nothing.
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000a1',array['A-PAID','A-UNPAID'])->>'outcome','skip','a repeated request is skipped');
select is(pg_temp.cap('31140000-0000-0000-0000-0000000000a2',array['A-PAID','A-UNPAID'])->>'outcome','matched','a new request for the same documents matches');
select is(pg_temp.stage('31140000-0000-0000-0000-0000000000a1'),'part_paid','a repeated capture gives the same stage');
-- The stage is the stage of the family on the stored purchase, for every capture above.
select is((select count(*)::int from erp_purchase_captures c join procurements p on p.id=c.procurement_id
            where c.org_id='31140000-0000-0000-0000-000000000001' and c.request_id <> '31140000-0000-0000-0000-0000000000c9' and c.stage is distinct from p.record_only_stage),0,'the newest capture row agrees with its purchase');

select * from finish();
rollback;
