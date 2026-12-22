-- 3043_work_order_cost_category_mapping.test.sql — MP3.12: cost type mapping and the work order category rollup.
-- Migration under test: 3043_work_order_cost_category_mapping.sql (3039 catalogue, 3040 plan portions).
-- Proves: the map table shape, read policy and no client write; Admin-only, own-organisation, live-category writes;
-- owner ruling 6 (the first mapping applies from the start, every later change starts today or later, a cost dated
-- before a change keeps its category, a pending change may be replaced, an archived category stays on past costs);
-- ruling 7 (the whole work order: section figures are not portions); ruling 9 (Uncategorised with its amount, Unallocated
-- plan, never a zero row); every counted cost is counted once; the cost read's gate decides who reads the rollup.
begin;
create extension if not exists pgtap;
select no_plan();

insert into organizations (id, name, default_currency) values
  ('30430000-0000-0000-0000-00000000000a', 'Mapping Org A', 'IDR'),
  ('30430000-0000-0000-0000-00000000000b', 'Mapping Org B', 'IDR');
insert into auth.users (id, email) values
  ('30430000-0000-0000-0000-0000000000a1', 'map-admin-a@example.com'),
  ('30430000-0000-0000-0000-0000000000a2', 'map-finance-a@example.com'),
  ('30430000-0000-0000-0000-0000000000a3', 'map-pm-a@example.com'),
  ('30430000-0000-0000-0000-0000000000a4', 'map-engineer-a@example.com'),
  ('30430000-0000-0000-0000-0000000000a5', 'map-inactive-admin-a@example.com'),
  ('30430000-0000-0000-0000-0000000000a6', 'map-field-a@example.com'),
  ('30430000-0000-0000-0000-0000000000b1', 'map-admin-b@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30430000-0000-0000-0000-0000000000a1', '30430000-0000-0000-0000-00000000000a', 'Mapping Admin A',    'map-admin-a@example.com',    'Admin', 'active', null),
  ('30430000-0000-0000-0000-0000000000a2', '30430000-0000-0000-0000-00000000000a', 'Mapping Finance A',  'map-finance-a@example.com',  'Finance', 'active', null),
  ('30430000-0000-0000-0000-0000000000a3', '30430000-0000-0000-0000-00000000000a', 'Mapping PM A',       'map-pm-a@example.com',       'Project Manager', 'active', null),
  ('30430000-0000-0000-0000-0000000000a4', '30430000-0000-0000-0000-00000000000a', 'Mapping Engineer A', 'map-engineer-a@example.com', 'Engineer', 'active', null),
  ('30430000-0000-0000-0000-0000000000a5', '30430000-0000-0000-0000-00000000000a', 'Mapping Inactive A', 'map-inactive-admin-a@example.com', 'Admin', 'disabled', null),
  ('30430000-0000-0000-0000-0000000000a6', '30430000-0000-0000-0000-00000000000a', 'Mapping Field A',    'map-field-a@example.com',    'Engineer', 'active', 'field_user'),
  ('30430000-0000-0000-0000-0000000000b1', '30430000-0000-0000-0000-00000000000b', 'Mapping Admin B',    'map-admin-b@example.com',    'Admin', 'active', null);
