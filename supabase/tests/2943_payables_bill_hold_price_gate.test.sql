-- 2943_payables_bill_hold_price_gate.test.sql — payables_bill_hold follows the hide-prices rule.
-- Migration under test: 2943_payables_bill_hold_price_gate.sql.
-- Mutation check: remove the actor_shown_prices() condition from the WHERE and the "hidden person gets no row" assertion goes red.
begin;
create extension if not exists pgtap;
select plan(3);

insert into organizations (id, name, default_currency) values ('29430000-0000-0000-0000-00000000000a', 'PG Org', 'IDR');
insert into auth.users (id, email) values
  ('29430000-0000-0000-0000-0000000000a1', 'pg-fin@example.com'),
  ('29430000-0000-0000-0000-0000000000a2', 'pg-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29430000-0000-0000-0000-0000000000a1', '29430000-0000-0000-0000-00000000000a', 'PG Fin', 'pg-fin@example.com', 'Finance', 'active'),
  ('29430000-0000-0000-0000-0000000000a2', '29430000-0000-0000-0000-00000000000a', 'PG Eng', 'pg-eng@example.com', 'Engineer', 'active');
insert into projects (id, org_id, name, status) values
  ('29430000-0000-0000-0000-0000000000d1', '29430000-0000-0000-0000-00000000000a', 'PG Site', 'Ongoing Project');
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, budget_category, currency) values
  ('29430000-0000-0000-0000-0000000000f1', '29430000-0000-0000-0000-00000000000a', 'PG buy', '29430000-0000-0000-0000-0000000000d1',
   '29430000-0000-0000-0000-0000000000a2', 'Vendor Invoiced', 100000, 'Materials', 'IDR');

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- Setting off: the Engineer is answered (one row).
set local role authenticated;
select pg_temp.act_as('29430000-0000-0000-0000-0000000000a2');
select is((select count(*) from public.payables_bill_hold(array['29430000-0000-0000-0000-0000000000f1']::uuid[])), 1::bigint,
  'prices shown: the purchase is answered');
reset role;

update organizations set hide_prices_from_requesters = true where id = '29430000-0000-0000-0000-00000000000a';
set local role authenticated;
select pg_temp.act_as('29430000-0000-0000-0000-0000000000a2');
select is((select count(*) from public.payables_bill_hold(array['29430000-0000-0000-0000-0000000000f1']::uuid[])), 0::bigint,
  'prices hidden from this person: no row, as the purchase itself is refused them');
select pg_temp.act_as('29430000-0000-0000-0000-0000000000a1');
select is((select count(*) from public.payables_bill_hold(array['29430000-0000-0000-0000-0000000000f1']::uuid[])), 1::bigint,
  'prices hidden from requesters: Finance still answered');

select * from finish();
rollback;
