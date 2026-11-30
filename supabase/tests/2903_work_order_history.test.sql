-- 2903_work_order_history.test.sql — docs/specs/opening-balances.spec.md FR-OPB-010..014. Migration under test: 2903_work_order_history.sql.
-- AC-OPB-010 only an active Admin of the organisation loads or reverses · AC-OPB-011 a Draft order with no activity becomes a finished past record ·
-- AC-OPB-012 its sales count once as invoiced, nothing to invoice, no stock or ledger row · AC-OPB-013 refusals · AC-OPB-014 reversal ·
-- AC-OPB-015 the report and the table follow the live work-order money rule: Admin, Executive, Finance read all, a Project Manager only
-- the projects they manage, no Engineer, light account, anon or other organisation.
begin;
create extension if not exists pgtap;
select plan(56);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('29030000-0000-0000-0000-000000000001', 'WOH Org',   'IDR', 'Asia/Jakarta', true),
  ('29030000-0000-0000-0000-000000000002', 'WOH Other', 'IDR', 'UTC', true);
insert into org_setup_workflow_settings (org_id, enabled) values
  ('29030000-0000-0000-0000-000000000001', true), ('29030000-0000-0000-0000-000000000002', true);
insert into auth.users (id, email) values
  ('29030000-0000-0000-0000-0000000000a1', 'woh-admin@example.invalid'),
  ('29030000-0000-0000-0000-0000000000a2', 'woh-fin@example.invalid'),
  ('29030000-0000-0000-0000-0000000000a3', 'woh-pm@example.invalid'),
  ('29030000-0000-0000-0000-0000000000a4', 'woh-exec@example.invalid'),
  ('29030000-0000-0000-0000-0000000000a5', 'woh-eng@example.invalid'),
  ('29030000-0000-0000-0000-0000000000a6', 'woh-off@example.invalid'),
  ('29030000-0000-0000-0000-0000000000a7', 'woh-light@example.invalid'),
  ('29030000-0000-0000-0000-0000000000b1', 'woh-xadmin@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29030000-0000-0000-0000-0000000000a1', '29030000-0000-0000-0000-000000000001', 'WOH Admin', 'woh-admin@example.invalid', 'Admin', 'active'),
  ('29030000-0000-0000-0000-0000000000a2', '29030000-0000-0000-0000-000000000001', 'WOH Fin',   'woh-fin@example.invalid',   'Finance', 'active'),
  ('29030000-0000-0000-0000-0000000000a3', '29030000-0000-0000-0000-000000000001', 'WOH PM',    'woh-pm@example.invalid',    'Project Manager', 'active'),
  ('29030000-0000-0000-0000-0000000000a4', '29030000-0000-0000-0000-000000000001', 'WOH Exec',  'woh-exec@example.invalid',  'Executive', 'active'),
  ('29030000-0000-0000-0000-0000000000a5', '29030000-0000-0000-0000-000000000001', 'WOH Eng',   'woh-eng@example.invalid',   'Engineer', 'active'),
  ('29030000-0000-0000-0000-0000000000a6', '29030000-0000-0000-0000-000000000001', 'WOH Off',   'woh-off@example.invalid',   'Admin', 'disabled'),
  ('29030000-0000-0000-0000-0000000000b1', '29030000-0000-0000-0000-000000000002', 'WOH XAdm',  'woh-xadmin@example.invalid', 'Admin', 'active');
-- A light account (field user): a Finance access level with the field-user built-in role, so only the light fence stops it.
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29030000-0000-0000-0000-0000000000a7', '29030000-0000-0000-0000-000000000001', 'WOH Light', 'woh-light@example.invalid', 'Finance', 'active', 'field_user');
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, currency, project_manager_id) values
  ('29030000-0000-0000-0000-0000000000c1', '29030000-0000-0000-0000-000000000001', 'WOH Project', 'Ongoing Project', 1000000, 'exclusive', 0, 'IDR',
   '29030000-0000-0000-0000-0000000000a3');
-- A second project the Project Manager does not manage (its manager is the Admin).
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, currency, project_manager_id) values
  ('29030000-0000-0000-0000-0000000000c2', '29030000-0000-0000-0000-000000000001', 'WOH Other Project', 'Ongoing Project', 1000000, 'exclusive', 0, 'IDR',
   '29030000-0000-0000-0000-0000000000a1');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('29030000-0000-0000-0000-0000000000e1', '29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c1', 'L1', 'Line', 'm', 10, 100);
