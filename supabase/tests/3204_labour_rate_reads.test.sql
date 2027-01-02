-- 3204_labour_rate_reads.test.sql — the people with their labour rate, and one person's rates and changes.
-- Migration under test: 3204.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3204: labour_rate_entries: drop `or u.hours > 0` .................... 'RED-102 ...'
--   3204: labour_rate_entries: drop the timesheet test `b.user_id is null` 'RED-110 ...'
--   3204: labour_rate_entries: drop the later assignments from `held` .... 'RED-110 ...'
--   3204: labour_rate_read_gate: add 'Project Manager' ................... 'RED-001 ...'
--   3204: labour_person_rates: limit 51 .................................. 'RED-124 ...'
begin;
create extension if not exists pgtap;
select plan(34);

insert into organizations (id, name, default_currency) values
  ('32040000-0000-0000-0000-00000000000a', 'Read Org', 'IDR'), ('32040000-0000-0000-0000-00000000000b', 'Other Org', 'IDR');
insert into auth.users (id, email) select ('32040000-0000-0000-0000-0000000000' || k)::uuid, 'red-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('32040000-0000-0000-0000-0000000000' || k)::uuid, ('32040000-0000-0000-0000-00000000000' || left(k, 1))::uuid, n, 'red-' || k || '@example.com', r::user_role, 'active'
    from (values ('a1', 'Admin', 'Ann'), ('a2', 'Finance', 'Fin'), ('a3', 'Executive', 'Exe'), ('a4', 'Project Manager', 'Pim'), ('a5', 'Engineer', 'Eng'), ('a6', 'Engineer', 'Hira'),
                 ('a7', 'Engineer', 'Light'), ('a8', 'Engineer', 'Zed login'), ('a9', 'Engineer', 'Yin again'), ('b1', 'Admin', 'Bob')) v(k, r, n);
