-- 2877: the company procurement list computed on the server equals the browser's own figures, role by role.
-- The expected figures are the browser formulas' (pinned on the same rows by
-- pmo-portal/src/lib/procurement/__tests__/serverListOracle.test.ts); the random-row differential is
-- scripts/perf/procurement-list-differential.mjs (large seed, every role).
--
-- Mutation markers: each rule names the assertion that goes red when 2877 breaks it.
--   M1  Project Manager scope (own requests + managed projects)      -> "PM: own plus managed" (3 -> 6 or 0)
--   M2  approve needs the PM to manage the project                    -> "procurement manager: nothing to approve"
--   M3  pay basis uses the unpaid balance, not the paid amount        -> "Admin: Needs-you money" (1300)
--   M4  an Engineer's figures are the request amount only             -> "Engineer: request amounts only" (450, not 500)
--   M5  all-ERP bills: the unpaid balance is their outstanding sum    -> "Admin: unpaid tile" (USD 250, not 800)
--   M6  a voided bill neither counts nor dates                        -> "Admin: unpaid tile" + "oldest invoice date"
--   M7  hidden prices: no amount for a caller who may not see them    -> "hidden prices: Engineer gets no money"
--   M8  hidden prices: unchanged figures for one who may              -> "hidden prices: Admin figures unchanged"
--   M9  another organisation is never read                            -> "other organisation"
--   M10 receive needs Admin, the requester or the managing PM          -> "Finance: approve and pay only"
--   M11 filters: tab, status group, search on references, category, stage, project -> the six filter assertions
--   M12 value sort, page window and total                             -> "value sort" / "page window"
--   M13 stage band counts and per-currency totals                     -> "stage band"
--   M14 security invoker, signed-in only                              -> the three function-property assertions
begin;
create extension if not exists pgtap;
select plan(36);

insert into public.organizations (id, name, default_currency, built_in_roles_enabled) values
  ('28770000-0000-0000-0000-00000000000a', 'List A', 'IDR', true),
  ('28770000-0000-0000-0000-00000000000b', 'List B', 'IDR', true);
insert into auth.users (id, email)
select ('28770000-0000-0000-0000-0000000000' || n)::uuid, 'list-' || n || '@example.test'
  from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'b1']) n;
insert into public.profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28770000-0000-0000-0000-0000000000a1', '28770000-0000-0000-0000-00000000000a', 'Ada Admin', 'list-a1@example.test', 'Admin', 'active', null),
  ('28770000-0000-0000-0000-0000000000a2', '28770000-0000-0000-0000-00000000000a', 'Eve Exec', 'list-a2@example.test', 'Executive', 'active', null),
  ('28770000-0000-0000-0000-0000000000a3', '28770000-0000-0000-0000-00000000000a', 'Fin Finance', 'list-a3@example.test', 'Finance', 'active', null),
  ('28770000-0000-0000-0000-0000000000a4', '28770000-0000-0000-0000-00000000000a', 'Pat PM', 'list-a4@example.test', 'Project Manager', 'active', null),
  ('28770000-0000-0000-0000-0000000000a5', '28770000-0000-0000-0000-00000000000a', 'Pro Manager', 'list-a5@example.test', 'Project Manager', 'active', 'procurement_manager'),
  ('28770000-0000-0000-0000-0000000000a6', '28770000-0000-0000-0000-00000000000a', 'Eng One', 'list-a6@example.test', 'Engineer', 'active', null),
  ('28770000-0000-0000-0000-0000000000a7', '28770000-0000-0000-0000-00000000000a', 'Pa Admin', 'list-a7@example.test', 'Engineer', 'active', 'project_administrator'),
  ('28770000-0000-0000-0000-0000000000a8', '28770000-0000-0000-0000-00000000000a', 'Req Two', 'list-a8@example.test', 'Engineer', 'active', null),
  ('28770000-0000-0000-0000-0000000000b1', '28770000-0000-0000-0000-00000000000b', 'B Finance', 'list-b1@example.test', 'Finance', 'active', null);