insert into work_orders (id, org_id, project_id, title, client_po_number, status, order_value, tax_treatment, tax_amount, currency) values
  ('29030000-0000-0000-0000-000000000031', '29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c1', 'Finished A', 'SPK-001', 'Draft', 110000, 'inclusive', 10000, 'IDR'),
  ('29030000-0000-0000-0000-000000000032', '29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c1', 'Finished B', 'SPK-002', 'Draft', 50000, 'exclusive', 0, 'IDR'),
  ('29030000-0000-0000-0000-000000000033', '29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c1', 'Running',    'SPK-003', 'Issued', 40000, 'exclusive', 0, 'IDR'),
  ('29030000-0000-0000-0000-000000000034', '29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c1', 'With lines', 'SPK-004', 'Draft', 40000, 'exclusive', 0, 'IDR'),
  ('29030000-0000-0000-0000-000000000035', '29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c1', 'Billed',     'SPK-005', 'Draft', 40000, 'exclusive', 0, 'IDR'),
  ('29030000-0000-0000-0000-000000000036', '29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c2', 'Finished C', 'SPK-006', 'Draft', 70000, 'exclusive', 0, 'IDR');
-- A claim already recorded against a Draft order (as a mirror could leave it): its sales are in PMO already.
insert into progress_claims (org_id, project_id, work_order_id, kind, currency, gross_amount, created_by) values
  ('29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c1', '29030000-0000-0000-0000-000000000035', 'progress', 'IDR', 100, '29030000-0000-0000-0000-0000000000a1');
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-000000000034', '29030000-0000-0000-0000-0000000000e1', 5);

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select set_config('woh.day', (current_date - 30)::text, true);

-- AC-OPB-010: every role but an active Admin is refused, and nothing is written.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a2');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  '42501', 'only an Admin loads or reverses a finished work order''s past record', 'AC-OPB-010 Finance cannot load');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a3');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  '42501', null, 'AC-OPB-010 the Project Manager cannot load');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a4');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  '42501', null, 'AC-OPB-010 an Executive cannot load');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a5');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  '42501', null, 'AC-OPB-010 an Engineer cannot load');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a6');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  '42501', null, 'AC-OPB-010 a disabled Admin cannot load');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  'P0002', 'work order not found', 'AC-OPB-010 another organisation''s Admin cannot load onto this work order');
reset role;
select is((select count(*)::int from work_order_history), 0, 'AC-OPB-010 no refused load wrote a record');
select is((select status::text from work_orders where id = '29030000-0000-0000-0000-000000000031'), 'Draft', 'AC-OPB-010 the work order is still Draft');

-- AC-OPB-013: refusals for the Admin.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000033', current_setting('woh.day')::date, 1)$$,
  'P0001', null, 'AC-OPB-013 a running (Issued) work order is refused: it takes an opening balance');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000034', current_setting('woh.day')::date, 1)$$,
  'P0001', 'a past record carries totals only: import the finished work order without contract lines', 'AC-OPB-013 a work order with contract lines is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000035', current_setting('woh.day')::date, 1)$$,
  'P0001', 'this work order already has acceptances, claims or invoices in PMO', 'AC-OPB-013 a work order already billed in PMO is refused (counted once)');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_date + 1, 1)$$,
  '23514', null, 'AC-OPB-013 a finish date in the future is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', null, 1)$$,
  '23514', null, 'AC-OPB-013 a missing finish date is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, -1)$$,
  '23514', null, 'AC-OPB-013 a negative cost is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 1.005)$$,
  '23514', null, 'AC-OPB-013 a cost with more than 2 decimals is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, null)$$,
  '23514', null, 'AC-OPB-013 a missing cost is refused');

-- AC-OPB-011: the Admin loads two finished work orders.
select lives_ok($$select set_config('woh.a', public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000, ' file row 4 ')::text, true)$$,
  'AC-OPB-011 the Admin loads a finished work order''s past record');
select lives_ok($$select set_config('woh.b', public.load_work_order_history('29030000-0000-0000-0000-000000000032', current_setting('woh.day')::date, 55000.50)::text, true)$$,
  'AC-OPB-011 a second finished work order loads (cost above sales)');
select lives_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000036', current_setting('woh.day')::date, 20000)$$,
  'AC-OPB-011 a finished work order on another project loads');
reset role;
select is((select status::text from work_orders where id = '29030000-0000-0000-0000-000000000031'), 'Closed', 'AC-OPB-011 the work order is now Closed');
select is((select (closed_at at time zone 'Asia/Jakarta')::date from work_orders where id = '29030000-0000-0000-0000-000000000031'), current_setting('woh.day')::date,
  'AC-OPB-011 it closed on the finish date in the organisation''s calendar');