set local session_replication_role = replica;
update organizations set built_in_roles_enabled = true where id = '32040000-0000-0000-0000-00000000000a';
update profiles set built_in_role = 'hr_officer' where id = '32040000-0000-0000-0000-0000000000a6';
update profiles set built_in_role = 'foreman' where id = '32040000-0000-0000-0000-0000000000a7';
set local session_replication_role = origin;
insert into projects (id, org_id, name, status, currency) values
  ('32040000-0000-0000-0000-0000000000d1', '32040000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR'), ('32040000-0000-0000-0000-0000000000d2', '32040000-0000-0000-0000-00000000000a', 'Two', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('32040000-0000-0000-0000-000000000401', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000d1', 'E1', 'One', 'Issued', 1, 'exclusive', 0, 'IDR'),
  ('32040000-0000-0000-0000-000000000402', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000d2', 'E2', 'Two', 'Issued', 1, 'exclusive', 0, 'IDR');
insert into crews (id, org_id, code, name) values ('32040000-0000-0000-0000-000000000c01', '32040000-0000-0000-0000-00000000000a', 'EA', 'A');
insert into labour_cost_classes (id, org_id, code, name) values
  ('32040000-0000-0000-0000-000000000e01', '32040000-0000-0000-0000-00000000000a', 'hand', 'Helper'), ('32040000-0000-0000-0000-000000000e02', '32040000-0000-0000-0000-00000000000a', 'lead', 'Lead');
insert into labour_cost_settings (org_id, enabled) values ('32040000-0000-0000-0000-00000000000a', true);
-- f01 own rate · f02 login a5, role rate · f03 class rate · f04 vendor's worker · f05 left, hours without a rate · f06 left, all priced
-- f07 no rate, no hours · f08 left and came back as f09 with login a9 · a8 a login with an own rate and no people row
insert into people (id, org_id, kind, code, name, profile_id, archived_at) values
  ('32040000-0000-0000-0000-000000000f01', '32040000-0000-0000-0000-00000000000a', 'own', 'E-1', 'Ari', null, null),
  ('32040000-0000-0000-0000-000000000f02', '32040000-0000-0000-0000-00000000000a', 'own', 'E-2', 'budi', '32040000-0000-0000-0000-0000000000a5', null),
  ('32040000-0000-0000-0000-000000000f03', '32040000-0000-0000-0000-00000000000a', 'own', 'E-3', 'Citra', null, null),
  ('32040000-0000-0000-0000-000000000f04', '32040000-0000-0000-0000-00000000000a', 'vendor', 'E-4', 'Dodi', null, null),
  ('32040000-0000-0000-0000-000000000f05', '32040000-0000-0000-0000-00000000000a', 'own', 'E-5', 'Eka', null, '2026-06-01'),
  ('32040000-0000-0000-0000-000000000f06', '32040000-0000-0000-0000-00000000000a', 'own', 'E-6', 'Fajar', null, '2026-06-01'),
  ('32040000-0000-0000-0000-000000000f07', '32040000-0000-0000-0000-00000000000a', 'own', 'E-7', 'Gita', null, null),
  ('32040000-0000-0000-0000-000000000f08', '32040000-0000-0000-0000-00000000000a', 'own', 'E-8', 'Yin', '32040000-0000-0000-0000-0000000000a9', '2026-02-15'),
  ('32040000-0000-0000-0000-000000000f09', '32040000-0000-0000-0000-00000000000a', 'own', 'E-9', 'Yin', '32040000-0000-0000-0000-0000000000a9', null);
insert into labour_cost_rates (id, org_id, subject_kind, worker_id, person_id, role_key, class_id, basis, amount, effective_from, effective_to) values
  ('32040000-0000-0000-0000-000000000901', '32040000-0000-0000-0000-00000000000a', 'person', '32040000-0000-0000-0000-000000000f01', null, null, '32040000-0000-0000-0000-000000000e01', 'hourly', 1000, '2026-03-01', '2026-03-31'),
  ('32040000-0000-0000-0000-000000000902', '32040000-0000-0000-0000-00000000000a', 'person', '32040000-0000-0000-0000-000000000f01', null, null, '32040000-0000-0000-0000-000000000e02', 'daily', 9000.5, '2026-04-01', null),
  ('32040000-0000-0000-0000-000000000903', '32040000-0000-0000-0000-00000000000a', 'person', null, '32040000-0000-0000-0000-0000000000a8', null, '32040000-0000-0000-0000-000000000e01', 'monthly', 173000, '2026-03-01', null),
  ('32040000-0000-0000-0000-000000000904', '32040000-0000-0000-0000-00000000000a', 'role', null, null, 'Engineer', '32040000-0000-0000-0000-000000000e02', 'hourly', 2000, '2026-03-01', null),
  ('32040000-0000-0000-0000-000000000905', '32040000-0000-0000-0000-00000000000a', 'class', null, null, null, '32040000-0000-0000-0000-000000000e01', 'hourly', 500, '2026-03-01', null),
  ('32040000-0000-0000-0000-000000000906', '32040000-0000-0000-0000-00000000000a', 'person', '32040000-0000-0000-0000-000000000f06', null, null, '32040000-0000-0000-0000-000000000e01', 'hourly', 700, '2026-01-01', null),
  ('32040000-0000-0000-0000-000000000907', '32040000-0000-0000-0000-00000000000a', 'role', null, null, 'Finance', '32040000-0000-0000-0000-000000000e02', 'hourly', 2500, '2026-03-01', null);
-- f03 holds class e01, and class e02 (without a rate) for one week inside it.
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from, effective_to) values
  ('32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-000000000f03', '32040000-0000-0000-0000-000000000e01', '2026-01-01', null),
  ('32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-000000000f03', '32040000-0000-0000-0000-000000000e02', '2026-03-09', '2026-03-15');
set local session_replication_role = replica;
insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, overtime_hours, source, approved_at)
  select '32040000-0000-0000-0000-00000000000a', ('32040000-0000-0000-0000-000000000' || w)::uuid, ('32040000-0000-0000-0000-00000000040' || o)::uuid, ('32040000-0000-0000-0000-0000000000d' || o)::uuid,
         '32040000-0000-0000-0000-000000000c01', d::date, 'present', h, v, 'roster_tick', case when a then now() end
    from (values ('f01', 1, '2026-02-10', 8, null, true), ('f01', 1, '2026-03-02', 8, 2, true), ('f01', 2, '2026-03-03', 4, null, true), ('f01', 1, '2026-03-04', 8, null, false),
                 ('f02', 1, '2026-03-02', 8, null, true), ('f02', 2, '2026-03-02', 3, null, true), ('f03', 1, '2026-02-02', 5, null, true), ('f03', 1, '2026-03-02', 8, null, true),
                 ('f03', 1, '2026-03-10', 7, 0.5, true), ('f03', 1, '2026-03-16', 8, null, true), ('f04', 1, '2026-03-02', 8, null, true), ('f05', 1, '2026-03-02', 6, null, true),
                 ('f06', 1, '2026-03-02', 6, null, true), ('f08', 1, '2026-02-02', 6, null, true)) x(w, o, d, h, v, a);
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('32040000-0000-0000-0000-000000000701', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000a5', '2026-03-02', 'Approved'),
  ('32040000-0000-0000-0000-000000000702', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000a5', '2026-02-02', 'Approved'),
  ('32040000-0000-0000-0000-000000000703', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000a9', '2026-02-02', 'Approved'),
  ('32040000-0000-0000-0000-000000000704', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000a8', '2026-03-02', 'Approved'),
  ('32040000-0000-0000-0000-000000000705', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000a5', '2026-02-09', 'Submitted');
insert into timesheet_entries (org_id, timesheet_id, project_id, work_order_id, entry_date, hours) values
  ('32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-000000000701', '32040000-0000-0000-0000-0000000000d1', '32040000-0000-0000-0000-000000000401', '2026-03-02', 7),
  ('32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-000000000702', '32040000-0000-0000-0000-0000000000d1', '32040000-0000-0000-0000-000000000401', '2026-02-03', 4.5),
  ('32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-000000000703', '32040000-0000-0000-0000-0000000000d2', '32040000-0000-0000-0000-000000000402', '2026-02-20', 2),
  ('32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-000000000704', '32040000-0000-0000-0000-0000000000d2', '32040000-0000-0000-0000-000000000402', '2026-03-02', 8),
  ('32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-000000000705', '32040000-0000-0000-0000-0000000000d2', '32040000-0000-0000-0000-000000000402', '2026-02-10', 8);
set local session_replication_role = origin;

create function pg_temp.act_as(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '32040000-0000-0000-0000-0000000000' || p_k, 'role', 'authenticated')::text, true) $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('32040000-0000-0000-0000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.ask(p_k text, p_sql text) returns text language plpgsql as $$
declare t text; begin perform pg_temp.act_as(p_k); set local role authenticated; execute p_sql into t; reset role; return t;
exception when others then reset role; return case when sqlerrm like 'LIGHT_ACCOUNT%' then 'light' when sqlerrm like 'LCM\_%' then split_part(sqlerrm, ':', 1) else sqlstate end; end $$;

-- ── who may read ────────────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(k || ' ' || pg_temp.ask(k, 'select jsonb_array_length(public.labour_rate_people()->''people'')'), ', ' order by k) from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1']) k),
  'a1 8, a2 8, a3 8, a4 42501, a5 42501, a6 42501, a7 light, b1 0', 'RED-001 the list: Admin, Finance and Executive; not a Project Manager, an Engineer, HR or a light account; another organisation has nobody');
select is((select string_agg(k || ' ' || pg_temp.ask(k, format('select public.labour_person_rates(%L, null)->''person''->>''name''', pg_temp.id('f01'))), ', ' order by k) from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1']) k),
  'a1 Ari, a2 Ari, a3 Ari, a4 42501, a5 42501, a6 42501, a7 light, b1 LCM_NO_PERSON', 'RED-001 the person: the same readers');
select is(has_function_privilege('anon', 'public.labour_rate_people()', 'execute') or has_function_privilege('anon', 'public.labour_person_rates(uuid,uuid)', 'execute')
  or has_function_privilege('authenticated', 'public.labour_rate_entries(uuid,date,uuid,uuid)', 'execute') or has_function_privilege('authenticated', 'public.labour_rate_read_gate()', 'execute'), false, 'RED-002 no visitor, and no client role on the internal functions');
select pg_temp.act_as('a3');

-- ── the list ────────────────────────────────────────────────────────────────────────────────────────────────
create temp table l as select public.labour_rate_people() as j;
create temp table e as select x->>'name' as name, x as e, ord from l, jsonb_array_elements(j->'people') with ordinality p(x, ord);
select is((select array(select jsonb_object_keys(j) from l order by 1)), array['as_of', 'people', 'unpriced_hours', 'unpriced_people'], 'RED-100 the keys of the answer');
select is((select array(select jsonb_object_keys(e) from e where name = 'Ari' order by 1)), array['active', 'class_id', 'code', 'has_login', 'name', 'profile_id', 'rate', 'unpriced_from', 'unpriced_hours', 'unpriced_to', 'unpriced_until', 'version', 'worker_id'], 'RED-100 the keys of a person');
select is((select array(select jsonb_object_keys(e->'rate') from e where name = 'Ari' order by 1)), array['amount', 'basis', 'class_id', 'effective_from', 'id', 'role_key', 'source'], 'RED-100 the keys of a rate');
select is((select j->>'as_of' from l), public.org_today('32040000-0000-0000-0000-00000000000a')::text, 'RED-101 the day is the day of the organisation');
select is((select string_agg(concat_ws('/', name, coalesce(right(e->>'worker_id', 3), '-'), coalesce(right(e->>'profile_id', 2), '-'), e->>'code', e->>'has_login', e->>'active'), ', ' order by ord) from e),
  'Ari/f01/-/E-1/false/true, budi/f02/a5/E-2/true/true, Citra/f03/-/E-3/false/true, Eka/f05/-/E-5/false/false, Gita/f07/-/E-7/false/true, Yin/f08/a9/E-8/true/false, Yin/f09/a9/E-9/true/true, Zed login/-/a8/true/true',
  'RED-102 active own people, a login with an own rate, and former people with hours without a rate; no vendor''s worker, and nobody who left with all hours priced');
select is((select string_agg(name || ' ' || coalesce(nullif(concat_ws(' ', e->'rate'->>'source', e->'rate'->>'amount', e->'rate'->>'basis', right(e->'rate'->>'class_id', 3), e->'rate'->>'role_key', e->'rate'->>'effective_from'), ''), '-'), ', ' order by ord) from e),
  'Ari own 9000.50 daily e02 2026-04-01, budi role 2000.00 hourly e02 Engineer 2026-03-01, Citra class 500.00 hourly e01 2026-03-01, Eka -, Gita -, Yin role 2000.00 hourly e02 Engineer 2026-03-01, Yin role 2000.00 hourly e02 Engineer 2026-03-01, Zed login own 173000.00 monthly e01 2026-03-01',
  'RED-103 the rate of today: own, role of the login, class held');
select is((select string_agg(name || ' ' || right(e->>'class_id', 3), ', ' order by ord) from e where e->>'class_id' is not null), 'Citra e01', 'RED-103 class_id is the class the person holds today');
-- By hand: Ari 8 h on 10 Feb. budi: 4.5 h timesheet on 3 Feb, and 3 h attendance on the second project on 2 March (the timesheet wins on the first).
-- Citra: 5 h before the class rate, 7.5 h in the week of the class without a rate. Eka 6 h. Yin: 6 h attendance then, 2 h timesheet now.
select is((select string_agg(concat_ws(' ', name, e->>'unpriced_hours', e->>'unpriced_from', e->>'unpriced_to'), ', ' order by ord) from e),
  'Ari 8.00 2026-02-10 2026-02-10, budi 7.50 2026-02-03 2026-03-02, Citra 12.50 2026-02-02 2026-03-10, Eka 6.00 2026-03-02 2026-03-02, Gita 0.00, Yin 6.00 2026-02-02 2026-02-02, Yin 2.00 2026-02-20 2026-02-20, Zed login 0.00',
  'RED-110 the approved hours without a rate of each person, by hand');
select is((select concat_ws(' ', j->>'unpriced_people', j->>'unpriced_hours') from l), '6 42.00', 'RED-110 and their sum');
select is((select string_agg(name || ' ' || (e->>'unpriced_until'), ', ' order by ord) from e where e->>'unpriced_until' is not null), 'Ari 2026-03-01, budi 2026-03-01, Citra 2026-03-01',
  'RED-115 the day before the first hours with a price after them: a rate for the open hours may not reach further');
select bag_eq($$select coalesce(e->>'worker_id', e->>'profile_id') as who, (e->>'unpriced_hours')::numeric as h, e->>'unpriced_from' as a, e->>'unpriced_to' as z from e where (e->>'unpriced_hours')::numeric > 0$$,
  $$select coalesce(worker_id, profile_id)::text as who, sum(hours) as h, min(work_date)::text as a, max(work_date)::text as z from public.labour_cost_lines() where rate_id is null and source <> 'headcount_day' group by 1$$,
  'RED-111 the same hours as the lines without a rate of labour_cost_lines');
update labour_cost_settings set enabled = false where org_id = '32040000-0000-0000-0000-00000000000a';
select is(public.labour_rate_people(), (select j from l), 'RED-112 the switch does not change the list');
update labour_cost_settings set enabled = true where org_id = '32040000-0000-0000-0000-00000000000a';
select is((select count(*)::int from e where (public.labour_person_rates((e->>'worker_id')::uuid, case when e->>'worker_id' is null then (e->>'profile_id')::uuid end)->'person') - 'email' is distinct from e), 0, 'RED-113 the person read gives the same entry as the list, for everybody');
select is((select count(*)::int from e where e->>'version' is distinct from public.labour_own_rates_version('32040000-0000-0000-0000-00000000000a',
   public.labour_person_keys('32040000-0000-0000-0000-00000000000a', (e->>'worker_id')::uuid, (e->>'profile_id')::uuid))), 0, 'RED-114 the version of the list is the version that the save compares');
-- Two logins without a people row: a3 has approved hours and no rate, a2 has approved hours with the role rate of Finance.
set local session_replication_role = replica;
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('32040000-0000-0000-0000-000000000706', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000a3', '2026-03-02', 'Approved'),
  ('32040000-0000-0000-0000-000000000707', '32040000-0000-0000-0000-00000000000a', '32040000-0000-0000-0000-0000000000a2', '2026-03-02', 'Approved');
insert into timesheet_entries (org_id, timesheet_id, project_id, work_order_id, entry_date, hours)
  select '32040000-0000-0000-0000-00000000000a', t::uuid, '32040000-0000-0000-0000-0000000000d2', '32040000-0000-0000-0000-000000000402', '2026-03-03', 3
    from unnest(array['32040000-0000-0000-0000-000000000706', '32040000-0000-0000-0000-000000000707']) t;
set local session_replication_role = origin;
select is((select string_agg(right(x->>'profile_id', 2) || ' ' || (x->>'unpriced_hours'), ', ' order by x->>'profile_id') from jsonb_array_elements(public.labour_rate_people()->'people') x where x->>'worker_id' is null),
  'a3 3.00, a8 0.00', 'RED-116 a login without a people row is in the list while it has hours without a rate, not when the role rate prices them');
set local session_replication_role = replica;
delete from timesheet_entries where timesheet_id in ('32040000-0000-0000-0000-000000000706', '32040000-0000-0000-0000-000000000707');
delete from timesheets where id in ('32040000-0000-0000-0000-000000000706', '32040000-0000-0000-0000-000000000707');
set local session_replication_role = origin;
select is((select count(distinct e->>'version')::int from e), 3, 'RED-114 two persons with own rates have a version of their own; the others share the one of no rates');

-- ── one person ──────────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.of(p_worker text, p_profile text) returns jsonb language sql as $$ select public.labour_person_rates(pg_temp.id(p_worker), pg_temp.id(p_profile)) $$;
create function pg_temp.rates(j jsonb) returns text language sql as $$
  select string_agg(concat_ws(' ', right(x->>'id', 3), x->>'source', x->>'amount', x->>'effective_from', coalesce(x->>'effective_to', '..'), x->>'priced_hours', x->>'priced_until'), ', ' order by o) from jsonb_array_elements(j->'rates') with ordinality r(x, o) $$;
select is(array(select jsonb_object_keys(pg_temp.of('f01', null)) order by 1) || array(select jsonb_object_keys(pg_temp.of('f01', null)->'rates'->0) order by 1),
  array['changes', 'person', 'rates', 'amount', 'basis', 'class_id', 'day_hours', 'effective_from', 'effective_to', 'id', 'month_hours', 'overtime_multiplier', 'person_id', 'priced_hours', 'priced_until', 'role_key', 'source', 'subject_kind', 'worker_id'], 'RED-120 the keys of the answer and of a rate');
select is(pg_temp.rates(pg_temp.of('f01', null)), '902 own 9000.50 2026-04-01 .. 0.00, 901 own 1000.00 2026-03-01 2026-03-31 14.00 2026-03-03', 'RED-121 own rates, newest first, with the hours they priced: 10 + 4');
select is(pg_temp.rates(pg_temp.of('f02', null)), '904 role 2000.00 2026-03-01 .. 7.00 2026-03-02', 'RED-121 a role rate appears when it priced hours of this person, and counts this person''s hours only');
select is(pg_temp.rates(pg_temp.of('f03', null)), '905 class 500.00 2026-03-01 .. 16.00 2026-03-16', 'RED-121 and so does a class rate');
select is(coalesce(pg_temp.rates(pg_temp.of('f09', null)), 'none'), 'none', 'RED-121 a shared rate that priced nothing of this person does not appear');
select is(pg_temp.rates(pg_temp.of(null, 'a8')), '903 own 173000.00 2026-03-01 .. 8.00 2026-03-02', 'RED-122 a login without a people row');
select is(pg_temp.of(null, 'a5'), pg_temp.of('f02', null), 'RED-122 a login with a people row answers as that person');
select is((pg_temp.of('f02', null)->'person'->>'email') || coalesce(pg_temp.of('f01', null)->'person'->>'email', ' none'), 'red-a5@example.com none', 'RED-122 the email of the login');
select is(pg_temp.rates(pg_temp.of('f06', null)), '906 own 700.00 2026-01-01 .. 6.00 2026-03-02', 'RED-122 a former person can be read, also when not on the list');
select is(pg_temp.ask('a3', 'select public.labour_person_rates(null, null)') || ' ' || pg_temp.ask('a3', format('select public.labour_person_rates(%L, %L)', pg_temp.id('f02'), pg_temp.id('a5'))) || ' '
  || pg_temp.ask('a3', format('select public.labour_person_rates(%L, null)', pg_temp.id('f04'))) || ' ' || pg_temp.ask('a3', format('select public.labour_person_rates(null, %L)', pg_temp.id('b1'))), '22023 22023 LCM_VENDOR_WORKER LCM_NO_PERSON',
  'RED-123 exactly one argument; a vendor''s worker and a login of another organisation are refused');
select is(pg_temp.of('f01', null)->'changes', '[]'::jsonb, 'RED-124 no change yet');
select pg_temp.act_as('a2');
create temp table saved as select public.save_labour_person_rate(jsonb_build_object('worker_id', pg_temp.id('f01'), 'basis', 'hourly', 'amount', '1234', 'class_id', pg_temp.id('e01'), 'effective_from', '2026-05-01'), pg_temp.of('f01', null)->'person'->>'version')->>'version' as version;
select is((select version from saved), pg_temp.of('f01', null)->'person'->>'version', 'RED-124 a save answers with the version of the next read');
select bag_eq($$select x - 'at' from jsonb_array_elements(pg_temp.of('f01', null)->'changes') x$$, $$values
  ('{"actor": "Fin", "kind": "rate_added", "effective_from": "2026-05-01", "effective_to": null}'::jsonb), ('{"actor": "Fin", "kind": "rate_ended", "effective_from": "2026-04-01", "effective_to": "2026-04-30"}')$$,
  'RED-124 both changes of the save, with the person who did it and no amount');
insert into labour_cost_changes (org_id, kind, worker_id, at) select '32040000-0000-0000-0000-00000000000a', 'rate_edited', pg_temp.id('f01'), now() - n * interval '1 day' from generate_series(1, 60) n;
select is((select count(*)::int || ' ' || bool_and(a >= b) from (select x->>'at' as a, lead(x->>'at') over (order by o) as b from jsonb_array_elements(pg_temp.of('f01', null)->'changes') with ordinality c(x, o)) z), '50 true', 'RED-124 the newest 50, newest first');
select is(pg_temp.of('f03', null)->'changes', '[]'::jsonb, 'RED-124 another person has none of them');
select * from finish();
rollback;
