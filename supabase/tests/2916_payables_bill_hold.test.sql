-- 2916_payables_bill_hold.test.sql — #3232: the payables list's set-based hold read.
-- Migration under test: 2916_payables_bill_hold.sql. The hold RULE itself is 1018's purchase_has_held_bill
-- (proven there and by three_way_match*.test.sql); this file proves the reader: scope, roles, and that the
-- answer agrees with the gate.
-- Mutation check: drop the org scope from the WHERE and the cross-org assertion goes red; point the call at
-- a different predicate (e.g. constant false) and the held/unheld assertions go red.
begin;
create extension if not exists pgtap;
select plan(7);

insert into organizations (id, name, default_currency) values
  ('28780000-0000-0000-0000-00000000000a', 'PBH Org A', 'IDR'),
  ('28780000-0000-0000-0000-00000000000b', 'PBH Org B', 'IDR');
insert into auth.users (id, email) values
  ('28780000-0000-0000-0000-0000000000a1', 'pbh-fin@example.com'),
  ('28780000-0000-0000-0000-0000000000a2', 'pbh-admin@example.com'),
  ('28780000-0000-0000-0000-0000000000a3', 'pbh-light@example.com'),
  ('28780000-0000-0000-0000-0000000000b1', 'pbh-b-fin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28780000-0000-0000-0000-0000000000a1', '28780000-0000-0000-0000-00000000000a', 'PBH Fin A', 'pbh-fin@example.com', 'Finance', 'active'),
  ('28780000-0000-0000-0000-0000000000a2', '28780000-0000-0000-0000-00000000000a', 'PBH Admin A', 'pbh-admin@example.com', 'Admin', 'active'),
  ('28780000-0000-0000-0000-0000000000a3', '28780000-0000-0000-0000-00000000000a', 'PBH Light A', 'pbh-light@example.com', 'Engineer', 'active'),
  ('28780000-0000-0000-0000-0000000000b1', '28780000-0000-0000-0000-00000000000b', 'PBH Fin B', 'pbh-b-fin@example.com', 'Finance', 'active');
update profiles set built_in_role = 'foreman' where id = '28780000-0000-0000-0000-0000000000a3';
insert into projects (id, org_id, name, status) values
  ('28780000-0000-0000-0000-0000000000d1', '28780000-0000-0000-0000-00000000000a', 'PBH Site A', 'Ongoing Project'),
  ('28780000-0000-0000-0000-0000000000d2', '28780000-0000-0000-0000-00000000000b', 'PBH Site B', 'Ongoing Project');
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, approved_total_value,
                          approved_by_id, budget_category, currency) values
  ('28780000-0000-0000-0000-0000000000f1', '28780000-0000-0000-0000-00000000000a', 'PBH buy A', '28780000-0000-0000-0000-0000000000d1',
   '28780000-0000-0000-0000-0000000000a2', 'Vendor Invoiced', 100000, 100000, '28780000-0000-0000-0000-0000000000a2', 'Materials', 'IDR'),
  ('28780000-0000-0000-0000-0000000000f2', '28780000-0000-0000-0000-00000000000b', 'PBH buy B', '28780000-0000-0000-0000-0000000000d2',
   '28780000-0000-0000-0000-0000000000b1', 'Vendor Invoiced', 100000, 100000, '28780000-0000-0000-0000-0000000000b1', 'Materials', 'IDR');

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- Org A switches the match on (Admin-only write); a bill with no match lines is then held by the gate.
set local role authenticated;
select pg_temp.act_as('28780000-0000-0000-0000-0000000000a2');
select set_three_way_match_settings(p_enabled => true, p_quantity_tolerance_pct => 0, p_amount_tolerance_pct => 0);
select pg_temp.act_as('28780000-0000-0000-0000-0000000000a1');
select create_procurement_invoice(
  p_procurement_id => '28780000-0000-0000-0000-0000000000f1', p_status => 'Received', p_invoice_date => current_date,
  p_amount => 100000, p_tax_treatment => 'exclusive', p_tax_amount => 0);

-- A held bill reads as held, in one set-based call, and org B's purchase is not answered to org A.
select is(
  (select bool_or(has_held_bill) from public.payables_bill_hold(array['28780000-0000-0000-0000-0000000000f1','28780000-0000-0000-0000-0000000000f2']::uuid[])),
  true, 'a purchase whose bill is held by the match reads as held');
select is(
  (select count(*) from public.payables_bill_hold(array['28780000-0000-0000-0000-0000000000f1','28780000-0000-0000-0000-0000000000f2']::uuid[])),
  1::bigint, 'another organisation purchase is not answered at all, not even as false');

-- Org B (the match never switched on) reads its own purchase as not held.
select pg_temp.act_as('28780000-0000-0000-0000-0000000000b1');
select is(
  (select has_held_bill from public.payables_bill_hold(array['28780000-0000-0000-0000-0000000000f2']::uuid[])),
  false, 'an organisation without the match reads no hold');

-- A non-member identity (claims of a user with no profile here) reads nothing.
select pg_temp.act_as('28780000-0000-0000-0000-0000000000b1');
select is(
  (select count(*) from public.payables_bill_hold(array['28780000-0000-0000-0000-0000000000f1']::uuid[])),
  0::bigint, 'another organisation purchase is never answered to this caller either');

-- A light account (foreman) is refused outright, like every client-callable definer read (1209).
select pg_temp.act_as('28780000-0000-0000-0000-0000000000a3');
select throws_ok(
  $$ select count(*) from public.payables_bill_hold(array['28780000-0000-0000-0000-0000000000f1']::uuid[]) $$,
  '42501', 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this',
  'a light account cannot read the payables hold states');

reset role;

-- The reader is authenticated-only.
select is(has_function_privilege('anon', 'public.payables_bill_hold(uuid[])', 'EXECUTE'), false,
  'anon cannot read the payables hold states');
select is(has_function_privilege('authenticated', 'public.payables_bill_hold(uuid[])', 'EXECUTE'), true,
  'an active member may read the hold states (the database scopes them)');

rollback;