insert into public.projects (id, org_id, name, status, project_manager_id, currency) values
  ('28770000-0000-0000-0000-0000000000d1', '28770000-0000-0000-0000-00000000000a', 'Plant One', 'Ongoing Project', '28770000-0000-0000-0000-0000000000a4', 'IDR'),
  ('28770000-0000-0000-0000-0000000000d2', '28770000-0000-0000-0000-00000000000a', 'Plant Two', 'Ongoing Project', null, 'IDR');
insert into public.companies (id, org_id, name, type) values
  ('28770000-0000-0000-0000-0000000000c1', '28770000-0000-0000-0000-00000000000a', 'Steel Co', 'Vendor');

-- The state under test, whatever the triggers would derive on the way.
set local session_replication_role = replica;
insert into public.procurements (id, org_id, title, requested_by_id, project_id, vendor_id, currency, total_value, status, budget_category, created_at) values
  -- X1 waiting for approval, raised by the Engineer on the PM's project: request 100.
  ('28770000-0000-0000-0000-0000000000e1', '28770000-0000-0000-0000-00000000000a', 'X1 cement', '28770000-0000-0000-0000-0000000000a6', '28770000-0000-0000-0000-0000000000d1', null, 'IDR', 100, 'Requested', null, '2026-11-20 08:00+00'),
  -- X2 waiting for payment: bill 1000 less 300 paid = 700 unpaid; the voided 999 bill neither counts nor dates it.
  ('28770000-0000-0000-0000-0000000000e2', '28770000-0000-0000-0000-00000000000a', 'X2 steel', '28770000-0000-0000-0000-0000000000a8', '28770000-0000-0000-0000-0000000000d2', '28770000-0000-0000-0000-0000000000c1', 'IDR', 1000, 'Vendor Invoiced', null, '2026-11-19 08:00+00'),
  -- X3 ordered by the Engineer on the PM's project: order 500, request amount 450.
  ('28770000-0000-0000-0000-0000000000e3', '28770000-0000-0000-0000-00000000000a', 'X3 rebar', '28770000-0000-0000-0000-0000000000a6', '28770000-0000-0000-0000-0000000000d1', '28770000-0000-0000-0000-0000000000c1', 'IDR', 450, 'Ordered', null, '2026-11-18 08:00+00'),
  -- X4 waiting for payment with only an accounting bill: 800 billed, 250 outstanding.
  ('28770000-0000-0000-0000-0000000000e4', '28770000-0000-0000-0000-00000000000a', 'X4 pumps', '28770000-0000-0000-0000-0000000000a8', '28770000-0000-0000-0000-0000000000d2', null, 'USD', 800, 'Vendor Invoiced', null, '2026-11-17 08:00+00'),
  -- X5 a draft with no amount, categorised.
  ('28770000-0000-0000-0000-0000000000e5', '28770000-0000-0000-0000-00000000000a', 'X5 bolts', '28770000-0000-0000-0000-0000000000a8', null, null, 'IDR', null, 'Draft', 'materials', '2026-11-16 08:00+00'),
  -- X6 received: order 200.
  ('28770000-0000-0000-0000-0000000000e6', '28770000-0000-0000-0000-00000000000a', 'X6 paint', '28770000-0000-0000-0000-0000000000a8', '28770000-0000-0000-0000-0000000000d1', null, 'IDR', 200, 'Received', null, '2026-11-15 08:00+00'),
  -- Another organisation's purchase.
  ('28770000-0000-0000-0000-0000000000f1', '28770000-0000-0000-0000-00000000000b', 'B1 other', '28770000-0000-0000-0000-0000000000b1', null, null, 'IDR', 9999, 'Vendor Invoiced', null, '2026-11-14 08:00+00');
insert into public.purchase_requests (id, org_id, procurement_id, status, date, amount, currency) values
  ('28770000-0000-0000-0000-000000000101', '28770000-0000-0000-0000-00000000000a', '28770000-0000-0000-0000-0000000000e1', 'Submitted', '2026-11-01', 100, 'IDR');
insert into public.purchase_orders (id, org_id, procurement_id, status, date, amount, currency) values
  ('28770000-0000-0000-0000-000000000201', '28770000-0000-0000-0000-00000000000a', '28770000-0000-0000-0000-0000000000e3', 'Issued', '2026-10-15', 500, 'IDR'),
  ('28770000-0000-0000-0000-000000000202', '28770000-0000-0000-0000-00000000000a', '28770000-0000-0000-0000-0000000000e6', 'Issued', '2026-10-10', 200, 'IDR');
