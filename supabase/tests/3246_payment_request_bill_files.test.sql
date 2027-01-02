-- 3246_payment_request_bill_files.test.sql. Migration under test: 3246.
-- The files of a request are read beside the bill it became, by a person who reads both the purchase and the request.
-- MUTATION NOTES (break the line tagged in 3246; an assertion must go red; restore):
--   mut:pr_files_org, pr_files_purchase .. 'a person who does not read the purchase is refused'
--   mut:pr_files_reader .................. 'a person who reads the purchase but not the request sees no file'
--   mut:pr_files_prices .................. 'a reader who may not see prices gets no file'
--   mut:pr_files_replaced ................ 'a replaced file is left out'
--   mut:pr_files_in_use .................. 'a file that serves two documents stays while one of them uses it'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
create function pg_temp.files(u text, p text) returns text language sql as $$
  select pg_temp.try(u, format('select string_agg(x ->> ''path'', '' '' order by x ->> ''path'') from jsonb_array_elements(payment_request_bill_files(%L)) x', pg_temp.i(p))) $$;
do $$ begin perform pg_temp.purchase('p1'), pg_temp.request('r1', 'p1'), pg_temp.file('r1', 'd1', 'f3'), pg_temp.to_finance('r1'), pg_temp.ask('f3', pg_temp.decide('r1', 'finance')), pg_temp.request('r2', 'p1'), pg_temp.bill('d1', 'p1', 5); end $$;
select is((select string_agg(k || ' ' || pg_temp.files(k, 'p1'), ', ' order by k) from unnest(array['ad', 'en', 'ex', 'f1', 'pm']) k), 'ad r1/f2 r1/f3, en r1/f2 r1/f3, ex r1/f2 r1/f3, f1 r1/f2 r1/f3, pm r1/f2 r1/f3', 'a replaced file is left out, and so are the files of a request without a bill');
select is(pg_temp.files('pa', 'p1') || ' ' || pg_temp.files('pm2', 'p1'), 'ok ok', 'a person who reads the purchase but not the request sees no file');
select is((select string_agg(k || ' ' || pg_temp.files(k, 'p1'), ', ' order by k) from unnest(array['e2', 'fu', 'fx', 'oa', 'of']) k), 'e2 P0002 purchase not found, fu 42501 LIGHT_ACCOUNT, fx 42501 INACTIVE, oa P0002 purchase not found, of P0002 purchase not found', 'a person who does not read the purchase is refused');
select is(pg_temp.try('f1', format('select (select string_agg(k, '' '' order by k) from jsonb_object_keys(payment_request_bill_files(%L) -> 0) k)', pg_temp.i('p1'))), 'file_id invoice_id mime name number path request_id size uploaded_at', 'a file has the keys of the contract');
select is(pg_temp.try('f1', format('select payment_request_bill_files(%L)', pg_temp.purchase('p2'))), '[]', 'a purchase without a request answers an empty list');
-- The files show the amounts. The counting storekeeper asked for the purchase and manages the project, so they read both but may not see prices.
set local session_replication_role = replica;
update procurements set requested_by_id = pg_temp.i('pm') where id = pg_temp.i('p1');
set local session_replication_role = origin;
update profiles set built_in_role = 'storekeeper' where id = pg_temp.i('pm');
delete from payment_request_readers where user_id = pg_temp.i('pm') and reason in ('holder', 'decider');
select is(pg_temp.files('pm', 'p1'), 'r1/f2 r1/f3', 'the manager of the project reads the files');
insert into order_receiving_settings (org_id, enabled) values (pg_temp.i('org'), true);
select is(pg_temp.files('pm', 'p1'), 'ok', 'a reader who may not see prices gets no file');
-- f2 serves both documents. f4 takes its place in one of them.
insert into payment_request_document_files (org_id, document_id, file_id) values (pg_temp.i('org'), pg_temp.i('r1-d1'), pg_temp.i('r1-f2'));
select pg_temp.file('r1', 'd2', 'f4');
select is(pg_temp.files('f1', 'p1'), 'r1/f2 r1/f3 r1/f4', 'a file that serves two documents stays while one of them uses it');
update payment_request_document_files set unlinked_at = clock_timestamp() where file_id = pg_temp.i('r1-f2') and unlinked_at is null;
select is(pg_temp.files('f1', 'p1'), 'r1/f3 r1/f4', 'and is left out when none does');
select * from finish();
rollback;