insert into projects (id, org_id, name, status, project_manager_id, currency) values
  ('30430000-0000-0000-0000-0000000000d1', '30430000-0000-0000-0000-00000000000a', 'Mapping Site', 'Ongoing Project', '30430000-0000-0000-0000-0000000000a3', 'IDR'),
  ('30430000-0000-0000-0000-0000000000d9', '30430000-0000-0000-0000-00000000000b', 'Mapping Other Site', 'Ongoing Project', null, 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('30430000-0000-0000-0000-000000000401', '30430000-0000-0000-0000-00000000000a', '30430000-0000-0000-0000-0000000000d1', 'WO-M1', 'Mapping W1', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('30430000-0000-0000-0000-000000000402', '30430000-0000-0000-0000-00000000000a', '30430000-0000-0000-0000-0000000000d1', 'WO-M2', 'Mapping W2', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('30430000-0000-0000-0000-000000000409', '30430000-0000-0000-0000-00000000000b', '30430000-0000-0000-0000-0000000000d9', 'WO-MX', 'Mapping WO B', 'Issued', 10000, 'exclusive', 0, 'IDR');
insert into labour_cost_classes (id, org_id, code, name) values
  ('30430000-0000-0000-0000-000000000601', '30430000-0000-0000-0000-00000000000a', 'skilled', 'Skilled'),
  ('30430000-0000-0000-0000-000000000609', '30430000-0000-0000-0000-00000000000b', 'skilled', 'Skilled B');
-- Counted costs on W1, written with triggers off: this file proves the classification, not the claim workflow.
-- 701 Materials dated January, 702 Materials dated today, 703 Equipment (never mapped), 704 no budget category.
set local session_replication_role = replica;
insert into expense_claims (id, org_id, kind, claimant_id, project_id, work_order_id, budget_category, title, amount, status, claim_number, approved_at, currency, created_at) values
  ('30430000-0000-0000-0000-000000000701', '30430000-0000-0000-0000-00000000000a', 'claim', '30430000-0000-0000-0000-0000000000a4', '30430000-0000-0000-0000-0000000000d1', '30430000-0000-0000-0000-000000000401', 'Materials', 'January sand',  100, 'Approved', 'EXP-M1', now(), 'IDR', '2026-01-10 03:00+00'),
  ('30430000-0000-0000-0000-000000000702', '30430000-0000-0000-0000-00000000000a', 'claim', '30430000-0000-0000-0000-0000000000a4', '30430000-0000-0000-0000-0000000000d1', '30430000-0000-0000-0000-000000000401', 'Materials', 'Today cement',   50, 'Approved', 'EXP-M2', now(), 'IDR', now()),
  ('30430000-0000-0000-0000-000000000703', '30430000-0000-0000-0000-00000000000a', 'claim', '30430000-0000-0000-0000-0000000000a4', '30430000-0000-0000-0000-0000000000d1', '30430000-0000-0000-0000-000000000401', 'Equipment', 'Pump hire',      30, 'Approved', 'EXP-M3', now(), 'IDR', now()),
  ('30430000-0000-0000-0000-000000000704', '30430000-0000-0000-0000-00000000000a', 'claim', '30430000-0000-0000-0000-0000000000a4', '30430000-0000-0000-0000-0000000000d1', '30430000-0000-0000-0000-000000000401', null,        'No category',    20, 'Approved', 'EXP-M4', now(), 'IDR', now());
set local session_replication_role = origin;

-- Security review B1: org C turns on the built-in roles. Its Engineer holds the engineer job role and works on WO-E1 only;
-- WO-E2 in the same project carries a split plan the Engineer may not read.
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('30430000-0000-0000-0000-00000000000c', 'Mapping Org C', 'IDR', true);
insert into auth.users (id, email) values ('30430000-0000-0000-0000-0000000000c4', 'map-engineer-c@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30430000-0000-0000-0000-0000000000c4', '30430000-0000-0000-0000-00000000000c', 'Mapping Engineer C', 'map-engineer-c@example.com', 'Engineer', 'active', 'engineer');
insert into projects (id, org_id, name, status, project_manager_id, currency) values
  ('30430000-0000-0000-0000-0000000000d3', '30430000-0000-0000-0000-00000000000c', 'Mapping Engineer Site', 'Ongoing Project', null, 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('30430000-0000-0000-0000-000000000431', '30430000-0000-0000-0000-00000000000c', '30430000-0000-0000-0000-0000000000d3', 'WO-E1', 'Engineer own WO', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('30430000-0000-0000-0000-000000000432', '30430000-0000-0000-0000-00000000000c', '30430000-0000-0000-0000-0000000000d3', 'WO-E2', 'Engineer other WO', 'Issued', 10000, 'exclusive', 0, 'IDR');
update work_orders set responsible_person_id = '30430000-0000-0000-0000-0000000000c4' where id = '30430000-0000-0000-0000-000000000431';
insert into work_order_cost_categories (id, org_id, code, name) values
  ('30430000-0000-0000-0000-000000000c01', '30430000-0000-0000-0000-00000000000c', 'MAT', 'Materials C');
set local session_replication_role = replica;
insert into work_order_plan_lines (org_id, project_id, work_order_id, kind, value, category_id) values
  ('30430000-0000-0000-0000-00000000000c', '30430000-0000-0000-0000-0000000000d3', '30430000-0000-0000-0000-000000000432', 'direct_budget', 900, null),
  ('30430000-0000-0000-0000-00000000000c', '30430000-0000-0000-0000-0000000000d3', '30430000-0000-0000-0000-000000000432', 'direct_budget', 300, '30430000-0000-0000-0000-000000000c01');
set local session_replication_role = origin;

create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act_as(uuid) to authenticated;
create temp table cat (label text primary key, id uuid, updated_at timestamptz);
grant select, insert, update on cat to authenticated;
create temp table snap (label text primary key, v jsonb);
grant select, insert, update on snap to authenticated;

-- ── schema shape ────────────────────────────────────────────────────────────────────────────────
select has_table('public', 'work_order_cost_category_maps', 'the cost type map table exists');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.work_order_cost_category_maps'::regclass),
  'the map has forced row-level security');
select is((select string_agg(polname || ':' || case when polpermissive then 'PERMISSIVE' else 'RESTRICTIVE' end, ',' order by polname)
             from pg_policy where polrelid = 'public.work_order_cost_category_maps'::regclass),
  'light_account_deny_select:RESTRICTIVE,work_order_cost_category_maps_select:PERMISSIVE',
  'the read policy is own-org active member plus the light-account denial');
select ok(has_table_privilege('authenticated', 'public.work_order_cost_category_maps', 'SELECT')
  and not has_table_privilege('authenticated', 'public.work_order_cost_category_maps', 'INSERT')
  and not has_table_privilege('authenticated', 'public.work_order_cost_category_maps', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.work_order_cost_category_maps', 'DELETE'),
  'a client reads the map and never writes it directly');
select ok(not has_function_privilege('anon', 'public.set_work_order_cost_category_map(text,uuid,uuid,date)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.work_order_cost_category_rollup(uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.set_work_order_cost_category_map(text,uuid,uuid,date)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.work_order_cost_category_rollup(uuid)', 'EXECUTE'),
  'anon runs neither function; a signed-in member may call both');
select throws_ok($q$ insert into public.work_order_cost_category_maps (org_id, budget_category, labour_class_id, effective_from)
  values ('30430000-0000-0000-0000-00000000000a', 'Materials', '30430000-0000-0000-0000-000000000601', '-infinity') $q$,
  '23514', null, 'a map row names exactly one cost type');

-- ── fixtures: categories and the plan ───────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a1');
insert into cat select 'mat', r.id, r.updated_at from public.create_work_order_cost_category('MAT', 'Materials') r;
insert into cat select 'con', r.id, r.updated_at from public.create_work_order_cost_category('CON', 'Consumables') r;
insert into cat select 'lab', r.id, r.updated_at from public.create_work_order_cost_category('LAB', 'Labour') r;
insert into cat select 'arc', r.id, r.updated_at from public.create_work_order_cost_category('ARC', 'Archived early') r;
update cat set updated_at = r.updated_at
  from (select * from public.set_work_order_cost_category_archived_if_current(
          (select id from cat where label = 'arc'), (select updated_at from cat where label = 'arc'), true)) r
 where cat.label = 'arc';
select pg_temp.act_as('30430000-0000-0000-0000-0000000000b1');
insert into cat select 'b_mat', r.id, r.updated_at from public.create_work_order_cost_category('MAT', 'Materials B') r;
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a1');
select is(public.set_work_order_plan('30430000-0000-0000-0000-0000000000d1', '30430000-0000-0000-0000-000000000401',
  jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '500.00'),
                    jsonb_build_object('kind', 'direct_budget', 'value', '200.00', 'category_id', (select id from cat where label = 'mat')))), 2,
  'fixture: W1 has a direct budget of 500 with 200 for Materials');

-- ── the rollup before any mapping: every cost is Uncategorised, the plan split stays visible ─────
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a2');
select is(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'uncategorised'->>'actual', '200.00',
  'with no mapping every counted cost is Uncategorised with its amount');
select is(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'unallocated'->>'plan', '300.00',
  'the plan not yet split is Unallocated: the total less its portions');
select is((select jsonb_agg(jsonb_build_array(c->>'code', c->>'plan', c->>'actual'))
             from jsonb_array_elements(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'categories') c),
  '[["MAT", "200.00", "0.00"]]'::jsonb, 'a planned category with no cost yet shows its plan and a known zero actual');

-- ── who may map ─────────────────────────────────────────────────────────────────────────────────
select throws_ok($q$ select * from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'mat'), null) $q$,
  '42501', null, 'Finance cannot map a cost type');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a3');
select throws_ok($q$ select * from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'mat'), null) $q$,
  '42501', null, 'a Project Manager cannot map a cost type');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a4');