insert into public.procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount, invoice_date, external_ref, voided_at) values
  ('28770000-0000-0000-0000-000000000301', '28770000-0000-0000-0000-00000000000a', '28770000-0000-0000-0000-0000000000e2', 'Received', 1000, 'IDR', 'inclusive', 0, '2026-10-01', 'INV-REF-77', null),
  ('28770000-0000-0000-0000-000000000302', '28770000-0000-0000-0000-00000000000a', '28770000-0000-0000-0000-0000000000e2', 'Received', 999, 'IDR', 'inclusive', 0, '2026-01-01', null, '2026-11-01 00:00+00');
insert into public.payments (id, org_id, procurement_id, invoice_id, status, date, amount, currency) values
  ('28770000-0000-0000-0000-000000000401', '28770000-0000-0000-0000-00000000000a', '28770000-0000-0000-0000-0000000000e2', '28770000-0000-0000-0000-000000000301', 'Paid', '2026-10-20', 300, 'IDR');
insert into public.erp_purchase_documents (id, org_id, erp_doctype, erp_name, currency, grand_total, outstanding_amount, erp_docstatus, erp_modified) values
  ('28770000-0000-0000-0000-000000000901', '28770000-0000-0000-0000-00000000000a', 'Purchase Invoice', 'PINV-X4', 'USD', 800, 250, 1, '2026-11-01');
insert into public.procurement_erp_links (org_id, procurement_id, erp_purchase_document_id) values
  ('28770000-0000-0000-0000-00000000000a', '28770000-0000-0000-0000-0000000000e4', '28770000-0000-0000-0000-000000000901');
set local session_replication_role = origin;

create temp table seen (who text, key text, value jsonb);
grant all on seen to authenticated;

