-- Role parity, paging and tenancy for the scoped purchase list (3023).
begin;
select plan(61);
insert into organizations (id, name, built_in_roles_enabled) values
  ('30230000-0000-0000-0000-000000000001', 'Scoped list A', true),
  ('30230000-0000-0000-0000-000000000002', 'Scoped list B', false);
insert into org_plans (org_id, plan_id) values
  ('30230000-0000-0000-0000-000000000001', 'enterprise'),
  ('30230000-0000-0000-0000-000000000002', 'enterprise');
insert into org_features (org_id, feature_key, enabled) values
  ('30230000-0000-0000-0000-000000000001', 'procurement', true),
  ('30230000-0000-0000-0000-000000000002', 'procurement', true);
insert into auth.users (id, email)
select ('30230000-0000-0000-0000-0000000000' || n)::uuid, 'scope-' || n || '@example.com'
from unnest(array['a1','b1','c1','d1','e1','f1','a2','a3','a4','a5']) n;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('30230000-0000-0000-0000-0000000000a1','30230000-0000-0000-0000-000000000001','Admin','scope-a1@example.com','Admin','active',null),
 ('30230000-0000-0000-0000-0000000000b1','30230000-0000-0000-0000-000000000001','Manager','scope-b1@example.com','Project Manager','active',null),
 ('30230000-0000-0000-0000-0000000000c1','30230000-0000-0000-0000-000000000001','Engineer','scope-c1@example.com','Engineer','active',null),
 ('30230000-0000-0000-0000-0000000000d1','30230000-0000-0000-0000-000000000001','Executive','scope-d1@example.com','Executive','active',null),
 ('30230000-0000-0000-0000-0000000000e1','30230000-0000-0000-0000-000000000001','Operations','scope-e1@example.com','Project Manager','active','operational_manager'),
 ('30230000-0000-0000-0000-0000000000f1','30230000-0000-0000-0000-000000000002','Other tenant','scope-f1@example.com','Admin','active',null),
 ('30230000-0000-0000-0000-0000000000a2','30230000-0000-0000-0000-000000000001','Finance','scope-a2@example.com','Finance','active',null),
 ('30230000-0000-0000-0000-0000000000a3','30230000-0000-0000-0000-000000000001','Buyer','scope-a3@example.com','Engineer','active','buyer'),
 ('30230000-0000-0000-0000-0000000000a4','30230000-0000-0000-0000-000000000001','Field','scope-a4@example.com','Engineer','active','field_user'),
 ('30230000-0000-0000-0000-0000000000a5','30230000-0000-0000-0000-000000000001','Inactive','scope-a5@example.com','Engineer','disabled',null);
insert into purchase_order_settings (org_id, order_job_roles)
values ('30230000-0000-0000-0000-000000000001', '{buyer}')
on conflict (org_id) do update set order_job_roles = excluded.order_job_roles;
insert into projects (id, org_id, name, status, project_manager_id)
select md5('3023-project-' || n)::uuid, '30230000-0000-0000-0000-000000000001', 'Project ' || n,
       'Ongoing Project', '30230000-0000-0000-0000-0000000000b1'
from generate_series(1, 102) n;
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency, created_at)
select md5('3023-purchase-' || n)::uuid, '30230000-0000-0000-0000-000000000001', 'Purchase ' || n,
       md5('3023-project-' || n)::uuid, '30230000-0000-0000-0000-0000000000c1', 'Draft', n, 'IDR',
       '2026-01-01T00:00:00Z'::timestamptz
from generate_series(1, 102) n;
update procurements set created_at = '2025-01-01T00:00:00Z' where id = md5('3023-purchase-102')::uuid;
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency) values
 ('30230000-0000-0000-0000-000000000101','30230000-0000-0000-0000-000000000001','Own overhead',null,'30230000-0000-0000-0000-0000000000b1','Draft',8,'IDR'),
 ('30230000-0000-0000-0000-000000000102','30230000-0000-0000-0000-000000000001','Other overhead',null,'30230000-0000-0000-0000-0000000000a1','Draft',9,'IDR'),
 ('30230000-0000-0000-0000-000000000103','30230000-0000-0000-0000-000000000002','Other org',null,'30230000-0000-0000-0000-0000000000f1','Draft',10,'IDR');
insert into erp_purchase_documents (id, org_id, erp_doctype, erp_name, currency, grand_total, outstanding_amount, erp_docstatus, erp_modified, doc_date)
values ('30230000-0000-0000-0000-000000000201','30230000-0000-0000-0000-000000000001','Purchase Invoice','SCOPED-ERP-1','IDR',100,60,1,'2026-01-01','2025-12-23');
insert into procurement_erp_links (org_id, procurement_id, erp_purchase_document_id)
values ('30230000-0000-0000-0000-000000000001',md5('3023-purchase-1')::uuid,'30230000-0000-0000-0000-000000000201');

