-- 3115_credit_notes_are_not_open_invoices.test.sql
-- A credit note lowers the money owed. Home and the executive dashboard never count it as an open or overdue invoice.
-- An invoice with an unknown balance still counts, because nobody knows that it is settled.
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31150000-0000-0000-0000-0000000000a1', '3115 org', 'USD', 'UTC');
insert into auth.users (id, email) values ('31150000-0000-0000-0000-0000000000b1', 'credit-exec@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31150000-0000-0000-0000-0000000000b1', '31150000-0000-0000-0000-0000000000a1', 'Credit Exec', 'credit-exec@example.test', 'Executive', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('31150000-0000-0000-0000-0000000000c1', '31150000-0000-0000-0000-0000000000a1', 'Only a credit note', 'Ongoing Project', 'USD'),
  ('31150000-0000-0000-0000-0000000000c2', '31150000-0000-0000-0000-0000000000a1', 'Open invoice', 'Ongoing Project', 'USD'),
  ('31150000-0000-0000-0000-0000000000c3', '31150000-0000-0000-0000-0000000000a1', 'Unknown balance', 'Ongoing Project', 'USD'),
  ('31150000-0000-0000-0000-0000000000c4', '31150000-0000-0000-0000-0000000000a1', 'Settled to zero', 'Ongoing Project', 'USD'),
  ('31150000-0000-0000-0000-0000000000c5', '31150000-0000-0000-0000-0000000000a1', 'Only held retention', 'Ongoing Project', 'USD');
insert into sales_invoices (id, org_id, project_id, status, tax_treatment, tax_amount, amount, currency, invoice_date, erp_due_date, erp_outstanding_amount) values
  ('31150000-0000-0000-0000-0000000000d1', '31150000-0000-0000-0000-0000000000a1', '31150000-0000-0000-0000-0000000000c1', 'Unpaid', 'exclusive', 0, 100, 'USD', '2020-01-01', '2020-01-31', -100),
  ('31150000-0000-0000-0000-0000000000d2', '31150000-0000-0000-0000-0000000000a1', '31150000-0000-0000-0000-0000000000c2', 'Unpaid', 'exclusive', 0, 300, 'USD', '2020-01-01', '2020-01-31', 300),
  ('31150000-0000-0000-0000-0000000000d3', '31150000-0000-0000-0000-0000000000a1', '31150000-0000-0000-0000-0000000000c3', 'Unpaid', 'exclusive', 0, 50, 'USD', '2020-01-01', '2020-01-31', null),
  ('31150000-0000-0000-0000-0000000000d4', '31150000-0000-0000-0000-0000000000a1', '31150000-0000-0000-0000-0000000000c4', 'Submitted', 'exclusive', 0, 70, 'USD', '2020-01-01', '2020-01-31', 0),
  ('31150000-0000-0000-0000-0000000000d5', '31150000-0000-0000-0000-0000000000a1', '31150000-0000-0000-0000-0000000000c5', 'Unpaid', 'exclusive', 0, 400, 'USD', '2020-01-01', '2020-01-31', 40);
-- Written with triggers off, as in test 1116: this file proves the read, not the way a claim gets its retention.
set local session_replication_role = replica;
insert into progress_claims (id, org_id, project_id, kind, currency, gross_amount, retention_pct, retention_amount, created_by) values
  ('31150000-0000-0000-0000-0000000000d5', '31150000-0000-0000-0000-0000000000a1', '31150000-0000-0000-0000-0000000000c5', 'progress', 'USD', 400, 10, 40, '31150000-0000-0000-0000-0000000000b1');
set local session_replication_role = origin;

create temp table answer (home jsonb, board jsonb) on commit drop;
grant all on answer to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"31150000-0000-0000-0000-0000000000b1","role":"authenticated"}';
insert into answer select public.my_home_needs() -> 'sources' -> 'salesInvoices', to_jsonb(public.get_executive_dashboard());

select is(home #>> '{receivables,count}', '3', 'the credit note and the settled invoice are not open; the unknown balance and the held retention are') from answer;
select is(home #>> '{receivables,overdueCount}', '2', 'the credit note, the settled invoice and the held retention are not overdue') from answer;
select is(home #>> '{overdue,count}', '2', 'the overdue list leaves the credit note out') from answer;
select is((home #>> '{overdue,knownTotals,0,amount}')::numeric, 300::numeric, 'overdue money is the open invoice only') from answer;
select is((home #>> '{owed,totals,0,amount}')::numeric, 240::numeric, 'the credit note still lowers the money owed') from answer;
select is((home #>> '{receivables,notDue,0,amount}')::numeric, -60::numeric, 'the credit and the held retention sit in the not-yet-due amount') from answer;

create temp view signals as
  select p ->> 'id' as id, p from answer, jsonb_path_query(board, '$.**[*] ? (@.id != null && @.overdue_invoices != null)') p;
select is((select (p ->> 'overdue_invoices')::int from signals where id = '31150000-0000-0000-0000-0000000000c1' limit 1), 0, 'a project with only a credit note has no overdue invoice');
select is((select (p ->> 'overdue_invoices')::int from signals where id = '31150000-0000-0000-0000-0000000000c2' limit 1), 1, 'a project with an open invoice has one');
select is((select (p ->> 'overdue_invoices')::int from signals where id = '31150000-0000-0000-0000-0000000000c3' limit 1), 1, 'a project with an unknown balance has one');

select is((select (p ->> 'overdue_invoices')::int from signals where id = '31150000-0000-0000-0000-0000000000c4' limit 1), 0, 'a project with an invoice settled to zero has no overdue invoice');
select is((select (p ->> 'overdue_invoices')::int from signals where id = '31150000-0000-0000-0000-0000000000c5' limit 1), 0, 'a project that only waits for held retention has no overdue invoice');
select is(home #>> '{receivables,unknownBalances}', '1', 'only the unknown balance is unknown') from answer;

select * from finish();
rollback;