select throws_ok($q$ select * from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'mat'), null) $q$,
  '42501', null, 'an Engineer cannot map a cost type');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a5');
select throws_ok($q$ select * from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'mat'), null) $q$,
  '42501', null, 'an inactive Admin cannot map a cost type');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a6');
select throws_ilike($q$ select * from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'mat'), null) $q$,
  'LIGHT_ACCOUNT%', 'a light account cannot map a cost type');
select throws_ilike($q$ select public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401') $q$,
  'LIGHT_ACCOUNT%', 'a light account cannot read the rollup');

-- ── what a mapping must name ────────────────────────────────────────────────────────────────────
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a1');
select throws_ok($q$ select * from public.set_work_order_cost_category_map(null, null, (select id from cat where label = 'mat'), null) $q$,
  '22023', null, 'a mapping names a cost type');
select throws_ok($q$ select * from public.set_work_order_cost_category_map('Materials', '30430000-0000-0000-0000-000000000601', (select id from cat where label = 'mat'), null) $q$,
  '22023', null, 'a mapping names one cost type, not two');
select throws_ok($q$ select * from public.set_work_order_cost_category_map('Gravel', null, (select id from cat where label = 'mat'), null) $q$,
  '22023', null, 'an unknown budget category is refused');
select throws_ok($q$ select * from public.set_work_order_cost_category_map(null, '30430000-0000-0000-0000-000000000609', (select id from cat where label = 'lab'), null) $q$,
  'P0002', null, 'another organisation''s labour class reads as absent');
