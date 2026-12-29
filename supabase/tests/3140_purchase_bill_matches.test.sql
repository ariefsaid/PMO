-- 3140_purchase_bill_matches.test.sql — #3065: the three-way matches of a whole purchase in one read.
-- Migration under test: 3140_purchase_bill_matches.sql. The match rule itself is proven by three_way_match*.test.sql.
-- AC-PBM-001 each bill's answer is the answer of get_bill_match, for each role that may read. AC-PBM-002 only this purchase's bills.
-- AC-PBM-003 the same people are refused with the same code. AC-PBM-004 a purchase without a bill tells a refused person nothing.
-- Mutation check: take the two purchase checks out of the function and AC-PBM-004 goes red; read bills of every purchase and
-- AC-PBM-002 goes red.
begin;
create extension if not exists pgtap;
select plan(33);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('31400000-0000-0000-0000-00000000000a', 'PBM Org',       'IDR', true),
  ('31400000-0000-0000-0000-00000000000b', 'PBM Other Org', 'IDR', true);
insert into auth.users (id, email)
select ('31400000-0000-0000-0000-0000000000' || k)::uuid, 'pbm-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31400000-0000-0000-0000-0000000000a1', '31400000-0000-0000-0000-00000000000a', 'Admin',        'pbm-a1@example.com', 'Admin', 'active', null),
  ('31400000-0000-0000-0000-0000000000a2', '31400000-0000-0000-0000-00000000000a', 'Finance',      'pbm-a2@example.com', 'Finance', 'active', null),
  ('31400000-0000-0000-0000-0000000000a3', '31400000-0000-0000-0000-00000000000a', 'Executive',    'pbm-a3@example.com', 'Executive', 'active', null),
  ('31400000-0000-0000-0000-0000000000a4', '31400000-0000-0000-0000-00000000000a', 'Own PM',       'pbm-a4@example.com', 'Project Manager', 'active', null),
  ('31400000-0000-0000-0000-0000000000a5', '31400000-0000-0000-0000-00000000000a', 'Other PM',     'pbm-a5@example.com', 'Project Manager', 'active', null),
  ('31400000-0000-0000-0000-0000000000a6', '31400000-0000-0000-0000-00000000000a', 'Engineer',     'pbm-a6@example.com', 'Engineer', 'active', null),
  ('31400000-0000-0000-0000-0000000000a7', '31400000-0000-0000-0000-00000000000a', 'Buyer',        'pbm-a7@example.com', 'Engineer', 'active', 'buyer'),
  ('31400000-0000-0000-0000-0000000000a8', '31400000-0000-0000-0000-00000000000a', 'Foreman',      'pbm-a8@example.com', 'Engineer', 'active', 'foreman'),
  ('31400000-0000-0000-0000-0000000000a9', '31400000-0000-0000-0000-00000000000a', 'Left Finance', 'pbm-a9@example.com', 'Finance', 'active', null),
  ('31400000-0000-0000-0000-0000000000b1', '31400000-0000-0000-0000-00000000000b', 'Other Admin',  'pbm-b1@example.com', 'Admin', 'active', null);
-- The organisation names the buyer as an ordering role, so the buyer reads purchases and their bills.
insert into purchase_order_settings (org_id, order_job_roles) values ('31400000-0000-0000-0000-00000000000a', '{buyer}')
  on conflict (org_id) do update set order_job_roles = excluded.order_job_roles;
insert into projects (id, org_id, name, status, project_manager_id) values
  ('31400000-0000-0000-0000-0000000000d1', '31400000-0000-0000-0000-00000000000a', 'PBM Site', 'Ongoing Project', '31400000-0000-0000-0000-0000000000a4');
-- f1: the purchase under test, with several bills. f2: another purchase of the same project, with one bill. f3: a purchase without a bill.
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, approved_total_value, approved_by_id, budget_category, currency)
select ('31400000-0000-0000-0000-0000000000' || k)::uuid, '31400000-0000-0000-0000-00000000000a', 'PBM buy ' || k, '31400000-0000-0000-0000-0000000000d1',
       '31400000-0000-0000-0000-0000000000a4', 'Vendor Invoiced', 600000, 600000, '31400000-0000-0000-0000-0000000000a3', 'Materials', 'IDR'
  from unnest(array['f1','f2','f3']) k;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values
  ('31400000-0000-0000-0000-000000000011', '31400000-0000-0000-0000-00000000000a', '31400000-0000-0000-0000-0000000000f1', 'Cement', 100, 1000),
  ('31400000-0000-0000-0000-000000000012', '31400000-0000-0000-0000-00000000000a', '31400000-0000-0000-0000-0000000000f1', 'Steel',   10, 50000);
insert into procurement_receipts (id, org_id, procurement_id, gr_number, status) values
  ('31400000-0000-0000-0000-000000000021', '31400000-0000-0000-0000-00000000000a', '31400000-0000-0000-0000-0000000000f1', 'GR-PBM-1', 'Partial');