-- Exercise the public cursor until exhausted, including equal timestamps across the 50-row boundary.
create function pg_temp.page_ids(p_filters jsonb default '{}'::jsonb) returns setof uuid language plpgsql as $$
declare result jsonb; row jsonb; last_created timestamptz; last_id uuid; n integer;
begin
  loop
    result := public.purchase_list_page(last_created, last_id, p_filters);
    n := jsonb_array_length(result->'rows');
    for row in select value from jsonb_array_elements(result->'rows') loop
      last_created := (row->>'created_at')::timestamptz;
      last_id := (row->>'id')::uuid;
      return next last_id;
    end loop;
    exit when n < 50;
  end loop;
end $$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
select throws_ok('select public.purchase_list_page()', '42501', 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this', 'light caller is refused by the page gate');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
select throws_ok('select public.purchase_list_page()', '42501', 'an active account is required to read purchases', 'disabled caller is refused by the page gate');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'total')::integer, 103, 'Manager sees own overhead and all 102 managed projects');
select is(jsonb_array_length(public.purchase_list_page()->'rows'), 50, 'first page has 50 rows');
select is((select count(*)::integer from pg_temp.page_ids()), 103, 'all pages include every scoped purchase');
select is((select count(distinct x)::integer from pg_temp.page_ids() x), 103, 'equal timestamps do not duplicate or skip rows');
select ok(not exists(select 1 from pg_temp.page_ids() x where x = '30230000-0000-0000-0000-000000000102'), 'unmanaged overhead is excluded');
select is((select (t->>'known_amount')::numeric from jsonb_array_elements(public.purchase_list_page()->'totals') t where t->>'currency' = 'IDR' and t->>'status' = 'Draft'), 5360::numeric, 'whole-set latest amounts include the linked ERP invoice and all pages');
select is((select (t->>'unpaid_known_amount')::numeric from jsonb_array_elements(public.purchase_list_page()->'totals') t where t->>'currency' = 'IDR' and t->>'status' = 'Draft'), 60::numeric, 'ERP invoice outstanding is the unpaid figure');
select set_eq('select * from pg_temp.page_ids()', $$select p.id from public.procurements_masked p left join public.projects j on j.id = p.project_id where p.requested_by_id = auth.uid() or j.project_manager_id = auth.uid()$$, 'Manager pages equal the former scope');
select is(public.purchase_list_page(null,null,jsonb_build_object('project',md5('3023-project-1')::uuid)) #>> '{rows,0,erp_documents,0,doc_date}', '2025-12-23', 'linked invoice stage date travels with its scoped purchase');
select is((public.purchase_list_page(null,null,jsonb_build_object('project',md5('3023-project-1')::uuid))->>'filtered_total')::integer,1,'project filter applies over the whole scope');
select is((select x->>'id' from jsonb_array_elements(public.purchase_list_page(null,null,'{"q":"Purchase 102"}'::jsonb)->'rows') x),md5('3023-purchase-102')::uuid::text,'a matching row appears even when outside the first unfiltered page');
select is(jsonb_array_length(public.purchase_list_page(null,null,'{"q":"absent-purchase"}'::jsonb)->'rows'),0,'zero matches return an empty page');
select is((select count(distinct x)::integer from pg_temp.page_ids('{"q":"Purchase"}'::jsonb) x),102,'filtered cursor crosses both boundaries without omissions or duplicates');
select is((public.purchase_list_page(null,null,'{"q":"engineer"}'::jsonb)->>'filtered_total')::integer,102,'search includes requester names');
select is((public.purchase_list_page(null,null,'{"raisedBy":"30230000-0000-0000-0000-0000000000c1"}'::jsonb)->>'filtered_total')::integer,102,'requester filter applies over the whole scope');
select throws_ok($$select public.purchase_list_page(now(), null)$$, '22023', 'both cursor fields are required', 'half a cursor is refused');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'total')::integer, 104, 'Admin sees the organisation set');
select is((select count(*)::integer from pg_temp.page_ids()), 104, 'Admin pages contain all visible rows');
select set_eq('select * from pg_temp.page_ids()', 'select id from public.procurements_masked', 'Admin pages equal the former scope');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'total')::integer, 102, 'Engineer sees their own requests');
select is((select count(*)::integer from pg_temp.page_ids()), 102, 'Engineer pages contain all own requests');
select set_eq('select * from pg_temp.page_ids()', 'select id from public.procurements_masked where requested_by_id = auth.uid()', 'Engineer pages equal the former scope');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000d1","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'total')::integer, 104, 'Executive sees the organisation set');
select set_eq('select * from pg_temp.page_ids()', 'select id from public.procurements_masked', 'Executive pages equal the former scope');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'total')::integer, 102, 'Operational Manager sees projects but not another person’s overhead');
select set_eq('select * from pg_temp.page_ids()', 'select id from public.procurements_masked', 'Operational Manager pages equal the former scope');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'total')::integer, 104, 'Finance sees the organisation set');
select set_eq('select * from pg_temp.page_ids()', 'select id from public.procurements_masked', 'Finance pages equal the former scope');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'total')::integer, 104, 'Buyer ordering right widens the Engineer scope');
select set_eq('select * from pg_temp.page_ids()', 'select id from public.procurements_masked', 'Buyer pages equal the former scope');
select ok((public.purchase_list_page()->>'may_order')::boolean, 'Buyer ordering right is included in the answer');
select ok(not has_function_privilege('anon', 'public.purchase_list_page(timestamp with time zone,uuid,jsonb)', 'EXECUTE'), 'anonymous cannot call the list');
select ok(has_function_privilege('authenticated', 'public.purchase_list_page(timestamp with time zone,uuid,jsonb)', 'EXECUTE'), 'authenticated can call the list');
reset role;
update organizations set hide_prices_from_requesters = true where id = '30230000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'total')::integer, 102, 'hiding prices preserves the Engineer scope');
select ok(not exists(select 1 from jsonb_array_elements(public.purchase_list_page()->'rows') r where r->>'total_value' is not null), 'hidden prices do not appear in page rows');
select is((select (t->>'unknown_count')::integer from jsonb_array_elements(public.purchase_list_page()->'totals') t where t->>'currency' = 'IDR' and t->>'status' = 'Draft'), 102, 'hidden prices are unknown in the whole-set totals');
reset role;
select set_config('request.jwt.claims', '{}', true);
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency) values
 ('30230000-0000-0000-0000-000000000301','30230000-0000-0000-0000-000000000001','Managed request',md5('3023-project-1')::uuid,'30230000-0000-0000-0000-0000000000c1','Requested',25,'IDR'),
 ('30230000-0000-0000-0000-000000000302','30230000-0000-0000-0000-000000000001','Own request',null,'30230000-0000-0000-0000-0000000000b1','Requested',35,'IDR');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((public.purchase_list_page()->>'needs_you_total')::integer,1,'Manager queue includes another requester on a managed project but not their own request');
