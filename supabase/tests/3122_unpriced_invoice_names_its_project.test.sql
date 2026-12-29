-- 3122_unpriced_invoice_names_its_project.test.sql (#3876)
-- An invoice with no amount yet tells the management pack its project, so the project row can say that its figure is unknown.
-- Every other fact stays the same, and a person who may not see prices learns nothing from it.
-- Mutation notes (break, see the named assertion go red, restore):
--   drop project_id from the unpriced_by_project grouping      -> 'each project carries its own'
--   drop the listed-project filter                             -> 'each project carries its own' (the archived project appears)
--   drop "not w.is_down_payment"                               -> 'each project carries its own' (the billed project appears)
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled, hide_prices_from_requesters) values
  ('31220000-0000-0000-0000-0000000000a1', '3122 org', 'USD', 'UTC', true, true),
  ('31220000-0000-0000-0000-0000000000a2', '3122 other org', 'USD', 'UTC', true, true);
insert into auth.users (id, email) values
  ('31220000-0000-0000-0000-0000000000b1', 'unpriced-exec@example.test'),
  ('31220000-0000-0000-0000-0000000000b2', 'unpriced-store@example.test'),
  ('31220000-0000-0000-0000-0000000000b3', 'unpriced-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31220000-0000-0000-0000-0000000000b1', '31220000-0000-0000-0000-0000000000a1', 'Unpriced Exec', 'unpriced-exec@example.test', 'Executive', 'active'),
  ('31220000-0000-0000-0000-0000000000b2', '31220000-0000-0000-0000-0000000000a1', 'Unpriced Store', 'unpriced-store@example.test', 'Engineer', 'active'),
  ('31220000-0000-0000-0000-0000000000b3', '31220000-0000-0000-0000-0000000000a2', 'Unpriced Other', 'unpriced-other@example.test', 'Executive', 'active');
update profiles set built_in_role = 'storekeeper' where id = '31220000-0000-0000-0000-0000000000b2';
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('31220000-0000-0000-0000-0000000000c1', '31220000-0000-0000-0000-0000000000a1', 'A mixed', 'Ongoing Project', 'USD', 1000, 'exclusive', 0),
  ('31220000-0000-0000-0000-0000000000c2', '31220000-0000-0000-0000-0000000000a1', 'B billed, with a credit note', 'Ongoing Project', 'USD', 1000, 'exclusive', 0),
  ('31220000-0000-0000-0000-0000000000c3', '31220000-0000-0000-0000-0000000000a1', 'C no invoice', 'Ongoing Project', 'USD', 1000, 'exclusive', 0),
  ('31220000-0000-0000-0000-0000000000c4', '31220000-0000-0000-0000-0000000000a1', 'D unknown only', 'Ongoing Project', 'USD', 1000, 'exclusive', 0),
  ('31220000-0000-0000-0000-0000000000c5', '31220000-0000-0000-0000-0000000000a1', 'E archived', 'Ongoing Project', 'USD', 1000, 'exclusive', 0);