select is((select sales_amount from work_order_history where id = current_setting('woh.a')::uuid), 100000.00::numeric, 'AC-OPB-011 sales is the net order value (tax taken out)');
select is((select note from work_order_history where id = current_setting('woh.a')::uuid), 'file row 4', 'AC-OPB-011 the note is kept, trimmed');
select is((select count(*)::int from audit_events where action = 'work_order_history.load' and entity_id = current_setting('woh.a')::uuid), 1, 'AC-OPB-011 the load is audited');
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 1)$$,
  'P0001', null, 'AC-OPB-013 a second past record on the same work order is refused');

-- AC-OPB-012: sales count once as invoiced; nothing left to invoice; no stock, ledger, claim or invoice row.
select is((select invoiced from work_order_billing where work_order_id = '29030000-0000-0000-0000-000000000031'), 100000.00::numeric, 'AC-OPB-012 the sales count as invoiced once');
select is((select remaining from work_order_billing where work_order_id = '29030000-0000-0000-0000-000000000031'), 0::numeric, 'AC-OPB-012 nothing remains to invoice');
select is((select count(*)::int from jsonb_array_elements(public.get_unbilled_work_orders(50)->'rows') r
            where r->>'work_order_id' in ('29030000-0000-0000-0000-000000000031', '29030000-0000-0000-0000-000000000032')), 0,
  'AC-OPB-012 a finished past record is never listed as still to invoice');
reset role;
select is((select count(*)::int from progress_claims where work_order_id in ('29030000-0000-0000-0000-000000000031', '29030000-0000-0000-0000-000000000032'))
        + (select count(*)::int from sales_invoices where work_order_id in ('29030000-0000-0000-0000-000000000031', '29030000-0000-0000-0000-000000000032'))
        + (select count(*)::int from stock_ledger where org_id = '29030000-0000-0000-0000-000000000001'), 0,
  'AC-OPB-012 no claim, invoice or stock ledger row is written');

-- AC-OPB-015: the report, sales against cost.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from public.work_order_history_report()), 3, 'AC-OPB-015 Finance reads every past record');
select is((select margin from public.work_order_history_report() where label = 'SPK-001'), 40000.00::numeric, 'AC-OPB-015 margin is sales less cost');
select is((select margin from public.work_order_history_report() where label = 'SPK-002'), -5000.50::numeric, 'AC-OPB-015 a loss shows as a negative margin');
select is((select loaded_by_name from public.work_order_history_report() where label = 'SPK-001'), 'WOH Admin', 'AC-OPB-015 who loaded is returned');
reset role;
-- Project Manager: only the projects they manage. mutation: drop the money-scope policy (mut:pm_scope) or the report's scope line (mut:report_pm_scope) and these go red.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a3');
select is((select count(*)::int from public.work_order_history_report()), 2, 'AC-OPB-015 a Project Manager reads the report rows of the project they manage');
select is((select count(*)::int from public.work_order_history_report() where label = 'SPK-006'), 0, 'AC-OPB-015 a Project Manager does not read another project''s past record in the report');
select is((select count(*)::int from public.work_order_history), 2, 'AC-OPB-015 a Project Manager reads the table rows of the project they manage');
select is((select count(*)::int from public.work_order_history where work_order_id = '29030000-0000-0000-0000-000000000036'), 0, 'AC-OPB-015 a Project Manager reads no other project''s row in the table');
reset role;
-- Executive reads every one. mutation: take Executive out of the role lists (mut:read_roles, mut:report_roles) and these go red.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a4');
select is((select count(*)::int from public.work_order_history_report()), 3, 'AC-OPB-015 an Executive reads every past record in the report');
select is((select count(*)::int from public.work_order_history), 3, 'AC-OPB-015 an Executive reads every past record in the table');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a5');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  '42501', null, 'AC-OPB-010 an Engineer cannot load');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a6');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  '42501', null, 'AC-OPB-010 a disabled Admin cannot load');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000)$$,
  'P0002', 'work order not found', 'AC-OPB-010 another organisation''s Admin cannot load onto this work order');
reset role;
select is((select count(*)::int from work_order_history), 0, 'AC-OPB-010 no refused load wrote a record');
select is((select status::text from work_orders where id = '29030000-0000-0000-0000-000000000031'), 'Draft', 'AC-OPB-010 the work order is still Draft');

