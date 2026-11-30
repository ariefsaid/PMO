-- 3153_billing_stage_org_day.test.sql — a claim's billing stage completes on the organisation's own day (#3153).
-- The screen defaults the completion date to the organisation's calendar day; the save must accept that same day even when
-- the server's UTC day is still the day before (work finished in the early hours of the organisation's day).
-- Deterministic at any UTC hour: the organisation's zone is chosen so its day always differs from the UTC day when the test runs
-- (UTC+14 from 10:00 UTC, its day is ahead; UTC-12 before 10:00 UTC, its day is behind). Ahead, a UTC check would refuse the
-- organisation's day; behind, a UTC check would accept the day after it. Both assertions below fail if the save compares with UTC.
-- Ids: 31530000-… (synthetic).
begin;
create extension if not exists pgtap;
select plan(6);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31530000-0000-0000-0000-0000000000a1', 'OrgDay Org', 'IDR',
   case when extract(hour from now() at time zone 'UTC') >= 10 then 'Etc/GMT-14' else 'Etc/GMT+12' end);
insert into auth.users (id, email) values ('31530000-0000-0000-0000-0000000000b1', 'orgday-fin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31530000-0000-0000-0000-0000000000b1', '31530000-0000-0000-0000-0000000000a1', 'OrgDay Finance', 'orgday-fin@example.com', 'Finance', 'active');
insert into companies (id, org_id, name, type) values
  ('31530000-0000-0000-0000-0000000000cc', '31530000-0000-0000-0000-0000000000a1', 'OrgDay Client', 'Client');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, tax_rate,
                      tax_base_numerator, tax_base_denominator, subject_to_vat, client_id) values
  ('31530000-0000-0000-0000-0000000000c1', '31530000-0000-0000-0000-0000000000a1', 'OrgDay project', 'Ongoing Project', 'IDR', 90000000,
   'exclusive', 0, null, 1, 1, false, '31530000-0000-0000-0000-0000000000cc');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31530000-0000-0000-0000-000000000e01', '31530000-0000-0000-0000-0000000000a1', '31530000-0000-0000-0000-0000000000c1', 'TRENCH', 'Trench', 'm', 1000, 10000);

create temp table _state (k text primary key, v text not null) on commit drop;
grant all on _state to authenticated;
create function pg_temp.detail(p_sql text) returns text language plpgsql as $$
declare d text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics d = pg_exception_detail; return sqlstate || ' ' || coalesce(d, ''); end $$;
create function pg_temp.st(p_k text) returns text language sql as $$ select v from _state where k = p_k $$;

-- The organisation's day, fixed once before the role switch (now() is the transaction's start, so it cannot move during the test).
insert into _state select 'day', (now() at time zone (select default_timezone from organizations where id = '31530000-0000-0000-0000-0000000000a1'))::date::text;
create function pg_temp.org_day() returns date language sql as $$ select v::date from _state where k = 'day' $$;
select isnt(pg_temp.org_day(), (now() at time zone 'UTC')::date, 'setup: the organisation''s day differs from the UTC day right now');
select is(native_org_today('31530000-0000-0000-0000-0000000000a1'), pg_temp.org_day(), '#3153 the server''s day for the organisation is its own calendar day');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"31530000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);

select lives_ok($q$select set_billing_stage_template('31530000-0000-0000-0000-0000000000c1', '[{"name":"Measure"},{"name":"Invoice"}]'::jsonb)$q$,
  'Finance sets the project''s billing stages');
select lives_ok($q$insert into _state select 'A', create_progress_claim('31530000-0000-0000-0000-0000000000c1', 'progress',
  p_lines => jsonb_build_array(jsonb_build_object('boq_item_id', '31530000-0000-0000-0000-000000000e01', 'quantity', 1)))::text$q$,
  'a claim is created with its stages');

select is(pg_temp.detail(format($q$select complete_billing_stage(
    (select s.id from claim_billing_stages s where s.claim_id = %L::uuid and s.position = 1), %L::date, null, null)$q$,
    pg_temp.st('A'), pg_temp.org_day() + 1)),
  '22023 stage-date-future', '#3153 the day after the organisation''s day is refused as a future date');
select is(pg_temp.detail(format($q$select complete_billing_stage(
    (select s.id from claim_billing_stages s where s.claim_id = %L::uuid and s.position = 1), %L::date, null, null)$q$,
    pg_temp.st('A'), pg_temp.org_day())),
  'ok', '#3153 the organisation''s own day is accepted, whichever side of the UTC day it falls');

select * from finish();
rollback;