create function pg_temp.as_user(p_uid text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
end $$;

-- Admin ------------------------------------------------------------------------------------------------------------
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a1');
insert into seen select 'admin', 'f', public.procurement_list_figures('{}'::jsonb);
select is((select (value->>'allCount')::int from seen where who = 'admin'), 6, '2877 Admin: every purchase of the organisation, none of another');
select is((select (value->>'needsYouCount')::int from seen where who = 'admin'), 3, '2877 Admin: approve X1, pay X2, receive X3 (X4 has no PMO bill with a balance)');
select is((select value->'needsYouMoney' from seen where who = 'admin'),
  '[{"currency":"IDR","amount":1300,"unknown":false,"knownAmount":1300,"unknownCount":0}]'::jsonb,
  '2877 Admin: Needs-you money is the request (100), the unpaid balance (700) and the order (500)');
select is((select value->'unpaid' from seen where who = 'admin'),
  '{"count":2,"oldestInvoiceDate":"2026-10-01","totals":[{"currency":"IDR","amount":700,"unknown":false,"knownAmount":700,"unknownCount":0},{"currency":"USD","amount":250,"unknown":false,"knownAmount":250,"unknownCount":0}]}'::jsonb,
  '2877 Admin: unpaid tile is 700 IDR (voided bill left out) and the accounting bill''s 250 USD outstanding');
select is((select value->'ordered' from seen where who = 'admin'),
  '{"count":2,"totals":[{"currency":"IDR","amount":700,"unknown":false,"knownAmount":700,"unknownCount":0}]}'::jsonb,
  '2877 Admin: ordered tile is X3 500 + X6 200');
select is((select jsonb_array_length(value->'options'->'projects') from seen where who = 'admin'), 2, '2877 Admin: two project options');
select is((select value->'options'->'suppliers' from seen where who = 'admin'), '[{"value":"28770000-0000-0000-0000-0000000000c1","label":"Steel Co"}]'::jsonb, '2877 Admin: one supplier option');
select is((select value->'options'->'categories' from seen where who = 'admin'), '["materials"]'::jsonb, '2877 Admin: category options');
select is((select (value->'options'->>'hasUncategorized')::boolean from seen where who = 'admin'), true, '2877 Admin: some purchase has no category');
select is((select jsonb_agg(jsonb_build_object('stage', s->>'stage', 'count', s->'count', 'totals', s->'totals')) from seen, jsonb_array_elements(value->'table'->'stages') s where who = 'admin'),
  '[{"stage":"Request","count":2,"totals":[{"currency":"IDR","value":100}]},{"stage":"Order","count":1,"totals":[{"currency":"IDR","value":500}]},{"stage":"Receive","count":1,"totals":[{"currency":"IDR","value":200}]},{"stage":"Pay","count":2,"totals":[{"currency":"IDR","value":300},{"currency":"USD","value":800}]}]'::jsonb,
  '2877 Admin: stage band counts and most-real totals (X2 reads its paid 300, X4 its billed 800)');
-- The browser's "for you" rule over the route reader's own answer.
select is((select (value->'table'->'stages'->0->>'forYou')::int from seen where who = 'admin'),
  (select count(*)::int from (select 1) one left join public.get_procurement_approval_routes(array['28770000-0000-0000-0000-0000000000e1'::uuid]) r on true
    where r.route is null or r.route in ('flat', 'admin') or r.approvers @> '[{"id":"28770000-0000-0000-0000-0000000000a1"}]'::jsonb),
  '2877 Admin: requests for you follow the approval route');
select is((select (public.procurement_list_figures('{"tab":"needs-you"}'::jsonb)->>'shown')::int), 3, '2877 filter: the Needs-you tab');
select is((select (public.procurement_list_figures('{"status":"Ordered"}'::jsonb)->>'shown')::int), 4, '2877 filter: the Ordered group is Ordered, Received and supplier invoiced');
select is((select (public.procurement_list_figures('{"q":"inv-ref"}'::jsonb)->>'shown')::int), 1, '2877 filter: search reads the bills'' external references, any case');
select is((select (public.procurement_list_figures('{"category":"none"}'::jsonb)->>'shown')::int), 5, '2877 filter: Uncategorized');
select is((select (public.procurement_list_figures('{"stage":"pay"}'::jsonb)->>'shown')::int), 2, '2877 filter: the Pay stage');
select is((select (public.procurement_list_figures('{"project":"28770000-0000-0000-0000-0000000000d1"}'::jsonb)->>'shown')::int), 3, '2877 filter: one project');
select is((select jsonb_agg(r->>'title') from jsonb_array_elements(public.procurement_list_page('{}'::jsonb, 'value', 'desc', 0, null)->'rows') r),
  '["X4 pumps","X3 rebar","X2 steel","X6 paint","X1 cement","X5 bolts"]'::jsonb, '2877 value sort, high to low (no amount sorts as 0)');
select is((select jsonb_build_object('total', p->'total', 'titles', (select jsonb_agg(r->>'title') from jsonb_array_elements(p->'rows') r))
             from (select public.procurement_list_page('{}'::jsonb, null, 'asc', 2, 2) p) x),
  '{"total":6,"titles":["X3 rebar","X4 pumps"]}'::jsonb, '2877 page window: newest first, rows 3-4 of 6');
select is((select jsonb_build_object('bills', jsonb_array_length(r->'procurement_invoices'), 'payments', jsonb_array_length(r->'payments'), 'vendor', r->'vendor'->>'name')
             from jsonb_array_elements(public.procurement_list_page('{"q":"x2"}'::jsonb)->'rows') r),
  '{"bills":2,"payments":1,"vendor":"Steel Co"}'::jsonb, '2877 a drawn row carries the records its cells derive from');
select is((select jsonb_array_length(r->'erp_documents') from jsonb_array_elements(public.procurement_list_page('{"q":"x4"}'::jsonb)->'rows') r), 1, '2877 a drawn row carries its linked accounting documents');
reset role;

-- Executive, Finance: approval and payment rules -------------------------------------------------------------------
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a2');
select is((select (public.procurement_list_figures('{}'::jsonb)->>'needsYouCount')::int), 1, '2877 Executive: approve X1 only');
reset role;
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a3');
select is((select public.procurement_list_figures('{}'::jsonb)->'needsYouMoney'),
  '[{"currency":"IDR","amount":800,"unknown":false,"knownAmount":800,"unknownCount":0}]'::jsonb, '2877 Finance: approve and pay only (100 + 700), no receipt');
reset role;

-- Project Manager: own requests plus managed projects ---------------------------------------------------------------
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a4');
select is((select (public.procurement_list_figures('{}'::jsonb)->>'allCount')::int), 3, '2877 PM: own plus managed (X1, X3, X6 on Plant One)');
select is((select (public.procurement_list_figures('{}'::jsonb)->>'needsYouCount')::int), 2, '2877 PM: approve X1 and receive X3 on the managed project');
select is((select jsonb_array_length(public.procurement_list_figures('{}'::jsonb)->'options'->'projects')), 1, '2877 PM: only the managed project is offered');
reset role;

-- Procurement manager (Project Manager access level, reads every case): sees all, manages none.
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a5');
select is((select jsonb_build_object('all', f->'allCount', 'needs', f->'needsYouCount') from (select public.procurement_list_figures('{}'::jsonb) f) x),
  '{"all":6,"needs":0}'::jsonb, '2877 procurement manager: every case, nothing to approve or receive on projects they do not manage');
reset role;

-- Engineer: own requests, request amounts only ----------------------------------------------------------------------
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a6');
select is((select jsonb_build_object('all', f->'allCount', 'needs', f->'needsYouCount', 'money', f->'needsYouMoney'->0->'amount', 'ordered', f->'ordered')
             from (select public.procurement_list_figures('{}'::jsonb) f) x),
  '{"all":2,"needs":1,"money":450,"ordered":{"count":1,"totals":[{"currency":"IDR","amount":450,"unknown":false,"knownAmount":450,"unknownCount":0}]}}'::jsonb,
  '2877 Engineer: own two, receive X3; request amounts only (450, not the 500 order)');
reset role;

-- Project administrator (Engineer access level): raised nothing, so nothing.
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a7');
select is((select (public.procurement_list_figures('{}'::jsonb)->>'allCount')::int), 0, '2877 project administrator: only their own requests');
reset role;

-- Another organisation ---------------------------------------------------------------------------------------------
select pg_temp.as_user('28770000-0000-0000-0000-0000000000b1');
select is((select jsonb_build_object('all', f->'allCount', 'unpaid', f->'unpaid'->'count') from (select public.procurement_list_figures('{}'::jsonb) f) x),
  '{"all":1,"unpaid":1}'::jsonb, '2877 other organisation: only its own purchase');
reset role;

-- Hidden prices ----------------------------------------------------------------------------------------------------
update public.organizations set hide_prices_from_requesters = true where id = '28770000-0000-0000-0000-00000000000a';
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a6');
select is((select jsonb_build_object('money', f->'needsYouMoney', 'unpaid', f->'unpaid'->'totals', 'ordered', f->'ordered'->'totals', 'band', f->'table'->'stages'->1->'totals')
             from (select public.procurement_list_figures('{}'::jsonb) f) x),
  '{"money":null,"unpaid":null,"ordered":null,"band":[]}'::jsonb, '2877 hidden prices: an Engineer gets no money in the figures');
select is((select jsonb_agg(r->'total_value') from jsonb_array_elements(public.procurement_list_page('{}'::jsonb)->'rows') r),
  '[null,null]'::jsonb, '2877 hidden prices: an Engineer''s drawn rows carry no amount');
reset role;
select pg_temp.as_user('28770000-0000-0000-0000-0000000000a1');
select is(public.procurement_list_figures('{}'::jsonb), (select value from seen where who = 'admin'),
  '2877 hidden prices: Admin figures unchanged (the masked path passes amounts to a caller who may see them)');
reset role;

select is((select bool_or(prosecdef) from pg_proc where proname in ('procurement_list_rows', 'procurement_list_page', 'procurement_list_figures') and pronamespace = 'public'::regnamespace),
  false, '2877 security invoker: RLS and the masked views decide every row and amount');
select ok(not has_function_privilege('anon', 'public.procurement_list_figures(jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.procurement_list_page(jsonb, text, text, integer, integer)', 'execute')
          and not has_function_privilege('anon', 'public.procurement_list_rows(jsonb)', 'execute'), '2877 anon cannot call them');
select ok(has_function_privilege('authenticated', 'public.procurement_list_figures(jsonb)', 'execute'), '2877 signed-in members can call them');

select * from finish();
rollback;