-- AC-OPB-013: refusals for the Admin.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000033', current_setting('woh.day')::date, 1)$$,
  'P0001', null, 'AC-OPB-013 a running (Issued) work order is refused: it takes an opening balance');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000034', current_setting('woh.day')::date, 1)$$,
  'P0001', 'a past record carries totals only: import the finished work order without contract lines', 'AC-OPB-013 a work order with contract lines is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000035', current_setting('woh.day')::date, 1)$$,
  'P0001', 'this work order already has acceptances, claims or invoices in PMO', 'AC-OPB-013 a work order already billed in PMO is refused (counted once)');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_date + 1, 1)$$,
  '23514', null, 'AC-OPB-013 a finish date in the future is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', null, 1)$$,
  '23514', null, 'AC-OPB-013 a missing finish date is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, -1)$$,
  '23514', null, 'AC-OPB-013 a negative cost is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 1.005)$$,
  '23514', null, 'AC-OPB-013 a cost with more than 2 decimals is refused');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, null)$$,
  '23514', null, 'AC-OPB-013 a missing cost is refused');

-- AC-OPB-011: the Admin loads two finished work orders.
select lives_ok($$select set_config('woh.a', public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 60000, ' file row 4 ')::text, true)$$,
  'AC-OPB-011 the Admin loads a finished work order''s past record');
select lives_ok($$select set_config('woh.b', public.load_work_order_history('29030000-0000-0000-0000-000000000032', current_setting('woh.day')::date, 55000.50)::text, true)$$,
  'AC-OPB-011 a second finished work order loads (cost above sales)');
select lives_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000036', current_setting('woh.day')::date, 20000)$$,
  'AC-OPB-011 a finished work order on another project loads');
reset role;
select is((select status::text from work_orders where id = '29030000-0000-0000-0000-000000000031'), 'Closed', 'AC-OPB-011 the work order is now Closed');
select is((select (closed_at at time zone 'Asia/Jakarta')::date from work_orders where id = '29030000-0000-0000-0000-000000000031'), current_setting('woh.day')::date,
  'AC-OPB-011 it closed on the finish date in the organisation''s calendar');
select is((select sales_amount from work_order_history where id = current_setting('woh.a')::uuid), 100000.00::numeric, 'AC-OPB-011 sales is the net order value (tax taken out)');
select is((select note from work_order_history where id = current_setting('woh.a')::uuid), 'file row 4', 'AC-OPB-011 the note is kept, trimmed');
select is((select count(*)::int from audit_events where action = 'work_order_history.load' and entity_id = current_setting('woh.a')::uuid), 1, 'AC-OPB-011 the load is audited');
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.load_work_order_history('29030000-0000-0000-0000-000000000031', current_setting('woh.day')::date, 1)$$,
  'P0001', null, 'AC-OPB-013 a second past record on the same work order is refused');

-- AC-OPB-012: sales count once as invoiced; nothing left to invoice; no stock, ledger, claim or invoice row.
select is((select invoiced from work_order_billing where work_order_id = '29030000-0000-0000-0000-000000000031'), 100000.00::numeric, 'AC-OPB-012 the sales count as invoiced once');
select is((select remaining from work_order_billing where work_order_id = '29030000-0000-0000-0000-000000000031'), 0::numeric, 'AC-OPB-012 nothing remains to invoice');
select is((select count(*)::int from jsonb_array_elements(public.get_unbilled_work_orders(50)->'rows') r
            where r->>'work_order_id' in ('29030000-0000-0000-0000-000000000031', '29030000-0000-0000-0000-000000000032')), 0,
  'AC-OPB-012 a finished past record is never listed as still to invoice');
reset role;
select is((select count(*)::int from progress_claims where work_order_id in ('29030000-0000-0000-0000-000000000031', '29030000-0000-0000-0000-000000000032'))
        + (select count(*)::int from sales_invoices where work_order_id in ('29030000-0000-0000-0000-000000000031', '29030000-0000-0000-0000-000000000032'))
        + (select count(*)::int from stock_ledger where org_id = '29030000-0000-0000-0000-000000000001'), 0,
  'AC-OPB-012 no claim, invoice or stock ledger row is written');

