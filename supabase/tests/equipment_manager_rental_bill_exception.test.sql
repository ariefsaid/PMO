-- 2908: the equipment manager approves the three-way match exception on a held rental bill (AC-EMX-001..008).
-- Held-only: a Project Manager with no job role is refused; a non-rental purchase stays Admin/Finance; never the bill's
-- author; another organisation's bill is not found; an inactive holder is refused. The mutation section rewrites the
-- SHIPPED body (pg_get_functiondef + replace) at each mut: site and shows the refused action then goes through.
begin;
create extension if not exists pgtap;
select plan(20);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('28750000-0000-0000-0000-00000000000a', 'EMX Org',   'IDR', true),
  ('28750000-0000-0000-0000-00000000000b', 'EMX Other', 'IDR', true);
insert into auth.users (id, email) values
  ('28750000-0000-0000-0000-0000000000a1', 'emx-admin@example.com'),
  ('28750000-0000-0000-0000-0000000000a2', 'emx-fin@example.com'),
  ('28750000-0000-0000-0000-0000000000a3', 'emx-eqm@example.com'),
  ('28750000-0000-0000-0000-0000000000a4', 'emx-pm@example.com'),
  ('28750000-0000-0000-0000-0000000000a5', 'emx-eqo@example.com'),
  ('28750000-0000-0000-0000-0000000000a6', 'emx-eqm-gone@example.com'),
  ('28750000-0000-0000-0000-0000000000b1', 'emx-other-eqm@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28750000-0000-0000-0000-0000000000a1', '28750000-0000-0000-0000-00000000000a', 'EMX Admin', 'emx-admin@example.com', 'Admin', 'active', null),
  ('28750000-0000-0000-0000-0000000000a2', '28750000-0000-0000-0000-00000000000a', 'EMX Fin', 'emx-fin@example.com', 'Finance', 'active', null),
  ('28750000-0000-0000-0000-0000000000a3', '28750000-0000-0000-0000-00000000000a', 'EMX EqM', 'emx-eqm@example.com', 'Project Manager', 'active', 'equipment_manager'),
  ('28750000-0000-0000-0000-0000000000a4', '28750000-0000-0000-0000-00000000000a', 'EMX PM', 'emx-pm@example.com', 'Project Manager', 'active', null),
  ('28750000-0000-0000-0000-0000000000a5', '28750000-0000-0000-0000-00000000000a', 'EMX EqO', 'emx-eqo@example.com', 'Engineer', 'active', 'equipment_officer'),
  ('28750000-0000-0000-0000-0000000000a6', '28750000-0000-0000-0000-00000000000a', 'EMX EqM gone', 'emx-eqm-gone@example.com', 'Project Manager', 'disabled', 'equipment_manager'),
  ('28750000-0000-0000-0000-0000000000b1', '28750000-0000-0000-0000-00000000000b', 'EMX Other EqM', 'emx-other-eqm@example.com', 'Project Manager', 'active', 'equipment_manager');
insert into projects (id, org_id, name, status) values
  ('28750000-0000-0000-0000-0000000000d1', '28750000-0000-0000-0000-00000000000a', 'EMX Site', 'Ongoing Project');
insert into org_purchase_type_settings (org_id, enabled) values ('28750000-0000-0000-0000-00000000000a', true)
  on conflict (org_id) do update set enabled = true;
insert into purchase_types (id, org_id, name, is_rental) values
  ('28750000-0000-0000-0000-0000000000e1', '28750000-0000-0000-0000-00000000000a', 'EMX Rental', true),
  ('28750000-0000-0000-0000-0000000000e2', '28750000-0000-0000-0000-00000000000a', 'EMX Goods', false);
