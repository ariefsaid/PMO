-- 3220_labour_count_at_once.test.sql — two changes of the setting at the same time. Migrations under test: 3220, 3224, 3225.
-- A second dblink session holds the lock of the organisation. Each writer must WAIT for it (55P03 under lock_timeout), as in
-- spend_approval_project_lock.test.sql. password=postgres is the Supabase LOCAL default; this file only runs under `supabase test db`.
-- After the wait the second confirm works the effect out again, finds other figures and saves nothing.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3220: drop mut:apply_lock .... 'LCM-030 ... confirm'    3224: drop its labour_count_lock .... 'LCM-030 ... connection'
\set pfx 3219
begin;
create extension if not exists pgtap;
create extension if not exists dblink with schema extensions;
select plan(10);
\ir fixtures/322x_labour_seed.inc
select pg_temp.act_as('a1');
-- A preview holds the lock until its transaction ends. Here it ends at the savepoint.
savepoint previews;
select labour_count_effect('on', '2026-10-01', false)->>'fingerprint' as f, labour_count_effect('on', '2026-10-02', false)->>'fingerprint' as later \gset
rollback to previews;
create temp table seen as select :'f'::text as f, :'later'::text as later;

select dblink_connect('lcm', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user,
  coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_exec('lcm', 'begin');
select ok((select bool_and(a) from dblink('lcm', format('select pg_try_advisory_xact_lock(%s)', hashtextextended('labour_count:' || pg_temp.lid('a'), 0))) as t(a boolean)), 'LCM-030 another session holds the lock of the organisation');
set local lock_timeout = '200ms';
select throws_ok($$select labour_count_apply('on', '2026-10-01', (select f from seen), false)$$, '55P03', null, 'LCM-030 the confirm waits for it');
select throws_ok($$select set_labour_cost_enabled_if_current(false, true)$$, '55P03', null, 'LCM-030 and so does the switch of cost in money');
select throws_ok(format($$insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, config, activated_at, connected_at)
  values (%L, 'erpnext', 'https://ledger.example.test', 'fixture', 'active', '{}', now(), now())$$, pg_temp.lid('a')), '55P03', null, 'LCM-030 and so does a new ledger connection');
select pg_temp.act_as('b1');
select lives_ok($$select labour_count_apply('off', null, labour_count_effect('off', null, false)->>'fingerprint', false)$$, 'LCM-030 another organisation does not wait');
select dblink_exec('lcm', 'rollback');
select dblink_disconnect('lcm');

select pg_temp.act_as('a1');
select lives_ok($$select labour_count_apply('on', '2026-10-01', (select f from seen), false)$$, 'LCM-031 the first of two confirms is saved');
select throws_ok($$select labour_count_apply('on', '2026-10-01', (select f from seen), false)$$, '40001', null, 'LCM-031 the same confirm again is refused: the figures changed');
select throws_ok($$select labour_count_apply('on', '2026-10-02', (select later from seen), false)$$, '40001', null, 'LCM-031 and so is the confirm of another person for another day');
select is((select count_from from labour_cost_settings where org_id = pg_temp.lid('a')), date '2026-10-01', 'LCM-031 the first date stays');
select is((select count(*) from labour_cost_changes where org_id = pg_temp.lid('a') and kind like 'count%'), 1::bigint, 'LCM-031 with one record');
select * from finish();
rollback;