-- AC-OPB-015: the report, sales against cost.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from public.work_order_history_report()), 3, 'AC-OPB-015 Finance reads every past record');
select is((select margin from public.work_order_history_report() where label = 'SPK-001'), 40000.00::numeric, 'AC-OPB-015 margin is sales less cost');
select is((select margin from public.work_order_history_report() where label = 'SPK-002'), -5000.50::numeric, 'AC-OPB-015 a loss shows as a negative margin');
select is((select loaded_by_name from public.work_order_history_report() where label = 'SPK-001'), 'WOH Admin', 'AC-OPB-015 who loaded is returned');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a3');
select throws_ok($$select * from public.work_order_history_report()$$, '42501', 'only Admin and Finance read the past records', 'AC-OPB-015 the Project Manager cannot read the report');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a5');
select is((select count(*)::int from public.work_order_history), 0, 'AC-OPB-015 an Engineer reads no past-record money');
select throws_ok($$select * from public.work_order_history_report()$$, '42501', 'only Admin, Executive, Project Manager and Finance read the past records', 'AC-OPB-015 an Engineer cannot read the report');
reset role;
-- Light account: refused in the report and reads no row, though its access level could. mutation: drop assert_not_light() / the restrictive light policy.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a7');
select throws_ok($$select * from public.work_order_history_report()$$, '42501', null, 'AC-OPB-015 a light account cannot read the report');
select is((select count(*)::int from public.work_order_history), 0, 'AC-OPB-015 a light account reads no past-record row');
reset role;
-- Anon: no execute, no select. mutation: remove anon from the revoke lines.
select ok(not has_function_privilege('anon', 'public.work_order_history_report()', 'execute'), 'AC-OPB-015 anon cannot run the report');
select ok(not has_table_privilege('anon', 'public.work_order_history', 'select'), 'AC-OPB-015 anon cannot read the table');
select pg_temp.as_user('29030000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.work_order_history_report()), 0, 'AC-OPB-015 another organisation''s Admin sees none of these in the report');
select is((select count(*)::int from public.work_order_history), 0, 'AC-OPB-015 another organisation''s Admin reads no row');
select throws_ok($$select public.reverse_work_order_history(current_setting('woh.a')::uuid)$$, 'P0002', null, 'AC-OPB-014 another organisation''s Admin cannot reverse');
reset role;

-- AC-OPB-014: reversal returns the work order to Draft; Finance cannot reverse; a second reversal is refused.
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a2');
select throws_ok($$select public.reverse_work_order_history(current_setting('woh.a')::uuid)$$, '42501', null, 'AC-OPB-014 Finance cannot reverse');
reset role;
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a1');
reset role;
insert into progress_claims (org_id, project_id, work_order_id, kind, currency, gross_amount, created_by) values
  ('29030000-0000-0000-0000-000000000001', '29030000-0000-0000-0000-0000000000c1', '29030000-0000-0000-0000-000000000032', 'progress', 'IDR', 100, '29030000-0000-0000-0000-0000000000a1');
select pg_temp.as_user('29030000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.reverse_work_order_history(current_setting('woh.b')::uuid)$$, 'P0001', null, 'AC-OPB-014 a record with activity since cannot be reversed');
select lives_ok($$select public.reverse_work_order_history(current_setting('woh.a')::uuid)$$, 'AC-OPB-014 the Admin reverses a wrong past record');
select throws_ok($$select public.reverse_work_order_history(current_setting('woh.a')::uuid)$$, 'P0001', null, 'AC-OPB-014 a second reversal is refused');
reset role;
select is((select status::text || coalesce(closed_at::text, '') from work_orders where id = '29030000-0000-0000-0000-000000000031'), 'Draft',
  'AC-OPB-014 the work order is Draft again with no close date, ready for a corrected load');

-- The command line tool: the past-record calls are in the active-Admin `pmo rpc` tier, and a Finance token is refused there.
select set_config('request.jwt.claims','{"sub":"29030000-0000-0000-0000-0000000000a1","role":"authenticated","client_id":"pmo-cli"}',true);
select set_config('request.method','POST',true), set_config('request.path','/rpc/load_work_order_history',true);
select lives_ok('select api_client_request_guard()', 'AC-OPB-010 an Admin''s CLI token may load a past record');
select set_config('request.path','/rpc/work_order_history_report',true);
select lives_ok('select api_client_request_guard()', 'AC-OPB-015 an Admin''s CLI token may read the past-record report');
select set_config('request.jwt.claims','{"sub":"29030000-0000-0000-0000-0000000000a2","role":"authenticated","client_id":"pmo-cli"}',true);
select set_config('request.path','/rpc/load_work_order_history',true);
select throws_ok('select api_client_request_guard()', '42501', null, 'AC-OPB-010 a Finance CLI token cannot load a past record');

select * from finish();
rollback;
