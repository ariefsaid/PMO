-- #1507: the ledger health and the statement name the cost accounts no project is linked to, list an issued-material cost on an
-- account without a budget category, and say how many issued-material costs are held.
begin;
select plan(23);

insert into organizations (id, name) values
 ('31700000-0000-0000-0000-000000000001','Held A'), ('31700000-0000-0000-0000-000000000002','Held B');
insert into auth.users (id, email) values
 ('31700000-0000-0000-0000-0000000000e1','a3170-fin@example.test'), ('31700000-0000-0000-0000-0000000000e2','a3170-pm@example.test'),
 ('31700000-0000-0000-0000-0000000000e3','a3170-finb@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('31700000-0000-0000-0000-0000000000e1','31700000-0000-0000-0000-000000000001','Held Fin','a3170-fin@example.test','Finance','active'),
 ('31700000-0000-0000-0000-0000000000e2','31700000-0000-0000-0000-000000000001','Held PM','a3170-pm@example.test','Project Manager','active'),
 ('31700000-0000-0000-0000-0000000000e3','31700000-0000-0000-0000-000000000002','Held Fin B','a3170-finb@example.test','Finance','active');
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, config, activated_at) values
 ('31700000-0000-0000-0000-000000000001','odoo','https://odoo.example.test','fixture-a','active','{"connection":{"state":"healthy"},"odoo_company_id":1,"ledger_basis_at":"2026-01-01T00:00:00Z"}', now()),
 ('31700000-0000-0000-0000-000000000002','odoo','https://odoo.example.test','fixture-b','active','{"connection":{"state":"healthy"},"odoo_company_id":1,"ledger_basis_at":"2026-01-01T00:00:00Z"}', now());
insert into projects (id, org_id, code, name, status, project_manager_id) values
 ('31700000-0000-0000-0000-0000000000c1','31700000-0000-0000-0000-000000000001','HL-1','Held P1','Ongoing Project','31700000-0000-0000-0000-0000000000e2'),
 ('31700000-0000-0000-0000-0000000000c2','31700000-0000-0000-0000-000000000001','HL-2','Held P2','Ongoing Project',null);
insert into external_project_bindings (org_id, project_id, external_tier, external_container_id) values
 ('31700000-0000-0000-0000-000000000001','31700000-0000-0000-0000-0000000000c1','odoo','301'),
 ('31700000-0000-0000-0000-000000000001','31700000-0000-0000-0000-0000000000c2','odoo','302');
insert into external_master_records (org_id, external_tier, kind, external_id, name, active, attrs, source_write_date) values
 ('31700000-0000-0000-0000-000000000001','odoo','analytic_account','999','Head office',true,'{}','2026-01-01 00:00:00'),
 ('31700000-0000-0000-0000-000000000002','odoo','analytic_account','998','Other company cost',true,'{}','2026-01-01 00:00:00');
insert into budget_category_account_map (org_id, category, erp_account) values ('31700000-0000-0000-0000-000000000001','Labor','5100');
insert into erp_gl_entry_mirror (org_id, erp_name, account, project, voucher_type, voucher_no, posting_date, debit, credit, is_cancelled, erp_docstatus, erp_modified) values
 ('31700000-0000-0000-0000-000000000001','odoo:1:999','5100','999','account.move','A/1','2026-03-10',70,0,false,1,'2026-03-10 00:00:00'),
 ('31700000-0000-0000-0000-000000000001','odoo:2:998','5100','998','account.move','A/2','2026-03-11',5,0,false,1,'2026-03-11 00:00:00'),
 ('31700000-0000-0000-0000-000000000001','odoo:3:301','5900','301','account.move','A/3','2026-03-12',25,0,false,1,'2026-03-12 00:00:00');