insert into sales_invoices (id, org_id, project_id, status, tax_treatment, tax_amount, amount, currency, invoice_date) values
  -- A: a known invoice, one without an amount in the window and one without an amount before it
  ('31220000-0000-0000-0000-0000000000d1', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c1', 'Unpaid', 'exclusive', 0, 100, 'USD', '2026-04-10'),
  ('31220000-0000-0000-0000-0000000000d2', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c1', 'Unpaid', 'exclusive', 0, null, 'USD', '2026-04-11'),
  ('31220000-0000-0000-0000-0000000000d3', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c1', 'Paid', 'exclusive', 0, null, 'USD', '2026-01-05'),
  -- B: every invoice has an amount, and a credit note lowers the figure
  ('31220000-0000-0000-0000-0000000000d4', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c2', 'Unpaid', 'exclusive', 0, 300, 'USD', '2026-04-10'),
  ('31220000-0000-0000-0000-0000000000d5', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c2', 'Unpaid', 'exclusive', 0, -50, 'USD', '2026-04-12'),
  -- B: not billed work of the window: a draft, a cancelled one, one after the as-at month, one without a date
  ('31220000-0000-0000-0000-0000000000d6', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c2', 'Draft', 'exclusive', 0, null, 'USD', '2026-04-12'),
  ('31220000-0000-0000-0000-0000000000d7', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c2', 'Cancelled', 'exclusive', 0, null, 'USD', '2026-04-12'),
  ('31220000-0000-0000-0000-0000000000d8', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c2', 'Unpaid', 'exclusive', 0, null, 'USD', '2026-05-01'),
  ('31220000-0000-0000-0000-0000000000d9', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c2', 'Unpaid', 'exclusive', 0, null, 'USD', null),
  ('31220000-0000-0000-0000-0000000000da', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c2', 'Unpaid', 'exclusive', 0, null, 'USD', '2026-04-13'),
  -- D: one invoice without an amount in each of two currencies
  ('31220000-0000-0000-0000-0000000000db', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c4', 'Unpaid', 'exclusive', 0, null, 'USD', '2026-03-10'),
  ('31220000-0000-0000-0000-0000000000dc', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c4', 'Unpaid', 'exclusive', 0, null, 'EUR', '2026-03-10'),
  -- a project that the pack does not list, and no project at all
  ('31220000-0000-0000-0000-0000000000dd', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c5', 'Unpaid', 'exclusive', 0, null, 'USD', '2026-04-10'),
  ('31220000-0000-0000-0000-0000000000de', '31220000-0000-0000-0000-0000000000a1', null, 'Unpaid', 'exclusive', 0, null, 'USD', '2026-04-10');
update projects set archived_at = now() where id = '31220000-0000-0000-0000-0000000000c5';
-- Invoice da is a down payment, which is not billed work. Triggers are off because this file proves the read, not the claim.
set local session_replication_role = replica;
insert into progress_claims (id, org_id, project_id, kind, currency, gross_amount, down_payment_amount, recovery_pct, dp_item_code, created_by) values
  ('31220000-0000-0000-0000-0000000000da', '31220000-0000-0000-0000-0000000000a1', '31220000-0000-0000-0000-0000000000c2', 'down_payment', 'USD', 80, 80, 10, 'DP', '31220000-0000-0000-0000-0000000000b1');
set local session_replication_role = origin;

create temp table answer (who text primary key, pack jsonb) on commit drop;
grant all on answer to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"31220000-0000-0000-0000-0000000000b1","role":"authenticated"}';
insert into answer select 'exec', public.get_management_pack('2026-03-01', '2026-04-01');
set local request.jwt.claims = '{"sub":"31220000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is(public.actor_may_see_prices_now(), false, 'the storekeeper may not see prices');
insert into answer select 'store', public.get_management_pack('2026-03-01', '2026-04-01');
set local request.jwt.claims = '{"sub":"31220000-0000-0000-0000-0000000000b3","role":"authenticated"}';
insert into answer select 'other org', public.get_management_pack('2026-03-01', '2026-04-01');

select is((select pack -> 'unpriced_by_project' from answer where who = 'exec'), '[
  {"project_id":"31220000-0000-0000-0000-0000000000c1","currency":"USD","month":"2026-01-01","invoice_count":1},
  {"project_id":"31220000-0000-0000-0000-0000000000c4","currency":"EUR","month":"2026-03-01","invoice_count":1},
  {"project_id":"31220000-0000-0000-0000-0000000000c4","currency":"USD","month":"2026-03-01","invoice_count":1},
  {"project_id":"31220000-0000-0000-0000-0000000000c1","currency":"USD","month":"2026-04-01","invoice_count":1},
  {"project_id":null,"currency":"USD","month":"2026-04-01","invoice_count":1}]'::jsonb,
  'each project carries its own invoices without an amount, per currency and month; an unlisted project is left out');
select is((select pack -> 'unpriced' from answer where who = 'exec'), '[
  {"currency":"EUR","month":"2026-03-01","invoice_count":1},
  {"currency":"USD","month":"2026-01-01","invoice_count":1},
  {"currency":"USD","month":"2026-03-01","invoice_count":1},
  {"currency":"USD","month":"2026-04-01","invoice_count":3}]'::jsonb,
  'the total still counts every invoice without an amount, the unlisted project included');

create temp view billed as
  select x ->> 'project_id' as project, sum((x ->> 'net')::numeric) as net
    from answer, jsonb_array_elements(pack -> 'invoiced') x where who = 'exec' group by 1;
grant select on billed to authenticated;
select is((select net from billed where project = '31220000-0000-0000-0000-0000000000c1'), 100::numeric, 'the known part of a mixed project is unchanged');
select is((select net from billed where project = '31220000-0000-0000-0000-0000000000c2'), 250::numeric, 'a credit note lowers the figure of a project whose invoices all have an amount');
select is((select count(*)::int from answer, jsonb_array_elements(pack -> 'unpriced_by_project') x
            where who = 'exec' and x ->> 'project_id' = '31220000-0000-0000-0000-0000000000c2'), 0, 'that project is not unknown');
select is((select count(*)::int from answer, jsonb_array_elements((pack -> 'unpriced_by_project') || (pack -> 'invoiced') || (pack -> 'invoiced_before')) x
            where who = 'exec' and x ->> 'project_id' = '31220000-0000-0000-0000-0000000000c3'), 0, 'a project with no invoice carries no invoice fact, so it stays at zero');

select is((select pack -> 'unpriced_by_project' from answer where who = 'store'), '[]'::jsonb, 'a person who may not see prices is not told which project has an invoice without an amount');
select is((select pack -> 'unpriced_by_project' from answer where who = 'other org'), '[]'::jsonb, 'another organisation reads none of it');

-- The same person reads the same answer once every invoice has an amount: the missing amount leaves no trace.
reset role;
update sales_invoices set amount = 10 where org_id = '31220000-0000-0000-0000-0000000000a1' and amount is null;
set local role authenticated;
set local request.jwt.claims = '{"sub":"31220000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is(public.get_management_pack('2026-03-01', '2026-04-01'), (select pack from answer where who = 'store'), 'for that person the whole answer is the same with and without the missing amounts');
set local request.jwt.claims = '{"sub":"31220000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.get_management_pack('2026-03-01', '2026-04-01') -> 'unpriced_by_project', '[]'::jsonb, 'once every invoice has an amount no project is unknown');

reset role;
select is((select array[prosecdef::text, provolatile::text, proacl::text] from pg_proc where oid = 'public.get_management_pack(date,date)'::regprocedure),
  array['false', 's', '{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}'], 'the read still runs with the caller''s rights, and its grants are unchanged');

select * from finish();
rollback;