create function pg_temp.act_as(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '31400000-0000-0000-0000-0000000000' || k, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.id(k text) returns uuid language sql as $$ select current_setting('pbm.' || k)::uuid $$;
-- Records a bill on a purchase as the person acting, and keeps its id under a short name.
create function pg_temp.bill(k text, p_purchase text, p_amount numeric) returns text language sql as $$
  select set_config('pbm.' || k, (create_procurement_invoice(
    p_procurement_id => ('31400000-0000-0000-0000-0000000000' || p_purchase)::uuid, p_status => 'Received', p_invoice_date => current_date,
    p_amount => p_amount, p_tax_treatment => 'exclusive', p_tax_amount => 0)).id::text, true)
$$;
create function pg_temp.lines(p_item text, p_qty numeric, p_rate numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('item_id', '31400000-0000-0000-0000-0000000000' || p_item, 'quantity', p_qty, 'rate', p_rate))
$$;
-- The answers of the one-bill read, one bill at a time, put together by bill id.
create function pg_temp.one_by_one() returns jsonb language sql as $$
  select jsonb_object_agg(pg_temp.id(k)::text, get_bill_match(pg_temp.id(k))) from unnest(array['matched','over','approved','no_lines','voided']) k
$$;
create function pg_temp.whole(p_purchase text) returns jsonb language sql as $$
  select get_purchase_bill_matches(('31400000-0000-0000-0000-0000000000' || p_purchase)::uuid)
$$;
-- The code a call is refused with, or 'answered'.
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'answered';
exception when others then
  return sqlstate;
end $$;
create function pg_temp.one_refusal() returns text language sql as $$ select pg_temp.refusal('select get_bill_match(pg_temp.id(''over''))') $$;
create function pg_temp.whole_refusal(p_purchase text) returns text language sql as $$
  select pg_temp.refusal(format('select pg_temp.whole(%L)', p_purchase))
$$;

set local role authenticated;
select pg_temp.act_as('a1');
select set_three_way_match_settings(true, 5, 2);
select record_receipt_match_lines('31400000-0000-0000-0000-000000000021',
  '[{"item_id":"31400000-0000-0000-0000-000000000011","quantity":60},{"item_id":"31400000-0000-0000-0000-000000000012","quantity":10}]'::jsonb);
select pg_temp.act_as('a2');
select pg_temp.bill('matched', 'f1', 50000);
select record_bill_match_lines(pg_temp.id('matched'), pg_temp.lines('11', 50, 1000));
select pg_temp.bill('over', 'f1', 30000);
select record_bill_match_lines(pg_temp.id('over'), pg_temp.lines('11', 30, 1000));       -- 80 billed, 60 received
select pg_temp.bill('approved', 'f1', 60000);
select record_bill_match_lines(pg_temp.id('approved'), pg_temp.lines('12', 1, 60000));   -- 20 percent over the order rate
select pg_temp.bill('no_lines', 'f1', 1000);
select pg_temp.bill('voided', 'f1', 1000);
select pg_temp.bill('elsewhere', 'f2', 1000);
select pg_temp.act_as('a1');
select approve_bill_match_exception(pg_temp.id('approved'), 'price agreed with the vendor');
reset role;
-- Seeded as stored rows: a bill that was voided, and a person who left the organisation.
set local session_replication_role = replica;
update procurement_invoices set voided_at = now(), voided_by = '31400000-0000-0000-0000-0000000000a1', void_reason = 'entered twice', erp_cancelled_at = now()
 where id = pg_temp.id('voided');
update profiles set status = 'disabled' where id = '31400000-0000-0000-0000-0000000000a9';
set local session_replication_role = origin;
set local role authenticated;

-- ── AC-PBM-001 / 002: the same answer for each bill of this purchase ──────────────────────────────────────
select pg_temp.act_as('a2');
select is((select jsonb_object_agg(k, pg_temp.whole('f1')->pg_temp.id(k)::text->>'status') from unnest(array['matched','over','approved','no_lines','voided']) k),
  '{"matched":"matched","over":"held","approved":"exception_approved","no_lines":"held","voided":"not_applicable"}'::jsonb,
  'AC-PBM-001 the purchase has a bill in each state');
select is(pg_temp.whole('f1')->pg_temp.id('over')::text->'lines'->0->'reasons', '["over_received"]'::jsonb, 'AC-PBM-001 the lines and their reasons are in the answer');
select is(pg_temp.whole('f1'), pg_temp.one_by_one(), 'AC-PBM-001 Finance: the whole read is the one-bill answers put together');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.whole('f2')) k), array[pg_temp.id('elsewhere')::text],
  'AC-PBM-002 another purchase answers its own bill only');