select throws_ok($q$ select * from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'b_mat'), null) $q$,
  '23514', null, 'another organisation''s category is refused');
select throws_ok($q$ select * from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'arc'), null) $q$,
  '23514', null, 'an archived category is refused for a new mapping');

-- ── ruling 6: the first mapping reaches back, every change starts today or later ─────────────────
select is((select effective_from::text from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'mat'), null)),
  '-infinity', 'the first mapping of a cost type applies from the start');
select is((select count(*)::int from public.audit_events where action = 'work_order_cost_category_map.set'
            and org_id = '30430000-0000-0000-0000-00000000000a'), 1, 'the mapping is audited once');
select lives_ok($q$ select public.set_work_order_cost_category_map(null, '30430000-0000-0000-0000-000000000601', (select id from cat where label = 'lab'), null) $q$,
  'an Admin maps a labour class');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a2');
select is(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'uncategorised'->>'actual', '50.00',
  'an unmapped budget category and a cost with none stay Uncategorised: 30 + 20');
select is((select jsonb_agg(jsonb_build_array(c->>'code', c->>'plan', c->>'actual'))
             from jsonb_array_elements(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'categories') c),
  '[["MAT", "200.00", "150.00"]]'::jsonb, 'both Materials costs roll up to the mapped category');
select is((select count(*)::int from jsonb_array_elements(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'lines') l
            where l->>'category_id' = (select id::text from cat where label = 'mat')), 2,
  'the drill-down names the category of each costed record');
insert into snap select 'direct', to_jsonb(sum(amount::numeric)) from public.work_order_cost_amounts('30430000-0000-0000-0000-0000000000d1')
  where work_order_id = '30430000-0000-0000-0000-000000000401' and reason in ('counted', 'unresolved-direct');
select is((select (select sum((c->>'actual')::numeric) from jsonb_array_elements(r->'categories') c) + (r->'uncategorised'->>'actual')::numeric
             from (select public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401') r) x),
  (select (v #>> '{}')::numeric from snap where label = 'direct'),
  'every counted cost is counted once: the categories and Uncategorised add up to the direct cost');

select pg_temp.act_as('30430000-0000-0000-0000-0000000000a1');
select throws_ilike($q$ select * from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'con'), public.org_today('30430000-0000-0000-0000-00000000000a') - 1) $q$,
  'WOCC_MAP_PAST%', 'a change dated before today is refused: past costs keep their category');
select is((select effective_from from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'con'), null)),
  public.org_today('30430000-0000-0000-0000-00000000000a'), 'a later change starts today by default');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a2');
select is((select jsonb_object_agg(c->>'code', c->>'actual')
             from jsonb_array_elements(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'categories') c),
  '{"MAT": "100.00", "CON": "50.00"}'::jsonb,
  'the January cost keeps Materials; the cost dated today follows the change');

select pg_temp.act_as('30430000-0000-0000-0000-0000000000a1');
select lives_ok($q$ select public.set_work_order_cost_category_map('Materials', null, null, public.org_today('30430000-0000-0000-0000-00000000000a') + 10) $q$,
  'an Admin plans a future change to no category');
select is((select count(*)::int from public.work_order_cost_category_maps where budget_category = 'Materials'), 3,
  'the map keeps every dated row: from the start, today and the future date');