-- Issued material: 240 + 10 on 5200 (no category) and 60 on 5100 (Labor) for project 1; a cancelled and a flagged line count nowhere.
insert into odoo_stock_cost_lines (org_id, analytic_line_id, company_id, analytic_account_id, odoo_product_id, unit_amount, debit, credit, account, posting_date, is_cancelled, double_count_risk, source_write_date, tie_state) values
 ('31700000-0000-0000-0000-000000000001',31,1,'301',77,2,240,0,'5200','2026-03-14',false,false,'2026-03-14 08:00:00','no-document'),
 ('31700000-0000-0000-0000-000000000001',32,1,'301',77,1,10,0,'5200','2026-03-14',false,false,'2026-03-14 08:00:00','no-document'),
 ('31700000-0000-0000-0000-000000000001',33,1,'301',77,1,60,0,'5100','2026-03-14',false,false,'2026-03-14 08:00:00','no-document'),
 ('31700000-0000-0000-0000-000000000001',34,1,'301',77,1,900,0,'5200','2026-03-14',true,false,'2026-03-14 08:00:00','no-document'),
 ('31700000-0000-0000-0000-000000000001',35,1,'301',77,1,800,0,'5200','2026-03-14',false,true,'2026-03-14 08:00:00','no-document');
insert into erp_actuals_snapshot (org_id, project_id, account, fiscal_year, debit, credit, net, source_report, snapshot_id) values
 ('31700000-0000-0000-0000-000000000001','31700000-0000-0000-0000-0000000000c1','5900','2026',25,0,25,'GL Entry','31700000-0000-0000-0000-00000000005a'),
 ('31700000-0000-0000-0000-000000000001','31700000-0000-0000-0000-0000000000c1','5200','2026',250,0,250,'Odoo stock issue','31700000-0000-0000-0000-00000000005a'),
 ('31700000-0000-0000-0000-000000000001','31700000-0000-0000-0000-0000000000c1','5100','2026',60,0,60,'Odoo stock issue','31700000-0000-0000-0000-00000000005a');
insert into external_sync_watermarks (org_id, external_tier, domain, watermark_cursor, updated_at) values
 ('31700000-0000-0000-0000-000000000001','odoo','ledger:odoo','{"w":"2026-03-14 09:00:00","id":9}', now()),
 ('31700000-0000-0000-0000-000000000001','odoo','ledger-caught-up:odoo','true', now());
insert into external_domain_ownership (org_id, external_tier, domain, created_at) values
 ('31700000-0000-0000-0000-000000000001','odoo','inventory', now() - interval '30 days');
insert into odoo_stock_cost_held_lines (org_id, analytic_line_id, odoo_product_id, product_name, source_write_date) values
 ('31700000-0000-0000-0000-000000000001',41,78,'Loose Sand','2026-03-14 08:00:00'),
 ('31700000-0000-0000-0000-000000000001',42,78,'Loose Sand','2026-03-14 08:00:00'),
 ('31700000-0000-0000-0000-000000000001',43,79,'Gravel','2026-03-14 08:00:00');

