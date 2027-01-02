-- 3225_labour_count_effect.test.sql — the effect of a change, before and after the confirm. Migration under test: 3225.
-- cost_after is proven by doing it: confirm, read project_pmo_positions again, and compare to the cent. For on, move and off.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3225: drop mut:effect_saves_nothing ....... 'LCE-002 ...'    3225: read v_after before the change ....... 'LCE-003 ...'
--   3225: leave closed or archived projects out  'LCE-001 ...'    3225: drop both p_from of a purchase, or the one of a claim .. 'LCE-007 ...'
\set pfx 3225
begin;
create extension if not exists pgtap;
select plan(49);
\ir fixtures/322x_labour_seed.inc
-- one paid claim and one paid purchase more in the category Labor: before the start date, and without a date
set local session_replication_role = replica;
insert into expense_claims (id, org_id, kind, claim_number, claimant_id, project_id, budget_category, title, amount, currency, status, paid_at, paid_on) values
  (pg_temp.lid('92'), pg_temp.lid('a'), 'claim', 'EC-92', pg_temp.lid('a6'), pg_temp.lid('c2'), 'Labor', 'Before', 11111, 'IDR', 'Paid', '2026-09-30', '2026-09-30'),
  (pg_temp.lid('93'), pg_temp.lid('a'), 'claim', 'EC-93', pg_temp.lid('a6'), pg_temp.lid('c2'), 'Labor', 'On the day', 22222.22, 'IDR', 'Paid', '2026-10-01 05:00+00', null),
  (pg_temp.lid('94'), pg_temp.lid('a'), 'claim', 'EC-94', pg_temp.lid('a6'), pg_temp.lid('c2'), 'Travel & accommodation', 'Another category', 33333, 'IDR', 'Paid', '2026-10-05', '2026-10-05'),
  (pg_temp.lid('95'), pg_temp.lid('a'), 'claim', 'EC-95', pg_temp.lid('a6'), pg_temp.lid('c2'), 'Labor', 'Not paid', 44444, 'IDR', 'Approved', null, null);
insert into procurements (id, org_id, code, title, status, total_value, project_id, currency, budget_category, requested_by_id) values
  (pg_temp.lid('66'), pg_temp.lid('a'), '322566', 'Without a date', 'Paid', 5000.50, pg_temp.lid('c4'), 'IDR', 'Labor', pg_temp.lid('a6'));
insert into payments (org_id, procurement_id, pay_number, date, status, amount, currency) values (pg_temp.lid('a'), pg_temp.lid('66'), 'PAY-66', null, 'Paid', 5000.50, 'IDR');
set local session_replication_role = origin;

create function pg_temp.effect(p_mode text, p_from date, p_off boolean default false) returns jsonb language plpgsql as $$ begin perform pg_temp.act_as('a1'); return labour_count_effect(p_mode, p_from, p_off); end $$;
create function pg_temp.rows(p jsonb, k text) returns setof text language sql as $$ select pg_temp.tail((r->>'id')::uuid) || ' ' || coalesce(r->>k, 'unknown') from jsonb_array_elements(p->'projects') r $$;
create function pg_temp.positions() returns setof text language sql stable as $$ select pg_temp.tail(x.project_id) || ' ' || coalesce(round(x.spent, 2)::text, 'unknown') from project_pmo_positions(null) x where pg_temp.tail(x.project_id) <> 'c5' $$;
create function pg_temp.saved() returns text language sql stable as
  $$ select concat_ws(' ', case when enabled then 'money' else 'no-money' end, case when count_in_project_cost then 'counts' else 'off' end, count_from, updated_at) from labour_cost_settings where org_id = pg_temp.lid('a') $$;
create temp table kept (k text primary key, j jsonb, t text);

-- on
insert into kept values ('on', pg_temp.effect('on', '2026-10-01'), pg_temp.saved());
select is((select (j->>'mode') || ' ' || (j->>'from') || ' ' || (j->>'currency') || ' ' || (length(j->>'fingerprint') > 20)::text from kept where k = 'on'), 'on 2026-10-01 IDR true', 'LCE-001 the head of the answer');
select is((select string_agg(concat_ws(' ', pg_temp.tail((r->>'id')::uuid), r->>'name', r->>'closed', r->>'archived', r->>'currency'), ', ' order by r->>'name') from kept, jsonb_array_elements(j->'projects') r where k = 'on'),
  'c1 Project c1 false false IDR, c2 Project c2 false false IDR, c3 Project c3 false false USD, c4 Project c4 true true IDR', 'LCE-001 every project with hours or a budget, closed and archived too. c5 has neither');
