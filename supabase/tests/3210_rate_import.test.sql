-- 3210_rate_import.test.sql — a list of own labour rates is checked and saved by the function of the single save.
-- Migration under test: 3210.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3210: labour_rate_import: drop mut:undo ............................... 'IMP-120 ...' and 'IMP-200 ...'
--   3210: labour_rate_import: drop mut:limit .............................. 'IMP-010 ...'
--   3210: labour_rate_import: drop mut:lock ............................... 'IMP-012 ...'
--   3210: labour_rate_import: drop mut:repeated ........................... 'IMP-103 ...'
--   3210: labour_rate_import: drop mut:change_kind ........................ 'IMP-220 ...'
--   3210: labour_rate_import: report the case of the save for a cut rate ... 'IMP-122 ...'
--   3210: labour_rate_import: call labour_own_rate_apply with null, false ...... 'IMP-132 ...'
--   3210: labour_own_rates_check: always exit at mut:all_days .............. 'IMP-132 ...'
begin;
create extension if not exists pgtap;
select plan(53);

insert into organizations (id, name, default_currency) values
  ('32100000-0000-0000-0000-00000000000a', 'Import Org', 'IDR'), ('32100000-0000-0000-0000-00000000000b', 'Other Org', 'IDR');
insert into auth.users (id, email) select ('32100000-0000-0000-0000-0000000000' || k)::uuid, 'imp-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('32100000-0000-0000-0000-0000000000' || k)::uuid, ('32100000-0000-0000-0000-00000000000' || left(k, 1))::uuid, k, 'imp-' || k || '@example.com', r::user_role, s::profile_status
    from (values ('a1', 'Admin', 'active'), ('a2', 'Finance', 'active'), ('a3', 'Executive', 'active'), ('a4', 'Project Manager', 'active'), ('a5', 'Engineer', 'active'),
                 ('a6', 'Engineer', 'active'), ('a7', 'Engineer', 'active'), ('a8', 'Finance', 'disabled'), ('b1', 'Admin', 'active')) v(k, r, s);
