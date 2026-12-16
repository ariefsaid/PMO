-- 2993_estimate_precision.test.sql — migration 2993: an inspection estimate is refused, not rounded, when it has more than 2 decimals,
-- is negative or NaN, or carries a code that is not a current ISO currency (#3562 under #3551). Blank, zero and a fractional estimate stay
-- distinct, and a currency different from the work order's stays allowed (no equality rule exists). Ids 29931000-… (synthetic).
-- MUTATION (2993): remove the round(p_estimate, 2) test in tpi_create -> 'an estimate with a third decimal is refused' goes red.
begin;
create extension if not exists pgtap;
select plan(11);

insert into organizations (id, name, default_currency) values ('29931000-0000-0000-0000-00000000000a', 'Est Org', 'IDR');
insert into auth.users (id, email) values ('29931000-0000-0000-0000-0000000000a1', 'est-admin@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29931000-0000-0000-0000-0000000000a1', '29931000-0000-0000-0000-00000000000a', 'Est Admin', 'est-admin@example.invalid', 'Admin', 'active');
insert into projects (id, org_id, name, status, project_manager_id) values
  ('29931000-0000-0000-0000-0000000000d1', '29931000-0000-0000-0000-00000000000a', 'Est Site', 'Ongoing Project', null);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29931000-0000-0000-0000-000000000401', '29931000-0000-0000-0000-00000000000a', '29931000-0000-0000-0000-0000000000d1', 'Est WO', 'Issued', 10000, 'exclusive', 0);

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select pg_temp.as_user('29931000-0000-0000-0000-0000000000a1');

select lives_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'blank', null, '2026-12-01', null, null, null, null, '{}') $$, 'a blank estimate is saved as no estimate');
select lives_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'zero', null, '2026-12-01', null, 0, 'IDR', null, '{}') $$, 'a zero estimate is saved');
select lives_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'fraction', null, '2026-12-01', null, 10.50, 'usd', null, '{}') $$, 'a two-decimal estimate is saved, the code upper-cased');
select lives_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'euro', null, '2026-12-01', null, 20, 'EUR', null, '{}') $$,
  'an estimate in a currency other than the work order''s is still allowed: no equality rule');
reset role;
select results_eq($$ select title, estimate, estimate_currency from third_party_inspections order by title $$,
  $$ values ('blank'::text, null::numeric, null::text), ('euro', 20.00, 'EUR'), ('fraction', 10.50, 'USD'), ('zero', 0.00, 'IDR') $$,
  'blank stays null, zero stays zero, the fraction and the foreign estimate are stored exactly');
select pg_temp.as_user('29931000-0000-0000-0000-0000000000a1');

select throws_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'rounds', null, '2026-12-01', null, 12.345, 'IDR', null, '{}') $$,
  '23514', 'TPI_ESTIMATE: an estimate is zero or more with at most 2 decimals', 'an estimate with a third decimal is refused, not rounded');
select throws_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'negative', null, '2026-12-01', null, -1, 'IDR', null, '{}') $$,
  '23514', 'TPI_ESTIMATE: an estimate is zero or more with at most 2 decimals', 'a negative estimate is refused with the stated reason');
select throws_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'nan', null, '2026-12-01', null, 'NaN'::numeric, 'IDR', null, '{}') $$,
  '23514', 'TPI_ESTIMATE: an estimate is zero or more with at most 2 decimals', 'NaN is refused');
select throws_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'unlisted', null, '2026-12-01', null, 5, 'XXZ', null, '{}') $$,
  '23514', 'TPI_ESTIMATE: the estimate currency is not a current ISO 4217 code', 'an unlisted currency is refused');
select throws_ok($$ select tpi_create('29931000-0000-0000-0000-000000000401', 'half', null, '2026-12-01', null, 5, null, null, '{}') $$,
  '23514', 'TPI_ESTIMATE: an estimate needs its currency', 'the amount-without-currency pair rule is unchanged');
reset role;
select is((select count(*)::int from third_party_inspections), 4, 'no refused call wrote a row');
select * from finish();
rollback;
