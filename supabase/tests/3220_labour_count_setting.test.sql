-- 3220_labour_count_setting.test.sql — the setting, the gate and the writers of labour in project cost. Migration under test: 3220.
-- labour_count_apply works the effect out with labour_count_effect of 3225. Two confirms at the same time: 3220_labour_count_at_once.test.sql.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3220: drop mut:gate_ledger ......... 'LCS-002 ...'        3220: drop s.enabled from mut:gate_on ..... 'LCS-003 ...'
--   3220: drop mut:apply_fingerprint ... 'LCS-006 a stale ...' 3220: drop mut:count_on .................. 'LCS-008 ...'
\set pfx 3220
begin;
create extension if not exists pgtap;
select plan(55);
\ir fixtures/322x_labour_seed.inc

select col_default_is('public', 'labour_cost_settings', 'count_in_project_cost', 'false', 'LCS-001 counting is off for everybody until somebody turns it on');
select col_not_null('public', 'labour_cost_settings', 'count_in_project_cost', 'LCS-001 and it is never unknown');
select throws_ok($$update labour_cost_settings set count_in_project_cost = true where org_id = pg_temp.lid('a')$$, '23514', null, 'LCS-001 counting without a start date is refused');
select throws_ok($$update labour_cost_settings set count_from = '2026-10-01' where org_id = pg_temp.lid('a')$$, '23514', null, 'LCS-001 a start date without counting is refused');

-- The bindings go in without their triggers: 3224 has its own test.
-- The gate and org_reads_erp_ledger agree on five states of the connection. The gate needs no signed-in user.
create function pg_temp.bind(p_tier text, p_status text, p_config jsonb) returns void language plpgsql as $$
begin
  delete from external_org_bindings where org_id = pg_temp.lid('a');
  if p_tier is not null then
    insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, config, activated_at)
      values (pg_temp.lid('a'), p_tier, 'https://ledger.example.test', 'fixture', p_status, p_config, '2026-01-03');
  end if;
end $$;
create function pg_temp.gate_and_ledger() returns text language plpgsql as $$
declare v_gate date; v_reads boolean;
begin
  perform pg_temp.act_as(null); v_gate := labour_project_cost_from(pg_temp.lid('a'));
  perform pg_temp.act_as('a1'); v_reads := org_reads_erp_ledger();
  return coalesce(v_gate::text, 'no') || ' ' || case when v_reads then 'ledger' else 'documents' end;
end $$;
select pg_temp.count_from('2026-10-01');
set local session_replication_role = replica;
select pg_temp.bind(null, null, null);
select is(pg_temp.gate_and_ledger(), '2026-10-01 documents', 'LCS-002 no connection');
select pg_temp.bind('erpnext', 'active', '{}');
select is(pg_temp.gate_and_ledger(), 'no ledger', 'LCS-002 ERPNext active');
select pg_temp.bind('erpnext', 'disconnected', '{}');
select is(pg_temp.gate_and_ledger(), '2026-10-01 documents', 'LCS-002 ERPNext inactive');
select pg_temp.bind('odoo', 'active', '{}');
select is(pg_temp.gate_and_ledger(), '2026-10-01 documents', 'LCS-002 Odoo without ledger_basis_at');
select pg_temp.bind('odoo', 'active', '{"ledger_basis_at":"2026-01-03T00:00:00Z"}');
select is(pg_temp.gate_and_ledger(), 'no ledger', 'LCS-002 Odoo with it');
select pg_temp.bind(null, null, null);
set local session_replication_role = origin;
update labour_cost_settings set enabled = false where org_id = pg_temp.lid('a');
select is(labour_project_cost_from(pg_temp.lid('a')), null, 'LCS-003 cost in money off: no gate');
update labour_cost_settings set enabled = true where org_id = pg_temp.lid('a');
select pg_temp.count_from(null);
select is(labour_project_cost_from(pg_temp.lid('a')), null, 'LCS-003 counting off: no gate');
select is(labour_project_cost_from(gen_random_uuid()), null, 'LCS-003 an organisation without a setting: no gate');

-- rights
select is((select string_agg(split_part(f, '(', 1), ' ' order by f) from unnest(array['org_has_erp_ledger(uuid)', 'labour_project_cost_from(uuid)', 'labour_count_lock(uuid)', 'labour_count_state_of(uuid)', 'labour_count_state()', 'labour_count_apply(text,date,text,boolean)']) f
  where has_function_privilege('authenticated', f, 'execute')), 'labour_count_apply labour_count_state', 'LCS-004 a signed-in person can call the state and the confirm, and no internal part');