set local session_replication_role = replica;
update organizations set built_in_roles_enabled = true where id = '32100000-0000-0000-0000-00000000000a';
update profiles set built_in_role = 'hr_officer' where id = '32100000-0000-0000-0000-0000000000a6';
update profiles set built_in_role = 'foreman' where id = '32100000-0000-0000-0000-0000000000a7';
set local session_replication_role = origin;
insert into projects (id, org_id, name, status, currency) values ('32100000-0000-0000-0000-0000000000d1', '32100000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('32100000-0000-0000-0000-000000000401', '32100000-0000-0000-0000-00000000000a', '32100000-0000-0000-0000-0000000000d1', 'I1', 'One', 'Issued', 1, 'exclusive', 0, 'IDR');
insert into crews (id, org_id, code, name) values ('32100000-0000-0000-0000-000000000c01', '32100000-0000-0000-0000-00000000000a', 'IA', 'A');
insert into labour_cost_classes (id, org_id, code, name, archived_at) values
  ('32100000-0000-0000-0000-000000000e01', '32100000-0000-0000-0000-00000000000a', 'hand', 'Helper', null),
  ('32100000-0000-0000-0000-000000000e02', '32100000-0000-0000-0000-00000000000a', 'lead', 'Team Lead', null),
  ('32100000-0000-0000-0000-000000000e03', '32100000-0000-0000-0000-00000000000a', 'old', 'Old', now()),
  ('32100000-0000-0000-0000-000000000e04', '32100000-0000-0000-0000-00000000000a', 'twin_a', 'Twin', null),
  ('32100000-0000-0000-0000-000000000e05', '32100000-0000-0000-0000-00000000000a', 'twin_b', 'Twin', null),
  ('32100000-0000-0000-0000-000000000e0b', '32100000-0000-0000-0000-00000000000b', 'foreign', 'Foreign', null);
-- K-1 to K-5 and H-1 to H-5 are pairs: K is imported, H is saved by hand. K-9 has no class. L-1 signs in (a5).
insert into people (org_id, kind, code, name, profile_id, archived_at)
  select '32100000-0000-0000-0000-00000000000a', k, c, n, p::uuid, a from (values
    ('own', 'K-1', 'Kay One', null, null::timestamptz), ('own', 'K-2', 'Kay Two', null, null), ('own', 'K-3', 'Kay Three', null, null), ('own', 'K-4', 'Kay Four', null, null),
    ('own', 'H-1', 'Hand One', null, null), ('own', 'H-2', 'Hand Two', null, null), ('own', 'H-3', 'Hand Three', null, null), ('own', 'H-4', 'Hand Four', null, null),
    ('own', 'K-9', 'Kay Nine', null, null), ('own', 'L-1', 'Login', '32100000-0000-0000-0000-0000000000a5', null),
    ('own', 'S-1', 'Settled', null, null), ('own', 'S-2', 'Settled Two', null, null), ('own', 'F-1', 'Former', null, now()), ('vendor', 'V-1', 'Vendor hand', null, null)) v(k, c, n, p, a);
insert into people (org_id, kind, code, name) values ('32100000-0000-0000-0000-00000000000b', 'own', 'B-1', 'Other');
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from)
  select org_id, id, '32100000-0000-0000-0000-000000000e01', '2026-01-01' from people where org_id = '32100000-0000-0000-0000-00000000000a' and kind = 'own' and code ~ '^[KHS]-[1-8]$';
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from)
  select org_id, id, '32100000-0000-0000-0000-000000000e02', '2026-07-01' from people where code = 'K-3' and org_id = '32100000-0000-0000-0000-00000000000a';
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from) values
  ('32100000-0000-0000-0000-00000000000a', 'class', null, '32100000-0000-0000-0000-000000000e01', 'hourly', 500, '2026-02-01'),
  ('32100000-0000-0000-0000-00000000000a', 'role', 'Engineer', '32100000-0000-0000-0000-000000000e01', 'hourly', 2000, '2026-03-01');

create function pg_temp.act_as(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '32100000-0000-0000-0000-0000000000' || p_k, 'role', 'authenticated')::text, true) $$;
create function pg_temp.w(p_code text) returns uuid language sql as $$ select id from public.people where code = p_code and org_id = '32100000-0000-0000-0000-00000000000a' $$;
-- One row of a file. p_more sets or replaces cells.
create function pg_temp.r(p_n int, p_code text, p_start text, p_amount text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('n', p_n, 'code', p_code, 'basis', 'hourly', 'amount', p_amount, 'start', p_start, 'class', null, 'overtime', null, 'day_hours', null, 'month_hours', null) || p_more $$;
create function pg_temp.imp(p_save boolean, variadic p jsonb[]) returns jsonb language sql as $$ select public.labour_rate_import(to_jsonb(p), p_save) $$;
-- "row case reason detail" for each row of an answer.
create function pg_temp.short(p jsonb) returns text language sql as $$
  select string_agg(concat_ws(' ', x->>'n', x->>'case', x->>'reason', nullif(x->>'detail', '{}')), ', ' order by o) from jsonb_array_elements(p->'rows') with ordinality v(x, o) $$;
create function pg_temp.undo(variadic p jsonb[]) returns text language sql as $$ select pg_temp.short(public.labour_rate_import(to_jsonb(p), false)) $$;
create function pg_temp.reason(p jsonb) returns text language sql as $$ select public.labour_rate_import(jsonb_build_array(p), false)->'rows'->0->>'reason' $$;
create function pg_temp.rates(p_code text) returns text language sql as $$
  select string_agg(r.amount::int || '@' || to_char(r.effective_from, 'MM-DD') || '..' || coalesce(to_char(r.effective_to, 'MM-DD'), ''), ' ' order by r.effective_from)
    from public.labour_cost_rates r where r.archived_at is null and r.worker_id = pg_temp.w(p_code) $$;
create function pg_temp.att(p_code text, p_date date) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, approved_at)
    values ('32100000-0000-0000-0000-00000000000a', pg_temp.w(p_code), '32100000-0000-0000-0000-000000000401', '32100000-0000-0000-0000-0000000000d1', '32100000-0000-0000-0000-000000000c01', p_date, 'present', 8, 'roster_tick', now());
  set local session_replication_role = origin;
