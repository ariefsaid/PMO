-- 3350: org_reads_erp_ledger asks org_has_erp_ledger for the organisation of the caller. 3220_labour_count_setting.test.sql holds the states of a connection.
-- Mutation: remove the active caller check in 3350 (mut:one_ledger_rule) -> 'a person who left reads no ledger'.
begin;
create extension if not exists pgtap;
select plan(6);
create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('33500000-0000-0000-0000-' || lpad(s, 12, '0'))::uuid $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('0a'), 'One rule', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('0b'), 'Other', 'IDR', 'UTC', true);
insert into auth.users (id, email) select pg_temp.i(k), '3350-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i(k), pg_temp.i(o), 'Person ' || k, '3350-' || k || '@example.com', r::user_role, s::profile_status, b from (values
  ('a1', '0a', 'Admin', 'active', null), ('a2', '0a', 'Executive', 'active', null), ('a3', '0a', 'Project Manager', 'active', null),
  ('a4', '0a', 'Finance', 'active', null), ('a5', '0a', 'Engineer', 'active', null), ('a6', '0a', 'Finance', 'active', null),
  ('a8', '0a', 'Engineer', 'active', 'field_user'), ('a9', '0a', 'Finance', 'disabled', null), ('b1', '0b', 'Finance', 'active', null)) x(k, o, r, s, b);
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, config, activated_at)
  values (pg_temp.i('0a'), 'erpnext', 'https://ledger.example.test', 'fixture', 'active', '{}', '2026-01-03');
set local session_replication_role = origin;
create function pg_temp.reads(u text) returns boolean language plpgsql as $$ begin perform pg_temp.act(u); return org_reads_erp_ledger(); end $$;
select is((select bool_and(pg_temp.reads(k)) from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'a8']) k), true, 'every active person of the organisation reads the ledger');
select is(pg_temp.reads('a9'), false, 'a person who left reads no ledger');
select is(pg_temp.reads('b1'), false, 'a person of another organisation does not see this connection');
select is(pg_temp.reads(null), false, 'a visitor reads no ledger');
select is(has_function_privilege(r, 'public.org_has_erp_ledger(uuid)', 'execute'), false, r || ' cannot ask the rule for any organisation') from unnest(array['anon', 'authenticated']) r;
select * from finish();
rollback;