select is((select count(*) from unnest(array['org_has_erp_ledger(uuid)', 'labour_project_cost_from(uuid)', 'labour_count_lock(uuid)', 'labour_count_state_of(uuid)', 'labour_count_state()', 'labour_count_apply(text,date,text,boolean)']) f
  where has_function_privilege('anon', f, 'execute')), 0::bigint, 'LCS-004 anon can call none');
create function pg_temp.ask(u text, p_sql text) returns text language sql as $$ select string_agg(r, ' ') from pg_temp.as_user(u, p_sql) r $$;
create function pg_temp.state(u text) returns text language sql as
  $$ select pg_temp.ask(u, $q$ select concat_ws(' ', s->>'state', s->>'from', s->>'changed_by', case when s->>'changed_at' is not null then 'dated' end) from public.labour_count_state() s $q$) $$;
-- confirms what the effect shows now, or a fingerprint of the caller
create function pg_temp.confirm(u text, p_mode text, p_from date, p_off boolean default false, p_print text default null) returns text language sql as $$
  select coalesce(pg_temp.ask(u, format($q$ select public.labour_count_apply(%1$L, %2$L, coalesce(%4$L, public.labour_count_effect(%1$L, %2$L, %3$L)->>'fingerprint'), %3$L)::text $q$, p_mode, p_from, p_off, p_print)), 'refused') $$;
create function pg_temp.saved() returns text language sql as
  $$ select concat_ws(' ', case when enabled then 'money' else 'no-money' end, case when count_in_project_cost then 'counts' else 'off' end, count_from) from labour_cost_settings where org_id = pg_temp.lid('a') $$;
create function pg_temp.changes() returns text language sql as
  $$ select string_agg(kind || ' ' || coalesce(pg_temp.tail(actor_id), '-') || ' ' || detail::text, '; ' order by at) from labour_cost_changes where org_id = pg_temp.lid('a') $$;

select is(pg_temp.state(u), want, 'LCS-005 the state for ' || u) from (values ('a1','off'), ('a2','off'), ('a3','off'), ('a4','42501 not authorized'), ('a5','42501 not authorized'), ('a6','42501 not authorized'),
  ('a8','42501 LIGHT_ACCOUNT'), ('a9','42501 not authorized'), ('b1','counted 2026-10-01')) v(u, want);
select is(pg_temp.confirm(u, 'on', '2026-10-01', false, 'x'), want, 'LCS-006 a confirm by ' || u) from (values ('a3','42501 not authorized'), ('a4','42501 not authorized'), ('a6','42501 not authorized'),
  ('a8','42501 not authorized'), ('a9','42501 not authorized')) v(u, want);
select is(pg_temp.confirm('a1', 'on', '2026-10-01', false, 'x'), '40001 LCM_EFFECT_CHANGED', 'LCS-006 a stale fingerprint is refused');
select is(pg_temp.confirm('a1', 'on', '2026-10-01', false, pg_temp.ask('a1', $$select public.labour_count_effect('on', '2026-10-02', false)->>'fingerprint'$$)), '40001 LCM_EFFECT_CHANGED', 'LCS-006 the fingerprint of another start date is refused');
create temp table seen as select pg_temp.ask('a1', $$select public.labour_count_effect('on', '2026-10-01', false)->>'fingerprint'$$) as print;
set local session_replication_role = replica;
update timesheets set status = 'Approved' where id = pg_temp.lid('34');
set local session_replication_role = origin;
select is(pg_temp.confirm('a1', 'on', '2026-10-01', false, (select print from seen)), '40001 LCM_EFFECT_CHANGED', 'LCS-006 hours approved after the person saw the figures: refused');
select is(pg_temp.confirm('a1', 'move', '2026-10-01', false, 'x'), '40001 LCM_EFFECT_CHANGED', 'LCS-006 a move while labour does not count is refused');
select is(pg_temp.confirm('a1', 'on', null, false, 'x'), '22023 mode is on or move with a start date, or off', 'LCS-006 on without a start date is refused');
select is(pg_temp.saved() || ' ' || coalesce(pg_temp.changes(), 'no change'), 'money off no change', 'LCS-006 a refusal saves nothing and records nothing');