-- Security review S1: today's row has started, so a second change today never rewrites it.
select is((select effective_from from public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'mat'), null)),
  public.org_today('30430000-0000-0000-0000-00000000000a') + 1,
  'a second change on the day a row started becomes a new row from tomorrow');
select is((select count(*)::int from public.work_order_cost_category_maps where budget_category = 'Materials'), 4,
  'the started row stays and the change adds a dated row');
select is((select category_id from public.work_order_cost_category_maps
            where budget_category = 'Materials' and effective_from = public.org_today('30430000-0000-0000-0000-00000000000a')),
  (select id from cat where label = 'con'), 'today''s row still names the category it started with');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a2');
select is((select jsonb_object_agg(c->>'code', c->>'actual')
             from jsonb_array_elements(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'categories') c),
  '{"MAT": "100.00", "CON": "50.00"}'::jsonb,
  'the cost dated today keeps the category it had');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a1');
select lives_ok($q$ select public.set_work_order_cost_category_map('Materials', null, (select id from cat where label = 'mat'),
  public.org_today('30430000-0000-0000-0000-00000000000a') + 10) $q$,
  'a change that has not started yet may be replaced');
select is((select count(*)::int from public.work_order_cost_category_maps where budget_category = 'Materials'), 4,
  'replacing a future change adds no row');
select is((select category_id from public.work_order_cost_category_maps
            where budget_category = 'Materials' and effective_from = public.org_today('30430000-0000-0000-0000-00000000000a') + 10),
  (select id from cat where label = 'mat'), 'the future row now names Materials');

-- An archived category stays on the costs that already have it.
update cat set updated_at = r.updated_at
  from (select * from public.set_work_order_cost_category_archived_if_current(
          (select id from cat where label = 'mat'), (select updated_at from cat where label = 'mat'), true)) r
 where cat.label = 'mat';
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a2');
select is((select jsonb_agg(jsonb_build_array(c->>'code', c->>'archived', c->>'actual'))
             from jsonb_array_elements(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'categories') c),
  '[["CON", "false", "50.00"], ["MAT", "true", "100.00"]]'::jsonb, 'an archived category keeps its costs and plan in the rollup');

-- ── ruling 9: never a zero row ──────────────────────────────────────────────────────────────────
select is(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000402'),
  jsonb_build_object('work_order_id', '30430000-0000-0000-0000-000000000402', 'currency', 'IDR', 'categories', '[]'::jsonb,
                     'uncategorised', null::jsonb, 'unallocated', null::jsonb, 'lines', '[]'::jsonb),
  'a work order with no cost and no plan has no Uncategorised and no Unallocated row');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a1');
select is(public.set_work_order_plan('30430000-0000-0000-0000-0000000000d1', '30430000-0000-0000-0000-000000000402',
  jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '80.00'),
                    jsonb_build_object('kind', 'direct_budget', 'value', '80.00', 'category_id', (select id from cat where label = 'con')))), 2,
  'fixture: W2 is fully split');
select ok(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000402')->'unallocated' = 'null'::jsonb,
  'a fully split plan shows no Unallocated row, never a zero');

-- ── who may read the rollup: the cost read's gate ───────────────────────────────────────────────
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a3');
select is(public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401')->'uncategorised'->>'actual', '50.00',
  'the Project Manager reads the same rollup');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a4');
select throws_ok($q$ select public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401') $q$,
  '42501', null, 'a role that cannot read work-order money cannot read the rollup');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000b1');
select throws_ok($q$ select public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000401') $q$,
  'P0002', null, 'another organisation''s work order reads as absent');
select is((select count(*)::int from public.work_order_cost_category_maps), 0, 'another organisation reads none of the map');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a5');
select is((select count(*)::int from public.work_order_cost_category_maps), 0, 'an inactive member reads none of the map');
select pg_temp.act_as('30430000-0000-0000-0000-0000000000a4');
select ok((select count(*) from public.work_order_cost_category_maps) > 0, 'an active member reads the organisation''s map');

-- Security review B1: an Engineer with the job role reads only the work orders they work on.
select pg_temp.act_as('30430000-0000-0000-0000-0000000000c4');
select lives_ok($q$ select public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000431') $q$,
  'an Engineer with the job role reads the rollup of a work order they work on');
select throws_ok($q$ select public.work_order_cost_category_rollup('30430000-0000-0000-0000-000000000432') $q$,
  '42501', null, 'an Engineer with the job role cannot read the rollup of another work order in the same project');

select * from finish();
rollback;