-- f1: a crane rental. f2: a typed goods purchase. f3: a rental the equipment manager raised. f4: an untyped purchase.
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, approved_total_value,
                          approved_by_id, budget_category, currency, is_subcontract, purchase_type_id, rental_from, rental_to) values
  ('28750000-0000-0000-0000-0000000000f1', '28750000-0000-0000-0000-00000000000a', 'EMX crane hire', '28750000-0000-0000-0000-0000000000d1',
   '28750000-0000-0000-0000-0000000000a4', 'Vendor Invoiced', 600000, 600000, '28750000-0000-0000-0000-0000000000a1', 'Equipment', 'IDR', false,
   '28750000-0000-0000-0000-0000000000e1', current_date, current_date + 30),
  ('28750000-0000-0000-0000-0000000000f2', '28750000-0000-0000-0000-00000000000a', 'EMX cement', '28750000-0000-0000-0000-0000000000d1',
   '28750000-0000-0000-0000-0000000000a4', 'Vendor Invoiced', 600000, 600000, '28750000-0000-0000-0000-0000000000a1', 'Materials', 'IDR', false,
   '28750000-0000-0000-0000-0000000000e2', null, null),
  ('28750000-0000-0000-0000-0000000000f3', '28750000-0000-0000-0000-00000000000a', 'EMX own hire', '28750000-0000-0000-0000-0000000000d1',
   '28750000-0000-0000-0000-0000000000a3', 'Vendor Invoiced', 600000, 600000, '28750000-0000-0000-0000-0000000000a1', 'Equipment', 'IDR', false,
   '28750000-0000-0000-0000-0000000000e1', current_date, current_date + 30),
  ('28750000-0000-0000-0000-0000000000f4', '28750000-0000-0000-0000-00000000000a', 'EMX untyped', '28750000-0000-0000-0000-0000000000d1',
   '28750000-0000-0000-0000-0000000000a4', 'Vendor Invoiced', 600000, 600000, '28750000-0000-0000-0000-0000000000a1', 'Equipment', 'IDR', false,
   null, null, null);
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values
  ('28750000-0000-0000-0000-000000000011', '28750000-0000-0000-0000-00000000000a', '28750000-0000-0000-0000-0000000000f1', 'Crane hours', 10, 1000);

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
-- A bill on a purchase, recorded by whoever is acting; with no match lines it is held.
create or replace function pg_temp.bill(p_proc uuid) returns text language sql as $$
  select (create_procurement_invoice(p_procurement_id => p_proc, p_status => 'Received', p_invoice_date => current_date,
    p_amount => 1000, p_tax_treatment => 'exclusive', p_tax_amount => 0)).id::text
$$;
create or replace function pg_temp.id(k text) returns uuid language sql as $$ select current_setting('emx.' || k)::uuid $$;
create or replace function pg_temp.mutate(p_fn regprocedure, p_site text, p_mutant text) returns boolean
  language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_site in d) = 0 then return false; end if;
  execute replace(d, p_site, p_mutant);
  return true;
end $$;

set local role authenticated;
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a1');
select set_three_way_match_settings(true, 0, 0);
select set_config('emx.r_pm',   pg_temp.bill('28750000-0000-0000-0000-0000000000f1'), true);
select set_config('emx.r_gone', pg_temp.bill('28750000-0000-0000-0000-0000000000f1'), true);
select set_config('emx.r_mut',  pg_temp.bill('28750000-0000-0000-0000-0000000000f3'), true);
select set_config('emx.n1',     pg_temp.bill('28750000-0000-0000-0000-0000000000f2'), true);
select set_config('emx.n2',     pg_temp.bill('28750000-0000-0000-0000-0000000000f2'), true);
select set_config('emx.r_req',  pg_temp.bill('28750000-0000-0000-0000-0000000000f3'), true);
select set_config('emx.r_req2', pg_temp.bill('28750000-0000-0000-0000-0000000000f3'), true);
select set_config('emx.u1',     pg_temp.bill('28750000-0000-0000-0000-0000000000f4'), true);
select set_config('emx.r_lines', pg_temp.bill('28750000-0000-0000-0000-0000000000f1'), true);
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a5');
select set_config('emx.r_eqo', pg_temp.bill('28750000-0000-0000-0000-0000000000f1'), true);
select set_config('emx.r_adm', pg_temp.bill('28750000-0000-0000-0000-0000000000f3'), true);
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a3');
select set_config('emx.r_own', pg_temp.bill('28750000-0000-0000-0000-0000000000f1'), true);

select is(get_bill_match(pg_temp.id('r_eqo'))->>'status', 'held', 'AC-EMX-001 baseline: the rental bill the equipment officer recorded is held');
select is(approve_bill_match_exception(pg_temp.id('r_eqo'), 'hours confirmed against the site log')->>'status', 'exception_approved',
  'AC-EMX-001 the equipment manager approves the exception on a held rental bill an equipment officer recorded');
select throws_ok($$select approve_bill_match_exception(pg_temp.id('n1'), 'reason')$$, '42501',
  'an equipment manager approves exceptions on rental purchases only', 'AC-EMX-002 the equipment manager cannot approve a non-rental bill');