select bag_eq($$select pg_temp.rows(j, 'cost_now') from kept where k = 'on'$$, 'select pg_temp.positions()', 'LCE-002 cost_now is what project_pmo_positions gives now');
select is(pg_temp.saved(), (select t from kept where k = 'on'), 'LCE-002 the effect saves nothing');
select is((select count(*) from labour_cost_changes where org_id = pg_temp.lid('a')), 0::bigint, 'LCE-002 and records nothing');
select bag_eq($$select pg_temp.rows(j, 'labour') from kept where k = 'on'$$, $$select c || ' ' || case when c = 'c3' then 'unknown' else round(pg_temp.ref(c), 2)::text end from unnest(array['c1','c2','c3','c4']) c$$, 'LCE-002 labour is the change, and unknown in another currency');
select bag_eq($$select pg_temp.rows(j, 'unpriced_hours') from kept where k = 'on'$$, $$values ('c1 40.50'), ('c2 0'), ('c3 0'), ('c4 0')$$, 'LCE-002 the hours without a rate from the start date');
select bag_eq($$select pg_temp.rows(j, 'left_after') from kept where k = 'on'$$, $$select pg_temp.tail(p.project_id) || ' ' || coalesce(round(p.active_budget_amount::numeric - (r->>'cost_after')::numeric, 2)::text, 'unknown')
  from kept, jsonb_array_elements(j->'projects') r join project_budget_positions(null) p on p.project_id = (r->>'id')::uuid where k = 'on'$$, 'LCE-002 left_after is the budget less cost_after, and unknown without a budget');
select lives_ok($$select labour_count_apply('on', '2026-10-01', (select j->>'fingerprint' from kept where k = 'on'), false)$$, 'LCE-003 on: the confirm');
select bag_eq($$select pg_temp.rows(j, 'cost_after') from kept where k = 'on'$$, 'select pg_temp.positions()', 'LCE-003 on: cost_after is what project_pmo_positions gives after it, to the cent');

-- move, one day back, one day on, and to the same day
select is((select count(*) from jsonb_array_elements(pg_temp.effect('move', '2026-10-01')->'projects') r where r->>'labour' is distinct from '0.00'), 1::bigint, 'LCE-004 a move to the same day changes no known cost: only the unknown one stays unknown');
insert into kept values ('back', pg_temp.effect('move', '2026-09-30'));
select is((select r->>'labour' from kept, jsonb_array_elements(j->'projects') r where k = 'back' and r->>'name' = 'Project c1'), (166833.32 + 422818.14)::text, 'LCE-004 one day earlier: the hours of that day, with a plus');
select lives_ok($$select labour_count_apply('move', '2026-09-30', (select j->>'fingerprint' from kept where k = 'back'), false)$$, 'LCE-004 move: the confirm');
select bag_eq($$select pg_temp.rows(j, 'cost_after') from kept where k = 'back'$$, 'select pg_temp.positions()', 'LCE-004 move: cost_after is what project_pmo_positions gives after it, to the cent');
insert into kept values ('later', pg_temp.effect('move', '2026-11-05'));
select is((select r->>'labour' from kept, jsonb_array_elements(j->'projects') r where k = 'later' and r->>'name' = 'Project c1'), (pg_temp.ref('c1', '2026-11-05') - pg_temp.ref('c1', '2026-09-30'))::text, 'LCE-004 a later day: the change has a minus');
select lives_ok($$select labour_count_apply('move', '2026-11-05', (select j->>'fingerprint' from kept where k = 'later'), false)$$, 'LCE-004 move to a later day: the confirm');
select bag_eq($$select pg_temp.rows(j, 'cost_after') from kept where k = 'later'$$, 'select pg_temp.positions()', 'LCE-004 move to a later day: cost_after is right again');

-- off
insert into kept values ('off', pg_temp.effect('off', '2026-11-05'));
select is((select j->>'from' from kept where k = 'off'), null, 'LCE-005 off has no start date');
select bag_eq($$select pg_temp.rows(j, 'cost_after') from kept where k = 'off'$$, $$select pg_temp.rows(j, 'cost_now') from kept where k = 'on'$$, 'LCE-005 off gives the cost of before counting');
select is((select count(distinct labour_count_effect('off', '2026-11-05', x)->>'fingerprint') from unnest(array[true, false]) x), 2::bigint, 'LCE-005 with cost in money off it is another confirm');
select lives_ok($$select labour_count_apply('off', '2026-11-05', (select j->>'fingerprint' from kept where k = 'off'), false)$$, 'LCE-005 off: the confirm');
select bag_eq($$select pg_temp.rows(j, 'cost_after') from kept where k = 'off'$$, 'select pg_temp.positions()', 'LCE-005 off: cost_after is what project_pmo_positions gives after it, to the cent');
select is((select labour_count_effect('on', '2026-10-01', false)->>'fingerprint'), (select j->>'fingerprint' from kept where k = 'on'), 'LCE-005 the same change of the same figures has the same fingerprint');