select is((select x->>'id' from jsonb_array_elements(public.purchase_list_page(null,null,'{"tab":"needs-you"}'::jsonb)->'rows') x),'30230000-0000-0000-0000-000000000301','needs-you page contains the actionable purchase');
select is((select (t->>'needs_known_amount')::numeric from jsonb_array_elements(public.purchase_list_page()->'needs_you_totals') t where t->>'status' = 'Requested'),25::numeric,'Manager queue total is scoped to the actionable request');
-- Compare the same scope before and after changes between cursor requests.
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
create temporary table revision_3023 as select public.purchase_list_page() as first_page;
select is(jsonb_array_length(public.purchase_list_page(null,null,'{"remainder":true}') -> 'rows'), 50,
  'a first read always returns at most one page');
create temporary table tail_3023 as select public.purchase_list_page(
  (first_page #>> '{rows,49,created_at}')::timestamptz, (first_page #>> '{rows,49,id}')::uuid,
  '{"remainder":true}') as rest from revision_3023;
select is((select rest->>'set_revision' from tail_3023), (select first_page->>'set_revision' from revision_3023),
  'the whole tail has the same revision');
select is((select jsonb_array_length(rest->'rows') from tail_3023),
  (select (first_page->>'filtered_total')::int - 50 from revision_3023), 'whole-set continuation includes all remaining rows');
select is((select array_agg((r->>'id')::uuid order by n) from tail_3023,
  lateral jsonb_array_elements(rest->'rows') with ordinality as t(r,n)),
  array(select * from pg_temp.page_ids() offset 50), 'whole-set continuation preserves the regular cursor sequence');
select ok(coalesce((select first_page->>'set_revision' from revision_3023), '') <> '', 'set revision is nonempty');
select is(public.purchase_list_page(
  (select (first_page #>> '{rows,49,created_at}')::timestamptz from revision_3023),
  (select (first_page #>> '{rows,49,id}')::uuid from revision_3023))->>'set_revision',
  (select first_page->>'set_revision' from revision_3023), 'unchanged pages have the same revision');
reset role;
update procurements set title = 'Changed purchase' where id = md5('3023-purchase-102')::uuid;
set local role authenticated;
select isnt(public.purchase_list_page()->>'set_revision', (select first_page->>'set_revision' from revision_3023), 'an off-page purchase change changes revision');
update revision_3023 set first_page = public.purchase_list_page();
reset role;
update erp_purchase_documents set grand_total = 101, doc_date = '2025-12-24' where id = '30230000-0000-0000-0000-000000000201';
set local role authenticated;
select isnt(public.purchase_list_page()->>'set_revision', (select first_page->>'set_revision' from revision_3023), 'linked document amount and date change revision');
update revision_3023 set first_page = public.purchase_list_page(null,null,'{"raisedBy":"30230000-0000-0000-0000-0000000000c1"}'::jsonb);
reset role;
update procurements set requested_by_id = '30230000-0000-0000-0000-0000000000a1' where id = md5('3023-purchase-1')::uuid;
update procurements set requested_by_id = '30230000-0000-0000-0000-0000000000c1' where id = '30230000-0000-0000-0000-000000000102';
set local role authenticated;
select isnt(public.purchase_list_page(null,null,'{"raisedBy":"30230000-0000-0000-0000-0000000000c1"}'::jsonb)->>'set_revision',
  (select first_page->>'set_revision' from revision_3023), 'equal-count replacement changes revision');
update revision_3023 set first_page = public.purchase_list_page();
reset role;
update profiles set full_name = 'Renamed requester' where id = '30230000-0000-0000-0000-0000000000c1';
set local role authenticated;
select isnt(public.purchase_list_page()->>'set_revision', (select first_page->>'set_revision' from revision_3023), 'visible identity changes revision');
update revision_3023 set first_page = public.purchase_list_page();
reset role;
insert into procurement_status_events (procurement_id, org_id, from_status, to_status, notes)
values (md5('3023-purchase-102')::uuid, '30230000-0000-0000-0000-000000000001', 'Draft', 'Requested', 'Revision test');
set local role authenticated;
select isnt(public.purchase_list_page()->>'set_revision', (select first_page->>'set_revision' from revision_3023), 'off-page status event changes revision');
update revision_3023 set first_page = public.purchase_list_page();
reset role;
insert into procurement_receipts (org_id, procurement_id, gr_number, receipt_date, status)
values ('30230000-0000-0000-0000-000000000001', md5('3023-purchase-102')::uuid, 'REV-3023', '2026-01-01', 'Complete');
set local role authenticated;
select isnt(public.purchase_list_page()->>'set_revision', (select first_page->>'set_revision' from revision_3023), 'off-page receipt changes revision');
update revision_3023 set first_page = public.purchase_list_page();
reset role;
insert into procurement_items (org_id, procurement_id, name, quantity, rate)
values ('30230000-0000-0000-0000-000000000001', '30230000-0000-0000-0000-000000000301', 'Route amount', 1, 999);
set local role authenticated;
select isnt(public.purchase_list_page()->'approval_routes', (select first_page->'approval_routes' from revision_3023), 'route hint changes when request amount changes');
select isnt(public.purchase_list_page()->>'set_revision', (select first_page->>'set_revision' from revision_3023), 'route hint change changes revision');
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
update revision_3023 set first_page = public.purchase_list_page();
reset role;
update purchase_order_settings set order_job_roles = '{}' where org_id = '30230000-0000-0000-0000-000000000001';
set local role authenticated;
select isnt(public.purchase_list_page()->>'may_order', (select first_page->>'may_order' from revision_3023), 'ordering permission changes');
select isnt(public.purchase_list_page()->>'set_revision', (select first_page->>'set_revision' from revision_3023), 'permission change changes revision');
reset role;
insert into procurements (org_id, title, requested_by_id, status, total_value, currency)
select '30230000-0000-0000-0000-000000000001', 'Batch ' || n, '30230000-0000-0000-0000-0000000000a1', 'Draft', n, 'IDR'
from generate_series(1, 1051) n;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"30230000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is(jsonb_array_length(public.purchase_list_page('2099-01-01'::timestamptz,
  '30230000-0000-0000-0000-0000000000a1', '{"remainder":true}')->'rows'), 1000,
  'whole-set responses are bounded even when more rows remain');
reset role;
create temporary table original_purchase_page_3023 as
  select pg_get_functiondef('public.purchase_list_page(timestamp with time zone,uuid,jsonb)'::regprocedure) as definition;
select lives_ok('select public.assert_purchase_list_page_3023()', 'rollback guard accepts the shipped function');
do $$ begin
  execute replace((select definition from original_purchase_page_3023), 'v_result jsonb;', 'v_result jsonb; -- later replacement');
end $$;
select throws_ok('select public.assert_purchase_list_page_3023()', 'P0001', '3023 rollback: purchase_list_page is absent or has changed', 'rollback guard rejects a replacement that keeps the old marker');
do $$ begin execute (select definition from original_purchase_page_3023); end $$;
select lives_ok('select public.assert_purchase_list_page_3023()', 'rollback guard accepts the restored definition');
select * from finish();
rollback;
