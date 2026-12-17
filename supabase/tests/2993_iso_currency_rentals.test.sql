-- 2993_iso_currency_rentals.test.sql — migration 2993: a NEW rental currency must be a current ISO 4217 code (#3561 under #3551).
-- Foreign rentals stay legal, a retired code already stored stays readable and a rate change keeps it. Ids 29930000-… (synthetic).
-- MUTATION (2993): drop the is_iso_currency line from create_rented_equipment_asset or save_equipment_rental_term -> 'an unlisted code is refused' goes red.
begin;
create extension if not exists pgtap;
select plan(18);

insert into organizations (id, name, default_currency, default_timezone) values ('29930000-0000-0000-0000-00000000000a', 'ISO Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('29930000-0000-0000-0000-0000000000a1', 'iso-admin@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29930000-0000-0000-0000-0000000000a1', '29930000-0000-0000-0000-00000000000a', 'ISO Admin', 'iso-admin@example.invalid', 'Admin', 'active');
insert into companies (id, org_id, name, type) values ('29930000-0000-0000-0000-0000000000d1', '29930000-0000-0000-0000-00000000000a', 'ISO Hire', 'Vendor');
-- A machine rented in a code that has since been retired: history that must survive.
insert into equipment_assets (id, org_id, code, name, ownership) values ('29930000-0000-0000-0000-0000000000e1', '29930000-0000-0000-0000-00000000000a', 'ISO-OLD', 'Old rental', 'rented');
insert into equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from) values
  ('29930000-0000-0000-0000-00000000000a', '29930000-0000-0000-0000-0000000000e1', '29930000-0000-0000-0000-0000000000d1', 100, 'day', 'HRK', '2026-09-01');

select is(public.is_iso_currency('IDR'), true, 'IDR is a current ISO code');
select is(public.is_iso_currency('KWD'), true, 'KWD (three decimals) is a current ISO code');
select is(public.is_iso_currency('usd'), false, 'the list is upper case: callers upper-case first');
select is(public.is_iso_currency('HRK'), false, 'a retired code is not accepted for new writes');
select is(public.is_iso_currency('XXX'), false, 'XXX (no currency) is not accepted');
select is(public.is_iso_currency('XTS'), false, 'XTS (testing) is not accepted');
select is(public.is_iso_currency(null), false, 'null is not accepted');

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select pg_temp.as_user('29930000-0000-0000-0000-0000000000a1');

select lives_ok($$ select create_rented_equipment_asset('ISO-1', 'Foreign rental', 'hours', '29930000-0000-0000-0000-0000000000d1', 250.5, 'day', 'USD', '2026-09-01', '2026-09-30') $$,
  'a foreign rental is still registered');
select results_eq($$ select t.currency from equipment_rental_terms t join equipment_assets a on a.id = t.asset_id where a.code = 'ISO-1' $$, $$ values ('USD'::text) $$,
  'the foreign currency is stored as chosen, not replaced by the organisation currency');
select throws_ok($$ select create_rented_equipment_asset('ISO-2', 'Bad code', 'hours', '29930000-0000-0000-0000-0000000000d1', 100, 'day', 'XXZ', '2026-09-01') $$,
  '22023', 'currency must be a current ISO 4217 code', 'an unlisted code is refused on a new rented asset');
select throws_ok($$ select create_rented_equipment_asset('ISO-3', 'Retired', 'hours', '29930000-0000-0000-0000-0000000000d1', 100, 'day', 'HRK', '2026-09-01') $$,
  '22023', 'currency must be a current ISO 4217 code', 'a retired code is refused on a new rented asset');
select lives_ok($$ select create_rented_equipment_asset('ISO-4', 'Lower case', 'hours', '29930000-0000-0000-0000-0000000000d1', 100, 'day', 'idr', '2026-09-01') $$,
  'a lower-case listed code is still accepted and upper-cased, as before');
select results_eq($$ select t.currency from equipment_rental_terms t join equipment_assets a on a.id = t.asset_id where a.code = 'ISO-4' $$, $$ values ('IDR'::text) $$, 'stored upper case');
select lives_ok($$ select save_equipment_rental_term(jsonb_build_object('asset_id', (select id from equipment_assets where code = 'ISO-1'), 'vendor_id', '29930000-0000-0000-0000-0000000000d1',
  'rate', 300, 'basis', 'month', 'currency', 'EUR', 'rented_from', '2026-10-01')) $$, 'a new foreign term on a rented asset is accepted');
select throws_ok($$ select save_equipment_rental_term(jsonb_build_object('asset_id', (select id from equipment_assets where code = 'ISO-1'), 'vendor_id', '29930000-0000-0000-0000-0000000000d1',
  'rate', 300, 'basis', 'month', 'currency', 'XTS', 'rented_from', '2026-11-01')) $$, '22023', 'currency must be a current ISO 4217 code', 'an unlisted code is refused on a new term');
select throws_ok($$ select save_equipment_rental_term(jsonb_build_object('asset_id', (select id from equipment_assets where code = 'ISO-1'), 'vendor_id', '29930000-0000-0000-0000-0000000000d1',
  'rate', 300, 'basis', 'month', 'currency', 'AB', 'rented_from', '2026-11-01')) $$, '22023', 'currency must be a 3-letter code', 'a malformed code is still refused by the shape check first');
select lives_ok($$ select change_equipment_rental_rate('29930000-0000-0000-0000-0000000000e1', '2026-10-01', 130) $$, 'a rate change on a term in a retired code still works');
select results_eq($$ select currency from equipment_rental_terms where asset_id = '29930000-0000-0000-0000-0000000000e1' order by rented_from $$, $$ values ('HRK'::text), ('HRK'::text) $$,
  'the retired code is kept exactly on both the old and the new period');
select * from finish();
rollback;