-- who asks
create function pg_temp.ask(u text, p_sql text) returns text language sql as $$ select string_agg(r, ' ') from pg_temp.as_user(u, p_sql) r $$;
select is(pg_temp.ask(u, $$select (public.labour_count_effect('on', '2026-10-01', false)->>'mode')$$), want, 'LCE-006 the effect for ' || u)
  from (values ('a1','on'), ('a2','on'), ('a3','42501 not authorized'), ('a4','42501 not authorized'), ('a5','42501 not authorized'), ('a6','42501 not authorized'), ('a8','42501 not authorized'), ('a9','42501 not authorized'), ('b1','40001 LCM_EFFECT_CHANGED')) v(u, want);
select is(pg_temp.ask(u, $$select (public.labour_count_double_check('2026-10-01')->>'count')$$), want, 'LCE-006 the double check for ' || u)
  from (values ('a1','4'), ('a2','4'), ('a3','42501 not authorized'), ('a4','42501 not authorized'), ('a6','42501 not authorized'), ('a8','42501 not authorized'), ('b1','0')) v(u, want);
select is((select count(*) from unnest(array['labour_count_effect(text,date,boolean)', 'labour_count_double_check(date)']) f where has_function_privilege('anon', f, 'execute')), 0::bigint, 'LCE-006 anon can call neither');
select throws_ok(format('select labour_count_effect(%s)', x), '22023', null, 'LCE-006 refused: ' || x) from unnest(array[$$'other', '2026-10-01', false$$, $$'on', null, false$$, $$'on', '2026-10-01', true$$]) x;
select pg_temp.act_as('a1');
select throws_ok($$select labour_count_effect('off', '2026-10-01', false)$$, '40001', null, 'LCE-006 off while labour does not count: the setting changed');

-- records that may be the same labour
select pg_temp.act_as('a1');
select is(labour_count_double_check('2026-10-01') - 'rows', jsonb_build_object('count', 4, 'total', (250000.75 + 45678.90 + 22222.22 + 5000.50)::text), 'LCE-007 the paid purchases and claims of the category Labor since the start date');
select is((select string_agg(concat_ws(' | ', r->>'kind', pg_temp.tail((r->>'id')::uuid), pg_temp.tail((r->>'project_id')::uuid), r->>'project_name', r->>'title', coalesce(r->>'party', '-'), coalesce(r->>'paid_on', '-'), r->>'amount'), '; ')
             from jsonb_array_elements(labour_count_double_check('2026-10-01')->'rows') r),
  'claim | 91 | c1 | Project c1 | Day labour | - | 2026-11-14 | 45678.90; purchase | 62 | c1 | Project c1 | Purchase 62 | Crew supplier | 2026-11-10 | 250000.75; '
  || 'claim | 93 | c2 | Project c2 | On the day | - | 2026-10-01 | 22222.22; purchase | 66 | c4 | Project c4 | Without a date | - | - | 5000.50', 'LCE-007 newest first, the supplier of a purchase, no name for a claim, and a payment without a date last');
select is((labour_count_double_check('2026-11-11') - 'rows')::text, '{"count": 2, "total": "50679.40"}', 'LCE-007 a later start date: fewer');
set local session_replication_role = replica;
insert into expense_claims (org_id, kind, claim_number, claimant_id, project_id, budget_category, title, amount, currency, status, paid_at, paid_on)
  select pg_temp.lid('a'), 'claim', 'EC-M' || i, pg_temp.lid('a6'), pg_temp.lid('c2'), 'Labor', 'Many', 1.01, 'IDR', 'Paid', '2026-12-01', '2026-12-01' from generate_series(1, 250) i;
set local session_replication_role = origin;
select is((select (j->>'count') || ' ' || jsonb_array_length(j->'rows') || ' ' || (j->>'total') from labour_count_double_check('2026-10-01') j), '254 200 323154.87', 'LCE-008 at most 200 rows, with the true number and total');
select is((select string_agg(k, ' ' order by k) from jsonb_object_keys(labour_count_double_check('2026-10-01')->'rows'->0) k), 'amount counted_with_purchase id kind paid_on party project_id project_name title', 'LCE-008 the columns of the contract');
select * from finish();
rollback;
