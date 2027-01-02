-- 3201_labour_cost_changes.test.sql — the record of labour cost changes: who reads it, who writes it, and no amount in it.
-- Migration under test: 3201.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3201: add 'amount' to the key list (mut:detail_keys) ................ 'CHG-003 amount ...'
--   3201: drop the role test of labour_cost_changes_select .............. 'CHG-005 Project Manager ...'
--   3201: drop light_account_deny_select ................................ 'CHG-006 a light account ...'
begin;
create extension if not exists pgtap;
select plan(32);
insert into organizations (id, name, default_currency) values
  ('32010000-0000-0000-0000-00000000000a', 'Change Org', 'IDR'), ('32010000-0000-0000-0000-00000000000b', 'Other Org', 'IDR');
create temp table who (n int, role user_role, org text, built_in text);
insert into who values (1, 'Admin', 'a', null), (2, 'Finance', 'a', null), (3, 'Executive', 'a', null), (4, 'Project Manager', 'a', null),
  (5, 'Engineer', 'a', 'hr_officer'), (6, 'Engineer', 'a', null), (7, 'Engineer', 'a', 'foreman'), (8, 'Admin', 'b', null), (9, 'Finance', 'a', null);
insert into auth.users (id, email) select ('32010000-0000-0000-0000-0000000000a' || n)::uuid, 'chg-' || n || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('32010000-0000-0000-0000-0000000000a' || n)::uuid, ('32010000-0000-0000-0000-00000000000' || org)::uuid, 'P' || n, 'chg-' || n || '@example.com', role,
         (case when n = 9 then 'disabled' else 'active' end)::profile_status from who;
insert into people (id, org_id, code, name) values ('32010000-0000-0000-0000-000000000f01', '32010000-0000-0000-0000-00000000000a', 'C-1', 'Worker');
grant select on who to authenticated;
create function pg_temp.act_as(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '32010000-0000-0000-0000-0000000000a' || p_n, 'role', 'authenticated')::text, true) $$;
create function pg_temp.rec(p_kind text, p_detail jsonb, p_actor uuid default null) returns void language sql as $$
  select public.labour_record_change('32010000-0000-0000-0000-00000000000a', p_actor, p_kind, '32010000-0000-0000-0000-000000000f01', null, gen_random_uuid(), p_detail) $$;

-- No signed-in user: a trigger writes here too.
select set_config('request.jwt.claims', '', true);
select lives_ok($$select pg_temp.rec('rate_added', '{}')$$, 'CHG-001 the writer works without a signed-in user');
select lives_ok($$select pg_temp.rec('rate_ended', '{"effective_from":"2026-01-01","effective_to":"2026-01-31","previous_effective_to":null,"class_id":"x","basis":"daily","count_from":"2026-01-01","previous_count_from":null,"projects":1,"rows":2,"reason":"x"}', '32010000-0000-0000-0000-0000000000a2')$$,
  'CHG-002 every detail key on the list is accepted');
select throws_ok(format($$select pg_temp.rec('rate_added', jsonb_build_object(%L, 1))$$, k), '22023', 'a labour change does not record ' || k, 'CHG-003 ' || k || ' is refused')
  from unnest(array['amount', 'previous_amount', 'rate', 'name', 'overtime_multiplier', 'day_hours']) k;
select throws_ok($$select pg_temp.rec('rate_added', '{"basis":"hourly","amount":"1"}')$$, '22023', null, 'CHG-003 one wrong key among good ones is refused');
select throws_ok(format($$select pg_temp.rec('rate_added', %L)$$, d), '22023', null, 'CHG-003 a detail that is not an object is refused: ' || d)
  from unnest(array['[1]', '12']) d;
select throws_ok($$select pg_temp.rec('rate_added', null)$$, '22023', null, 'CHG-003 a null detail is refused');
select throws_ok(format($$select pg_temp.rec(%L, '{}')$$, k), '23514', null, 'CHG-004 the kind ' || k || ' is refused') from unnest(array['Rate 1', 'ab']) k;
select lives_ok(format($$select pg_temp.rec(%L, '{}')$$, k), 'CHG-004 a later kind needs no change here: ' || k) from unnest(array['rate_imported', 'count_auto_off']) k;

update organizations set built_in_roles_enabled = true where id = '32010000-0000-0000-0000-00000000000a';
set local session_replication_role = replica;
update profiles p set built_in_role = w.built_in from who w where p.id = ('32010000-0000-0000-0000-0000000000a' || w.n)::uuid and w.built_in is not null;
-- A light account is light whatever its role: give it a role that reads the record.
update profiles set role = 'Finance' where id = '32010000-0000-0000-0000-0000000000a7';
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.act_as(7);
select ok(public.actor_is_light(), 'control: the fixture is a light account');
create temp table seen (n int, rows int);
grant all on seen to authenticated;
do $$ declare i int; begin
  for i in 1..9 loop perform pg_temp.act_as(i); insert into seen select i, count(*) from public.labour_cost_changes; end loop;
end $$;
select is((select rows from seen where n = w.n), case when w.n <= 3 then 4 else 0 end,
  case when w.n <= 3 then 'CHG-005 ' || coalesce(w.built_in, w.role::text) || ' reads the record' when w.n = 7 then 'CHG-006 a light account reads nothing'
       when w.n = 8 then 'CHG-008 another organisation reads nothing' when w.n = 9 then 'CHG-006 a disabled Finance account reads nothing'
       else 'CHG-005 ' || coalesce(w.built_in, w.role::text) || ' reads nothing' end) from who w order by w.n;

select pg_temp.act_as(1);
select throws_ok($$insert into public.labour_cost_changes (org_id, kind) values ('32010000-0000-0000-0000-00000000000a', 'rate_added')$$, '42501', null, 'CHG-007 an Admin cannot add a row');
select throws_ok($$update public.labour_cost_changes set kind = 'rate_edited'$$, '42501', null, 'CHG-007 an Admin cannot edit a row');
select throws_ok($$delete from public.labour_cost_changes$$, '42501', null, 'CHG-007 an Admin cannot delete a row');
select throws_ok($$select public.labour_record_change('32010000-0000-0000-0000-00000000000a', null, 'rate_added', null, null, null, '{}')$$, '42501', null, 'CHG-007 the writer is internal');
set local role anon;
select throws_ok($$select * from public.labour_cost_changes$$, '42501', null, 'CHG-007 anonymous reads nothing');
reset role;
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.labour_cost_changes'::regclass), 'CHG-007 row security is enabled and forced');
select * from finish();
rollback;