set local role authenticated;
set local request.jwt.claims = '{"sub":"31700000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is(get_odoo_ledger_health()#>>'{unlinked,count}' || '/' || (get_odoo_ledger_health()#>>'{unlinked,debit}'), '2/75.00', '#1507 lines on accounts no project uses are counted as unlinked');
select is(get_odoo_ledger_health()#>'{unlinked,accounts}', '["998", "Head office"]'::jsonb, '#1507 the accounts are named; one Odoo has not described yet, or only another company has, shows its number');
select is(get_odoo_ledger_health()#>>'{unattributed,count}', '0', '#1507 and none of them is counted as a line without a project');

select is(get_odoo_ledger_health()#>>'{unmapped,count}' || '/' || (get_odoo_ledger_health()#>>'{unmapped,debit}') || '/' || (get_odoo_ledger_health()#>>'{unmapped,credit}'), '3/275.00/0.00', '#1507 an issued-material cost without a budget category is listed with the ledger lines without one');
select is(get_odoo_ledger_health()#>'{unmapped,accounts}', '["5200", "5900"]'::jsonb, '#1507 its account is named with the others; a mapped account is not');
select is(get_odoo_ledger_health('31700000-0000-0000-0000-0000000000c1')#>>'{unmapped,debit}', '275.00', '#1507 project scope: its own issued material');
select is(get_odoo_ledger_health('31700000-0000-0000-0000-0000000000c2')#>>'{unmapped,count}', '0', '#1507 project scope: not the issued material of another project');

select is(get_odoo_ledger_health()->>'stockCostsHeld', '3', '#1507 the held issued-material costs are counted');
select is(get_odoo_ledger_health()->'stockHeld', '{"lines":3,"productCount":2,"products":["Gravel","Loose Sand"]}'::jsonb, '#1507 the product names cover the same lines as the count');
select is(get_odoo_statement('trial_balance','{"kind":"fiscal_year","start":"2026-01-01"}')#>>'{generation,stockCostsHeld}', '3', '#1507 the statement says how many are held');
select is(get_odoo_statement('trial_balance','{"kind":"fiscal_year","start":"2026-01-01"}')#>'{result,provenance,unlinked,accounts}', '["998", "Head office"]'::jsonb, '#1507 the statement names the unlinked accounts');
select is((get_odoo_statement('trial_balance','{"kind":"fiscal_year","start":"2026-01-01"}')#>>'{result,provenance,unlinked,debit}')::numeric, 75::numeric, '#1507 the statement counts them as unlinked');

set local request.jwt.claims = '{"sub":"31700000-0000-0000-0000-0000000000e2","role":"authenticated"}';
select is(get_odoo_ledger_health('31700000-0000-0000-0000-0000000000c1')->>'stockCostsHeld', '3', '#1507 a Project Manager is told too: the same status text is shown to them');
select is(get_odoo_ledger_health('31700000-0000-0000-0000-0000000000c1')->'unmapped', 'null'::jsonb, '#1507 ... and still reads no account and no amount');
select is(get_odoo_statement('profit_and_loss','{"kind":"fiscal_year","start":"2026-01-01"}','31700000-0000-0000-0000-0000000000c1')#>>'{generation,stockCostsHeld}', '3', '#1507 ... also on the project statement');

set local request.jwt.claims = '{"sub":"31700000-0000-0000-0000-0000000000e3","role":"authenticated"}';
select is(get_odoo_ledger_health()->>'stockCostsHeld', '0', '#1507 another organisation has none held');
select is(get_odoo_ledger_health()#>>'{unmapped,count}', '0', '#1507 another organisation sees none of these costs');

-- The feed itself, not a fixture, moves the count: a booked line leaves it, and a stopped feed counts nothing.
reset role;
set local role service_role;
select apply_odoo_stock_cost_page_with_held('31700000-0000-0000-0000-000000000001', ('[{"analytic_line_id":41,"company_id":1,"analytic_account_id":"999","picking_ref":"WH/OUT/1","odoo_product_id":78,"unit_amount":1,"debit":40,"credit":0,"account":"5200","posting_date":"' || current_date || '","fiscal_year":"2026","source_write_date":"2026-03-14 08:00:00"}]')::jsonb, '[]', '{"w":"2026-03-14 09:00:00","id":9}');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"31700000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is(get_odoo_ledger_health()->>'stockCostsHeld' || '/' || (get_odoo_ledger_health()#>>'{stockHeld,lines}'), '2/2', '#1507 a booked line leaves the count and the names together');
reset role;
select is((select analytic_account_id || '/' || debit from odoo_stock_cost_lines where org_id = '31700000-0000-0000-0000-000000000001' and analytic_line_id = 41), '999/40.00', '#1507 a cost on an account no project uses is a stored line, not a held one');
delete from external_domain_ownership where org_id = '31700000-0000-0000-0000-000000000001';
set local role authenticated;
select is(get_odoo_ledger_health()->>'stockCostsHeld' || '/' || coalesce(get_odoo_ledger_health()#>>'{stockHeld,lines}', 'none'), '0/none', '#1507 when Odoo no longer owns the inventory, both are gone together');

reset role;
select ok(not (select bool_or(prosecdef) from pg_proc where oid in ('public.get_odoo_ledger_health(uuid)'::regprocedure, 'public.get_odoo_statement(text,jsonb,uuid)'::regprocedure))
      and not has_function_privilege('anon','public.get_odoo_ledger_health(uuid)','execute')
      and not has_function_privilege('anon','public.get_odoo_statement(text,jsonb,uuid)','execute'), '#1507 both reads stay security invoker and closed to anonymous');

select ok(has_function_privilege('authenticated','public.odoo_stock_costs_held()','execute') and not has_function_privilege('anon','public.odoo_stock_costs_held()','execute'), '#1507 the count is closed to anonymous');
update profiles set status = 'disabled' where id = '31700000-0000-0000-0000-0000000000e2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"31700000-0000-0000-0000-0000000000e2","role":"authenticated"}';
select throws_ok('select odoo_stock_costs_held()', '42501', null, '#1507 a person who left the organisation does not read the count');
reset role;

select finish();
rollback;