end $$;
-- The content of every table of the database, as one line for each table. The scheduler writes its own log at any time.
create function pg_temp.everything() returns table(tbl text, content text) language plpgsql as $$
begin
  for tbl in select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where c.relkind = 'r' and n.nspname !~ '^(pg_|information_schema|cron$)' and has_table_privilege(c.oid, 'select') loop
    execute format('select md5(coalesce(string_agg(x, '','' order by x), '''')) from (select t.xmin || t::text as x from %s t) s', tbl) into content;
    return next;
  end loop;
end $$;

-- ── who may import, and what a call may hold ────────────────────────────────────────────────────────────────
set local role anon;
select throws_ok($$select public.labour_rate_import('[]', false)$$, '42501', null, 'IMP-001 a visitor cannot call the import');
reset role;
create function pg_temp.who(p_k text, p_save boolean) returns text language plpgsql as $$
declare t text;
begin
  perform pg_temp.act_as(p_k); set local role authenticated;
  t := public.labour_rate_import('[{"n": 1, "code": "K-1", "basis": "hourly", "amount": "1", "start": "2031-01-01"}]', p_save)->'rows'->0->>'case';
  reset role; raise exception 'undo';
exception when others then reset role; return case when sqlerrm = 'undo' then t when sqlerrm like 'LIGHT_ACCOUNT%' then 'light' else sqlstate end;
end $$;
select is((select string_agg(k || ' ' || pg_temp.who(k, s), ', ' order by k) from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'b1']) k),
  'a1 new, a2 new, a3 42501, a4 42501, a5 42501, a6 42501, a7 light, a8 42501, b1 refused',
  'IMP-002 Admin and Finance import; Executive, Project Manager, Engineer, HR, a light account and a disabled account do not; another organisation finds no person. Save: ' || s)
  from unnest(array[false, true]) s;
select is((select count(*)::int from pg_proc p, unnest(array['anon', 'authenticated']) r where p.pronamespace = 'public'::regnamespace
   and p.proname in ('labour_last_approved_day', 'labour_may_be_settled', 'labour_settled_lines', 'labour_settled_changes', 'labour_settled_changed', 'labour_own_rate_put', 'labour_own_rate_apply', 'labour_own_rates_check')
   and has_function_privilege(r, p.oid, 'execute')), 0, 'IMP-003 no client role can call the internal functions');
select pg_temp.act_as('a2');
select throws_ok($$select public.labour_rate_import((select jsonb_agg(pg_temp.r(i, 'K-1', '2026-03-01', '1')) from generate_series(1, 501) i), false)$$, '22023', 'an import holds at most 500 rows', 'IMP-010 501 rows are refused');
select is((select jsonb_array_length(public.labour_rate_import((select jsonb_agg(pg_temp.r(i, 'none', '2026-03-01', '1')) from generate_series(1, 500) i), false)->'rows')), 500, 'IMP-010 500 rows are read');
select is((select string_agg(mode, ',') from pg_locks where relation = 'public.labour_cost_rates'::regclass and pid = pg_backend_pid() and mode = 'ShareRowExclusiveLock'), 'ShareRowExclusiveLock', 'IMP-012 an import holds the table lock of the single save from its start: no row above was saved');
select throws_ok(format('select public.labour_rate_import(%L, false)', p), '22023', 'rows must be a JSON array of objects with a row number n', 'IMP-011 not a list of rows: ' || p) from unnest(array['{}', '[1]', 'null', '[{"code": "K-1"}]']) p;
select throws_ok($$select public.labour_rate_import('[]', null)$$, '22023', null, 'IMP-011 the call says whether it saves');
select is(public.labour_rate_import('[]', true), '{"rows": []}', 'IMP-011 no rows give no outcomes');

-- ── each refusal ────────────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(pg_temp.reason(pg_temp.r(1, c, '2026-03-01', '1')), ' ') from unnest(array['K-77', 'F-1', 'B-1', '', null]) c),
  'unknown_person unknown_person unknown_person unknown_person unknown_person', 'IMP-101 an unknown code, a former person, a person of another organisation and no code');
select is(pg_temp.imp(false, pg_temp.r(4, 'V-1', '2026-03-01', '1'))->'rows'->0,
  '{"n": 4, "case": "refused", "reason": "vendor_worker", "detail": {}, "person": "Vendor hand", "code": "V-1", "class": null, "used": [], "ended": null, "replaces": null}', 'IMP-102 a vendor''s worker, with every key of the answer');
select is(pg_temp.undo(pg_temp.r(5, 'K-1', '2026-03-01', '1'), pg_temp.r(6, 'K-1', '2026-03-02', '2'), pg_temp.r(7, 'k-1 ', '2026-03-01', '3')),
  '5 refused repeated_row {"other": "7"}, 6 new, 7 refused repeated_row {"other": "5"}', 'IMP-103 the same person and start twice: both are refused and name each other');
select is((select string_agg(coalesce(pg_temp.reason(pg_temp.r(1, 'K-1', '2026-03-01', '1') || c), 'ok'), ' ' order by o) from jsonb_array_elements('[{"basis": "weekly"}, {"basis": null}, {"basis": "daily"}]') with ordinality v(c, o)),
  'unknown_basis unknown_basis ok', 'IMP-104 a basis is hourly, daily or monthly');
select is((select string_agg(coalesce(pg_temp.reason(pg_temp.r(1, 'K-1', '2026-03-01', a)), 'ok'), ' ' order by o) from unnest(array['0', '-5', '1.005', '12,5', 'abc', '1e5', 'NaN', '1000000000000', '', null, '999999999999.99', '0.01']) with ordinality v(a, o)),
  'bad_amount bad_amount bad_amount bad_amount bad_amount bad_amount bad_amount bad_amount bad_amount bad_amount ok ok', 'IMP-105 an amount is above 0, below 10^12 and has at most 2 decimals');
select is((select string_agg(coalesce(pg_temp.reason(pg_temp.r(1, 'K-1', d, '1')), 'ok'), ' ' order by o) from unnest(array['2026-02-30', '01/03/2026', 'today', 'infinity', '', null, '2028-02-29']) with ordinality v(d, o)),
  'bad_start bad_start bad_start bad_start bad_start bad_start ok', 'IMP-106 a start is a real date, year first');
select is(pg_temp.reason(pg_temp.r(1, 'K-9', '2026-03-01', '1')) || ' ' || pg_temp.reason(pg_temp.r(1, 'K-1', '2025-12-31', '1')), 'class_missing class_missing', 'IMP-107 no class in the row and none held on the start date');
select is((select string_agg(coalesce(pg_temp.reason(pg_temp.r(1, 'K-9', '2026-03-01', '1', jsonb_build_object('class', c))), 'ok'), ' ' order by o) from unnest(array['nobody', 'Old', 'Foreign', 'Twin', 'TWIN_A', 'hELPER', ' team lead ', 'LEAD']) with ordinality v(c, o)),
  'class_unknown class_unknown class_unknown class_unknown ok ok ok ok', 'IMP-108 a class is a name or a code in any case: not an archived one, one of another organisation or a name that two classes have');
select is((select string_agg(coalesce(pg_temp.reason(pg_temp.r(1, 'K-1', '2026-03-01', '1', jsonb_build_object(f, x))), 'ok'), ' ' order by o)
   from (values (1, 'overtime', '0.99'), (2, 'overtime', '5.01'), (3, 'overtime', 'x'), (4, 'overtime', '1'), (5, 'overtime', '5'), (6, 'day_hours', '0.5'), (7, 'day_hours', '24.5'), (8, 'day_hours', '24'),
                (9, 'month_hours', '0'), (10, 'month_hours', '745'), (11, 'month_hours', '744')) v(o, f, x)),
  'bad_overtime bad_overtime bad_overtime ok ok bad_day_hours bad_day_hours ok bad_month_hours bad_month_hours ok', 'IMP-109 overtime 1 to 5, a day 1 to 24 hours, a month 1 to 744 hours');

-- ── the start-date table ────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.imp(true, pg_temp.r(17, 'K-1', '2026-03-01', '100'))->'rows'->0,
  '{"n": 17, "case": "new", "reason": null, "detail": {}, "person": "Kay One", "code": "K-1", "class": "Helper", "used": ["class", "overtime", "day_hours", "month_hours"], "ended": null, "replaces": {"source": "class", "name": "Helper"}}',
  'IMP-120 a first rate replaces the class rate, and the empty cells take the standard');
select is((select (r.basis, r.amount, c.code, r.overtime_multiplier, r.day_hours, r.month_hours, r.effective_from, r.effective_to)::text from labour_cost_rates r join labour_cost_classes c on c.id = r.class_id where r.worker_id = pg_temp.w('K-1')),
  '(hourly,100.00,hand,1.00,8.00,173.00,2026-03-01,)', 'IMP-120 stored with overtime 1, a day of 8 and a month of 173 hours');
select is(x->>'case' || ' ' || (x->'used')::text || ' ' || (x->'replaces')::text || ' ' || (x->>'class'), 'new [] null Team Lead', 'IMP-121 before the class rate starts nothing is replaced; given cells are used')
  from (select pg_temp.imp(false, pg_temp.r(1, 'K-2', '2026-01-15', '100', '{"class": "lead", "overtime": "1.5", "day_hours": "7", "month_hours": "160"}'))->'rows'->0 as x) z;
select is(x->>'case' || ' ' || (x->'ended')::text || ' ' || (x->'replaces')::text || ' | ' || pg_temp.rates('K-1'), 'changed {"on": "2026-05-31", "basis": "hourly", "amount": "100.00"} null | 100@03-01..05-31 200@06-01..', 'IMP-122 a later start ends the current rate the day before')
  from (select pg_temp.imp(true, pg_temp.r(1, 'K-1', '2026-06-01', '200'))->'rows'->0 as x) z;
select is(pg_temp.short(pg_temp.imp(true, pg_temp.r(1, 'K-1', '2026-01-01', '50'))) || ' | ' || pg_temp.rates('K-1'), '1 new | 50@01-01..02-28 100@03-01..05-31 200@06-01..', 'IMP-123 an earlier start ends the day before the next rate');
select is(pg_temp.short(pg_temp.imp(true, pg_temp.r(1, 'K-1', '2026-04-01', '150'))) || ' | ' || pg_temp.rates('K-1'), '1 changed | 50@01-01..02-28 100@03-01..03-31 150@04-01..05-31 200@06-01..', 'IMP-124 a start between two rates does both');
select is(x->>'case' || ' ' || (x->'ended')::text || ' | ' || pg_temp.rates('K-1'), 'changed null | 50@01-01..02-28 100@03-01..03-31 160@04-01..05-31 200@06-01..', 'IMP-125 the same start with another amount replaces the rate; no rate ends')
  from (select pg_temp.imp(true, pg_temp.r(1, 'K-1', '2026-04-01', '160'))->'rows'->0 as x) z;
select is(pg_temp.imp(false, pg_temp.r(1, 'L-1', '2026-04-01', '1', '{"class": "Helper"}'))->'rows'->0->'replaces', '{"source": "role", "name": "Engineer"}', 'IMP-126 the rate of a person who signs in replaces the role rate');
select is(x->>'class' || ' ' || (select string_agg(class_id::text, ' ' order by effective_from) from labour_class_assignments where worker_id = pg_temp.w('K-3')), 'Helper 32100000-0000-0000-0000-000000000e01 32100000-0000-0000-0000-000000000e02',
  'IMP-127 an empty class is the one held on the start date, and the assigned classes stay') from (select pg_temp.imp(false, pg_temp.r(1, 'K-3', '2026-06-30', '1'))->'rows'->0 as x) z;
select is(pg_temp.imp(false, pg_temp.r(1, 'K-3', '2026-07-01', '1'))->'rows'->0->>'class', 'Team Lead', 'IMP-127 another start date, another class');

-- ── settled hours: 8 hours on 2 and 10 March ────────────────────────────────────────────────────────────────
select pg_temp.att('S-1', '2026-03-02'), pg_temp.att('S-1', '2026-03-10');
select is(pg_temp.undo(pg_temp.r(1, 'S-1', '2026-03-01', '600')), '1 refused settled_hours {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}', 'IMP-130 the class rate has priced 2 and 10 March: the row names the last priced day and the first allowed start');
select is(pg_temp.undo(pg_temp.r(1, 'S-1', '2026-03-10', '600'), pg_temp.r(2, 'S-1', '2026-03-11', '600')), '1 refused settled_hours {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}, 2 new', 'IMP-130 the first allowed start is allowed');
select is(pg_temp.undo(pg_temp.r(1, 'S-1', '2026-03-01', '500')), '1 new', 'IMP-131 the same price over settled hours is allowed');

insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from, effective_to) values
  ('32100000-0000-0000-0000-00000000000a', 'person', pg_temp.w('S-2'), '32100000-0000-0000-0000-000000000e01', 'hourly', 600, '2026-03-01', '2026-03-05');
select pg_temp.att('S-2', '2026-03-02'), pg_temp.att('S-2', '2026-03-10');
select is(pg_temp.undo(pg_temp.r(1, 'S-2', '2026-03-01', '500')), '1 refused settled_hours {"priced_until": "2026-03-02", "first_allowed": "2026-03-03"}', 'IMP-132 10 March keeps its 500, but 2 March had 600: the last day that changes counts');
select is(pg_temp.undo(pg_temp.r(1, 'S-2', '2026-03-03', '500'), pg_temp.r(2, 'S-2', '2026-02-01', '600')), '1 changed, 2 new', 'IMP-133 row 1 touches no day with another price; row 2 ends on 28 February, before the first hours');

-- ── a preview leaves nothing ────────────────────────────────────────────────────────────────────────────────
create temp table was as select * from pg_temp.everything();
create temp table outcome as select public.labour_rate_import(f.rows, false) as preview, null::jsonb as saved, f.rows from (select jsonb_build_array(
  pg_temp.r(2, 'K-2', '2026-03-01', '71234567'), pg_temp.r(3, 'K-2', '2026-05-01', '71234568', '{"basis": "daily", "class": "lead", "overtime": "1.5", "day_hours": "7"}'),
  pg_temp.r(4, 'S-1', '2026-03-05', '71234569'), pg_temp.r(5, 'K-3', '2026-08-01', '71234570', '{"basis": "monthly", "month_hours": "160"}'), pg_temp.r(6, 'K-1', '2026-04-01', '71234571'),
  pg_temp.r(7, 'K-4', '2026-05-01', '71234572'), pg_temp.r(8, 'K-4', '2026-03-01', '71234573', '{"overtime": "1.255"}')) as rows) f;
select is((select count(*)::int from was where tbl in ('public.labour_cost_rates', 'public.labour_cost_changes', 'public.audit_events', 'public.notifications')), 4, 'IMP-200 control: the rates, the change records, the audit rows and the notifications are compared');
select is((select string_agg(coalesce(w.tbl, '?'), ', ') from was w join pg_temp.everything() e using (tbl) where e.content <> w.content), null, 'IMP-200 a preview changes no row of any table');
select is((select pg_temp.short(preview) from outcome),
  '2 new, 3 changed, 4 refused settled_hours {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}, 5 new, 6 changed, 7 new, 8 new',
  'IMP-201 a later row knows the earlier ones, and a refused row stops no other');
select is((select preview->'rows'->1->'ended' from outcome), '{"on": "2026-04-30", "basis": "hourly", "amount": "71234567.00"}', 'IMP-201 row 3 ends the rate of row 2');

-- ── the save ────────────────────────────────────────────────────────────────────────────────────────────────
delete from labour_cost_changes;
update outcome set saved = public.labour_rate_import(rows, true);
select is((select saved from outcome), (select preview from outcome), 'IMP-210 the save answers what the preview answered');
select is(pg_temp.rates('K-2') || ' | ' || pg_temp.rates('K-3') || ' | ' || coalesce(pg_temp.rates('S-1'), 'none') || ' | ' || pg_temp.rates('K-4'),
  '71234567@03-01..04-30 71234568@05-01.. | 71234570@08-01.. | none | 71234573@03-01..04-30 71234572@05-01..', 'IMP-210 the good rows are saved and the refused row is not');
select is((select string_agg(k || ' ' || c, ', ' order by k) from (select kind as k, count(*) as c from labour_cost_changes group by kind) s), 'rate_ended 1, rate_imported 6', 'IMP-220 each saved rate writes one change of kind rate_imported; the rate that ends has its own');
select is((select (c.actor_id, c.worker_id, c.detail - 'class_id')::text from labour_cost_changes c where c.kind = 'rate_imported' and c.worker_id = pg_temp.w('K-3')),
  (select ('32100000-0000-0000-0000-0000000000a2'::uuid, pg_temp.w('K-3'), '{"basis": "monthly", "effective_from": "2026-08-01", "effective_to": null}'::jsonb)::text), 'IMP-220 it names who, whom and when');
create temp table n as select count(*) as n from labour_cost_changes;
create temp table xmins as select id, xmin::text as was from labour_cost_rates;
select is(pg_temp.short(public.labour_rate_import(rows, true)), '2 unchanged, 3 unchanged, 4 refused settled_hours {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}, 5 unchanged, 6 unchanged, 7 unchanged, 8 unchanged', 'IMP-230 a second run is unchanged') from outcome;
select is((select count(*) from labour_cost_changes) - (select n from n) + (select count(*) from labour_cost_rates r left join xmins x using (id) where r.xmin::text is distinct from x.was), 0::bigint, 'IMP-230 and writes nothing');

-- ── an import equals the same rates typed by hand ───────────────────────────────────────────────────────────
select pg_temp.imp(true, pg_temp.r(1, 'K-3', '2026-03-01', '300', '{"class": "Helper"}'), pg_temp.r(2, 'K-3', '2026-05-01', '310.50', '{"class": "lead", "basis": "daily", "overtime": "1.255", "day_hours": "7.5"}'),
  pg_temp.r(3, 'K-3', '2026-02-01', '290', '{"class": "Helper"}'), pg_temp.r(4, 'K-3', '2026-08-01', '320', '{"class": "hand", "basis": "monthly", "month_hours": "150"}'));
create function pg_temp.hand(p_start text, p_amount text, p_basis text, p_class text, p_more jsonb default '{}') returns void language sql as $$
  select public.save_labour_person_rate(jsonb_build_object('worker_id', pg_temp.w('H-3'), 'basis', p_basis, 'amount', p_amount, 'class_id', '32100000-0000-0000-0000-000000000' || p_class, 'effective_from', p_start) || p_more,
    public.labour_own_rates_version('32100000-0000-0000-0000-00000000000a', array[pg_temp.w('H-3')])) $$;
select pg_temp.hand('2026-08-01', '71234570', 'monthly', 'e02', '{"month_hours": "160"}');
select pg_temp.hand('2026-03-01', '300', 'hourly', 'e01');
select pg_temp.hand('2026-05-01', '310.50', 'daily', 'e02', '{"overtime_multiplier": "1.255", "day_hours": "7.5"}');
select pg_temp.hand('2026-02-01', '290', 'hourly', 'e01');
select pg_temp.hand('2026-08-01', '320', 'monthly', 'e01', '{"month_hours": "150"}');
create function pg_temp.stored(p_code text) returns jsonb language sql as $$
  select jsonb_agg(to_jsonb(r) - array['id', 'worker_id', 'created_at'] order by r.effective_from) from public.labour_cost_rates r where r.worker_id = pg_temp.w(p_code) $$;
select is(jsonb_array_length(pg_temp.stored('K-3')), 4, 'IMP-240 control: four rates were imported');
select is(pg_temp.stored('K-3'), pg_temp.stored('H-3'), 'IMP-240 every stored column is the same as when the rates are saved one by one');

-- ── no amount outside the rates ─────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from (select to_jsonb(c)::text as t from labour_cost_changes c union all select to_jsonb(a)::text from audit_events a union all select to_jsonb(n)::text from notifications n) s where t ~ '712345|310\.5'), 0, 'IMP-250 no change record, audit row or notification holds an amount');
select is((select count(*)::int from outcome, jsonb_array_elements(preview->'rows') x where ((x - 'ended')::text) ~ '712345'), 0, 'IMP-250 nor does an outcome, except the rate that ends');
create function pg_temp.said(p jsonb) returns text language plpgsql as $$
declare m text; d text; h text; c text;
begin return public.labour_rate_import(p, true)::text;
exception when others then get stacked diagnostics m = message_text, d = pg_exception_detail, h = pg_exception_hint, c = pg_exception_context; return 'ERROR ' || concat_ws(' ', m, d, h, c); end $$;
select is((select count(*)::int from (select pg_temp.said(jsonb_build_array(pg_temp.r(1, 'S-1', '2026-03-05', '71234599') || c)) as t from jsonb_array_elements('[{}, {"amount": "71234599.999"}, {"amount": "-71234599"}, {"amount": "71234599x"}, {"basis": "x"}, {"start": "x"}, {"class": "x"}, {"overtime": "9"}]') c
   union all select pg_temp.said('[{"amount": "71234599"}, 5]')) s where t like '%712345%'), 0, 'IMP-250 nor does a refused row or an error');

-- A rate that stays on the login of a person counts as their own rate. Cutting it changes the hours after the next own rate too.
reset role;
set local session_replication_role = replica;
insert into labour_cost_rates (org_id, subject_kind, person_id, worker_id, class_id, basis, amount, effective_from, effective_to) values
  ('32100000-0000-0000-0000-00000000000a', 'person', '32100000-0000-0000-0000-0000000000a5', null, '32100000-0000-0000-0000-000000000e01', 'hourly', 900, '2026-01-01', null),
  ('32100000-0000-0000-0000-00000000000a', 'person', null, pg_temp.w('L-1'), '32100000-0000-0000-0000-000000000e01', 'hourly', 950, '2026-06-01', '2026-06-30');
set local session_replication_role = origin;
select pg_temp.att('L-1', '2026-07-05');
select pg_temp.act_as('a2');
select is(pg_temp.undo(pg_temp.r(1, 'L-1', '2026-03-01', '900', '{"class": "Helper"}')), '1 refused settled_hours {"priced_until": "2026-07-05", "first_allowed": "2026-07-06"}', 'IMP-134 the day after the June rate has its price from the rate of the login');
select * from finish();
rollback;