select throws_ok($$select approve_bill_match_exception(pg_temp.id('r_own'), 'reason')$$, '42501',
  'separation of duties: the person who recorded this bill or its lines cannot approve its exception', 'AC-EMX-003 never the bill''s own author');

select throws_ok($$select approve_bill_match_exception(pg_temp.id('r_req'), 'reason')$$, '42501',
  'separation of duties: the person who raised this purchase cannot approve its bill exception', 'AC-EMX-008 never on a purchase they raised');
select throws_ok($$select approve_bill_match_exception(pg_temp.id('u1'), 'reason')$$, '42501',
  'an equipment manager approves exceptions on rental purchases only', 'AC-EMX-002 an untyped purchase is not a rental');
select record_bill_match_lines(pg_temp.id('r_lines'), '[{"item_id":"28750000-0000-0000-0000-000000000011","quantity":1,"rate":1000}]'::jsonb);
select throws_ok($$select approve_bill_match_exception(pg_temp.id('r_lines'), 'reason')$$, '42501',
  'separation of duties: the person who recorded this bill or its lines cannot approve its exception', 'AC-EMX-003 never a bill whose lines they recorded');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a1');
select is(approve_bill_match_exception(pg_temp.id('r_adm'), 'reason')->>'status', 'exception_approved',
  'AC-EMX-006 Admin is unchanged: approves on a rental the equipment manager raised');

select pg_temp.act_as('28750000-0000-0000-0000-0000000000a4');
select throws_ok($$select approve_bill_match_exception(pg_temp.id('r_pm'), 'reason')$$, '42501', 'not authorized',
  'AC-EMX-004 a Project Manager with no job role gains nothing');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a5');
select throws_ok($$select approve_bill_match_exception(pg_temp.id('r_pm'), 'reason')$$, '42501', 'not authorized',
  'AC-EMX-004 the equipment officer still cannot approve');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a6');
select throws_ok($$select approve_bill_match_exception(pg_temp.id('r_gone'), 'reason')$$, '42501', null,
  'AC-EMX-005 an inactive equipment manager is refused');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000b1');
select throws_ok($$select approve_bill_match_exception(pg_temp.id('r_pm'), 'reason')$$, 'P0002', null,
  'AC-EMX-005 an equipment manager of another organisation does not find the bill');
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a2');
select is(approve_bill_match_exception(pg_temp.id('n2'), 'reason')->>'status', 'exception_approved',
  'AC-EMX-006 Finance still approves a non-rental bill');
select is(get_bill_match(pg_temp.id('r_pm'))->>'status', 'held', 'AC-EMX-004 the refused bills stay held');

-- Mutations: each refusal above comes from one mut: line; broken, the refused action goes through.
reset role;
select ok(pg_temp.mutate('public.approve_bill_match_exception(uuid,text)'::regprocedure,
  'if not v_finance and not exists (select 1 from public.purchase_types t', 'if false and not exists (select 1 from public.purchase_types t'),
  'AC-EMX-007 mutation site present: the rental-only rule (mut:e1_rental_only)');
set local role authenticated;
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a3');
select lives_ok($$select approve_bill_match_exception(pg_temp.id('n1'), 'reason')$$,
  'AC-EMX-007 with the rental rule broken the equipment manager approves a non-rental bill (AC-EMX-002 goes red)');
reset role;
select ok(pg_temp.mutate('public.approve_bill_match_exception(uuid,text)'::regprocedure,
  'if not v_finance and not public.actor_holds_job_role(''equipment_manager'') then', 'if not v_finance and false then'),
  'AC-EMX-007 mutation site present: the held-only rule (mut:e1_held_only)');
set local role authenticated;
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a4');
select lives_ok($$select approve_bill_match_exception(pg_temp.id('r_mut'), 'reason')$$,
  'AC-EMX-007 with the held-only rule broken a no-key Project Manager approves (AC-EMX-004 goes red)');

reset role;
select ok(pg_temp.mutate('public.approve_bill_match_exception(uuid,text)'::regprocedure,
  'if not v_finance and v_uid = v_proc.requested_by_id then', 'if false then'),
  'AC-EMX-007 mutation site present: the requester rule (mut:e1_not_requester)');
set local role authenticated;
select pg_temp.act_as('28750000-0000-0000-0000-0000000000a3');
select lives_ok($$select approve_bill_match_exception(pg_temp.id('r_req2'), 'reason')$$,
  'AC-EMX-007 with the requester rule broken the equipment manager approves on their own purchase (AC-EMX-008 goes red)');

select * from finish();
rollback;