select is(pg_temp.confirm('a2', 'on', '2026-10-01'), '', 'LCS-007 Finance turns counting on');
select is(pg_temp.saved(), 'money counts 2026-10-01', 'LCS-007 with its start date');
select is(pg_temp.state('a3'), 'counted 2026-10-01 Person a2 dated', 'LCS-007 the state names the date, the person and the time');
select is(pg_temp.confirm('a1', 'on', '2026-10-01', false, 'x'), '40001 LCM_EFFECT_CHANGED', 'LCS-007 a second turn-on is refused');
select is(pg_temp.confirm('a1', 'move', '2026-09-01'), '', 'LCS-007 Admin moves the start date');
select is(pg_temp.confirm('a1', 'move', '2026-09-01'), '', 'LCS-007 a move to the same date is no change');
select is(pg_temp.saved(), 'money counts 2026-09-01', 'LCS-007 the new date is saved');

-- cost in money stays on while labour counts
select is(pg_temp.ask('a1', 'select public.set_labour_cost_enabled_if_current(true, false)::text'), '23514 LCM_COUNT_ON', 'LCS-008 the switch of cost in money is refused');
select is(pg_temp.ask('a1', 'select public.save_labour_cost_settings(false)::text'), '23514 LCM_COUNT_ON', 'LCS-008 and so is the older save');
select is(pg_temp.ask('a1', 'select public.set_labour_cost_enabled_if_current(true, true)::text'), '', 'LCS-008 a save that keeps it on passes');
select is(pg_temp.confirm('a1', 'move', '2026-10-01', true, 'x'), '22023 mode is on or move with a start date, or off', 'LCS-008 a move does not turn cost in money off');

select is(pg_temp.confirm('a1', 'off', '2026-09-01'), '', 'LCS-009 Admin turns counting off');
select is(pg_temp.saved(), 'money off', 'LCS-009 cost in money stays on');
select is(pg_temp.confirm('a1', 'on', '2026-10-01') || pg_temp.confirm('a1', 'off', '2026-10-01', true), '', 'LCS-009 on again, and then off together with cost in money');
select is(pg_temp.saved() || ', ' || pg_temp.state('a1'), 'no-money off, money_off Person a1 dated', 'LCS-009 both are off');
select is(pg_temp.changes(),
  'count_on a2 {"projects": 3, "count_from": "2026-10-01"}; count_moved a1 {"projects": 1, "count_from": "2026-09-01", "previous_count_from": "2026-10-01"}; '
  || 'count_off a1 {"projects": 3, "previous_count_from": "2026-09-01"}; count_on a1 {"projects": 3, "count_from": "2026-10-01"}; count_off a1 {"projects": 3, "previous_count_from": "2026-10-01"}; money_off a1 {}',
  'LCS-009 each change is recorded with its person, its dates and the number of projects');

-- blocked
select is(pg_temp.confirm('a1', 'on', '2026-10-01', false, 'x'), '23514 LCM_COUNT_BLOCKED', 'LCS-010 cost in money is off: refused');
update labour_cost_settings set enabled = true where org_id = pg_temp.lid('a');
set local session_replication_role = replica;
select pg_temp.bind('erpnext', 'active', '{}');
set local session_replication_role = origin;
select is(pg_temp.confirm('a1', 'on', '2026-10-01', false, 'x') || ', ' || pg_temp.state('a1'), '23514 LCM_COUNT_BLOCKED, ledger Person a1 dated', 'LCS-010 an organisation with a ledger: refused');
create function pg_temp.reason() returns text language plpgsql as $$ declare d text; begin
  perform pg_temp.act_as('a1'); perform labour_count_apply('on', '2026-10-01', 'x', false); return 'saved';
  exception when others then get stacked diagnostics d = pg_exception_detail; return d; end $$;
select is(pg_temp.reason(), '{"reason": "ledger"}', 'LCS-010 the detail names the reason');
select pg_temp.bind(null, null, null);
update labour_cost_settings set enabled = false where org_id = pg_temp.lid('a');
select is(pg_temp.reason(), '{"reason": "money_off"}', 'LCS-010 for both reasons');
select is((select count_from from labour_cost_settings where org_id = pg_temp.lid('b')), '2026-10-01'::date, 'LCS-011 the other organisation kept its setting');
select * from finish();
rollback;