select is(pg_temp.whole('f3'), '{}'::jsonb, 'AC-PBM-002 a purchase without a bill answers an empty object');
select pg_temp.act_as('a1');
select is(pg_temp.whole('f1'), pg_temp.one_by_one(), 'AC-PBM-001 Admin: the same answers');
select pg_temp.act_as('a3');
select is(pg_temp.whole('f1'), pg_temp.one_by_one(), 'AC-PBM-001 Executive: the same answers');
select pg_temp.act_as('a4');
select is(pg_temp.whole('f1'), pg_temp.one_by_one(), 'AC-PBM-001 the project''s own Project Manager: the same answers');
select pg_temp.act_as('a7');
select is(pg_temp.whole('f1'), pg_temp.one_by_one(), 'AC-PBM-001 a buyer in the ordering audience: the same answers');

-- ── AC-PBM-003 / 004: the same refusals, with and without a bill on the purchase ──────────────────────────
select pg_temp.act_as('b1');
select is(pg_temp.one_refusal(), 'P0002', 'AC-PBM-003 another organisation: the one-bill read is refused');
select is(pg_temp.whole_refusal('f1'), 'P0002', 'AC-PBM-003 another organisation: the whole read is refused with the same code');
select is(pg_temp.whole_refusal('f3'), 'P0002', 'AC-PBM-004 another organisation: a purchase without a bill is refused too');
select is(pg_temp.whole_refusal('99'), 'P0002', 'AC-PBM-004 a purchase that does not exist is refused in the same way');
select pg_temp.act_as('a5');
select is(pg_temp.one_refusal(), 'P0002', 'AC-PBM-003 a Project Manager of another project: the one-bill read is refused');
select is(pg_temp.whole_refusal('f1'), 'P0002', 'AC-PBM-003 a Project Manager of another project: the whole read is refused with the same code');
select is(pg_temp.whole_refusal('f3'), 'P0002', 'AC-PBM-004 a Project Manager of another project: a purchase without a bill is refused too');
select pg_temp.act_as('a6');
select is(pg_temp.one_refusal(), '42501', 'AC-PBM-003 an Engineer: the one-bill read is refused');
select is(pg_temp.whole_refusal('f1'), '42501', 'AC-PBM-003 an Engineer: the whole read is refused with the same code');
select is(pg_temp.whole_refusal('f3'), '42501', 'AC-PBM-004 an Engineer: a purchase without a bill is refused too');
select pg_temp.act_as('a8');
select throws_ilike($$ select get_bill_match(pg_temp.id('over')) $$, 'LIGHT_ACCOUNT%', 'AC-PBM-003 a light account: the one-bill read is refused');
select throws_ilike($$ select pg_temp.whole('f1') $$, 'LIGHT_ACCOUNT%', 'AC-PBM-003 a light account: the whole read is refused with the same words');
select throws_ilike($$ select pg_temp.whole('f3') $$, 'LIGHT_ACCOUNT%', 'AC-PBM-004 a light account: a purchase without a bill is refused too');
select pg_temp.act_as('a9');
select is(pg_temp.one_refusal(), '42501', 'AC-PBM-003 a person who left: the one-bill read is refused');
select is(pg_temp.whole_refusal('f1'), '42501', 'AC-PBM-003 a person who left: the whole read is refused with the same code');
select is(pg_temp.whole_refusal('f3'), '42501', 'AC-PBM-004 a person who left: a purchase without a bill is refused too');

-- A buyer outside the ordering audience is refused, as in the one-bill read (2823).
reset role;
update purchase_order_settings set order_job_roles = '{storekeeper}' where org_id = '31400000-0000-0000-0000-00000000000a';
set local role authenticated;
select pg_temp.act_as('a7');
select is(pg_temp.one_refusal(), '42501', 'AC-PBM-003 a buyer outside the ordering audience: the one-bill read is refused');
select is(pg_temp.whole_refusal('f1'), '42501', 'AC-PBM-003 a buyer outside the ordering audience: the whole read is refused with the same code');

-- With the match off, both reads report every bill as outside the match.
select pg_temp.act_as('a1');
select set_three_way_match_settings(false, 5, 2);
select is(pg_temp.whole('f1'), pg_temp.one_by_one(), 'AC-PBM-001 with the match off: the same answers');
select is((select count(*) from jsonb_each(pg_temp.whole('f1')) e where e.value->>'status' = 'not_applicable'), 5::bigint,
  'AC-PBM-001 with the match off: no bill is held');
reset role;

-- ── The function's own grants ─────────────────────────────────────────────────────────────────────────────
select is(has_function_privilege('anon', 'public.get_purchase_bill_matches(uuid)', 'EXECUTE'), false, 'AC-PBM-003 a visitor who is not signed in cannot call it');
select is(has_function_privilege('authenticated', 'public.get_purchase_bill_matches(uuid)', 'EXECUTE'), true, 'AC-PBM-003 a signed-in person may call it');
select is((select prosecdef and provolatile = 's' from pg_proc where oid = 'public.get_purchase_bill_matches(uuid)'::regprocedure), true, 'the read is stable and runs its own checks');
select is(has_function_privilege('authenticated', 'public.bill_match_evaluate(uuid)', 'EXECUTE'), false, 'the internal rule is still not callable');

select * from finish();
rollback;
