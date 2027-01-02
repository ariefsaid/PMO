-- 3224_labour_count_ledger_connected.test.sql — a new ledger connection turns labour in project cost off. Migration under test: 3224.
-- The connection is written by the server role, without a signed-in user. An error in the trigger would stop it.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3224: drop the update of the setting ......... 'LCC-002 ...'     3224: drop labourCountAutoOff from the guard ... 'LCC-003 ...'
\set pfx 3224
begin;
create extension if not exists pgtap;
select plan(26);
\ir fixtures/322x_labour_seed.inc
insert into organizations (id, name, default_currency) values (pg_temp.lid('c'), 'Labour Third 3224', 'IDR');
insert into labour_cost_settings (org_id, enabled) values (pg_temp.lid('c'), true);

-- Runs one statement as the server role with no signed-in user.
create function pg_temp.as_server(p_sql text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(null); perform set_config('role', 'service_role', true); execute p_sql; perform set_config('role', 'none', true);
end $$;
create function pg_temp.connect(o text, p_tier text, p_config text default '{}') returns text language sql stable as $$
  select format($q$insert into public.external_org_bindings (org_id, external_tier, site_url, secret_ref, status, config, activated_at, connected_at)
    values (%L, %L, 'https://ledger.example.test', 'fixture', 'active', %L, '2026-12-01', '2026-12-01')$q$, pg_temp.lid(o), p_tier, p_config) $$;
create function pg_temp.saved(o text) returns text language sql stable as
  $$ select concat_ws(' ', case when enabled then 'money' else 'no-money' end, case when count_in_project_cost then 'counts' else 'off' end, count_from) from labour_cost_settings where org_id = pg_temp.lid(o) $$;
create function pg_temp.auto_off(o text) returns bigint language sql stable as $$ select count(*) from labour_cost_changes where org_id = pg_temp.lid(o) and kind = 'count_auto_off' $$;
create function pg_temp.told() returns bigint language sql stable as $$ select count(*) from notifications where message_key = 'labourCountAutoOff' and org_id = pg_temp.lid('a') $$;

-- Odoo in steps: a connection alone is no ledger. The ledger basis makes it one.
select pg_temp.count_from('2026-10-01');
select pg_temp.as_server(pg_temp.connect('a', 'odoo'));
select is(pg_temp.saved('a'), 'money counts 2026-10-01', 'LCC-001 Odoo without a ledger basis changes nothing');
select is(pg_temp.auto_off('a') + pg_temp.told(), 0::bigint, 'LCC-001 and records nothing');
select lives_ok($t$select pg_temp.as_server(format($q$update public.external_org_bindings set config = '{"ledger_basis_at":"2026-12-02T00:00:00Z"}' where org_id = %L$q$, pg_temp.lid('a')))$t$, 'LCC-002 the server role sets the ledger basis');
select is(pg_temp.saved('a'), 'money off', 'LCC-002 counting is off, and cost in money stays on');
select is((select string_agg(coalesce(actor_id::text, 'no actor') || ' ' || detail::text, '; ') from labour_cost_changes where org_id = pg_temp.lid('a') and kind = 'count_auto_off'),
  'no actor {"reason": "ledger", "previous_count_from": "2026-10-01"}', 'LCC-002 one record without an actor, with the date of before');
select is((select updated_by from labour_cost_settings where org_id = pg_temp.lid('a')), null, 'LCC-002 and the setting names nobody');

-- the message
select is((select string_agg(pg_temp.tail(owner_id), ' ' order by owner_id) from notifications where message_key = 'labourCountAutoOff' and org_id = pg_temp.lid('a')), 'a1 aa', 'LCC-003 each active Admin gets one: not Finance, not an offboarded Admin');
select is((select count(*) from notifications where org_id = pg_temp.lid('b')), 0::bigint, 'LCC-003 and nobody of another organisation');
select is((select distinct concat_ws(' | ', title, message_params::text, severity, body, metadata #>> '{entity,path}', read_at) from notifications where message_key = 'labourCountAutoOff' and org_id = pg_temp.lid('a')),
  'Labour is no longer counted in project cost | {"count_from": "2026-10-01"} | info | /administration/labour-cost?tab=settings', 'LCC-003 the template with its value, and the link to the setting');
select is((select count(*) from email_outbox e join notifications n on n.id = e.notification_id where n.org_id = pg_temp.lid('a')), 0::bigint, 'LCC-003 no email');
select is((select string_agg(r, ' ') from pg_temp.as_user('a1', 'select n.title from public.notifications n') r), 'Labour is no longer counted in project cost', 'LCC-003 the Admin reads it in the app');
select is((select string_agg(r, ' ') from pg_temp.as_user('a1', 'select (s->>''state'') || '' '' || coalesce(s->>''changed_by'', ''nobody'') from public.labour_count_state() s') r), 'ledger nobody', 'LCC-003 and the setting says why');
insert into notifications (org_id, owner_id, title, body, message_key, message_params) values (pg_temp.lid('a'), pg_temp.lid('a1'), 'x', 'y', 'labourCountAutoOff', '[]');
select is((select message_key from notifications where title = 'x'), 'literal', 'LCC-003 the template is for an object of values only');

-- one time only
select pg_temp.as_server(format($q$update public.external_org_bindings set config = config || '{"note":"1"}' where org_id = %L$q$, pg_temp.lid('a')));
select is(pg_temp.auto_off('a') || ' ' || pg_temp.told(), '1 2', 'LCC-004 a later change of the connection records and tells nothing');

-- disconnected: nothing turns on by itself
select pg_temp.as_server(format($q$update public.external_org_bindings set status = 'disconnected', disconnected_at = now() where org_id = %L$q$, pg_temp.lid('a')));
select is(pg_temp.saved('a'), 'money off', 'LCC-005 after the disconnection counting stays off');
select is(labour_project_cost_from(pg_temp.lid('a')), null, 'LCC-005 and the gate stays closed');

-- connected again while labour counts again
select pg_temp.count_from('2026-11-01');
select pg_temp.as_server(format($q$update public.external_org_bindings set status = 'active', connected_at = now() where org_id = %L$q$, pg_temp.lid('a')));
select is(pg_temp.saved('a') || ' ' || pg_temp.auto_off('a') || ' ' || pg_temp.told(), 'money off 2 4', 'LCC-006 a renewed connection turns it off again');

-- an insert of an active ERPNext connection, for an organisation with one Admin
select is(pg_temp.saved('b'), 'money counts 2026-10-01', 'the other organisation counts labour');
select lives_ok($$select pg_temp.as_server(pg_temp.connect('b', 'erpnext'))$$, 'LCC-007 the server role connects ERPNext while labour counts');
select is(pg_temp.saved('b') || ' ' || pg_temp.auto_off('b'), 'money off 1', 'LCC-007 counting is off');
select is((select string_agg(pg_temp.tail(owner_id), ' ') from notifications where org_id = pg_temp.lid('b') and message_key = 'labourCountAutoOff'), 'b1', 'LCC-007 and its Admin is told');

-- nothing to turn off
select lives_ok($$select pg_temp.as_server(pg_temp.connect('c', 'erpnext'))$$, 'LCC-008 a connection of an organisation that does not count labour');
select is(pg_temp.saved('c') || ' ' || pg_temp.auto_off('c'), 'money off 0', 'LCC-008 changes and records nothing');
delete from labour_cost_settings where org_id = pg_temp.lid('b'); delete from external_org_bindings where org_id = pg_temp.lid('b');
select lives_ok($$select pg_temp.as_server(pg_temp.connect('b', 'erpnext'))$$, 'LCC-008 and of one without the setting');

select is((select count(*) from unnest(array['anon', 'authenticated']) r where has_function_privilege(r, 'labour_count_ledger_connected()', 'execute')), 0::bigint, 'LCC-009 nobody can call the trigger function');
select is((select pg_get_triggerdef(oid) ~ 'AFTER INSERT OR UPDATE OF status, external_tier, activated_at, config' from pg_trigger where tgname = 'external_org_bindings_labour_count'), true, 'LCC-009 a sync that only notes its time does not run it');
select * from finish();
rollback;
