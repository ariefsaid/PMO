-- 3203_labour_own_rate_writers.test.sql — one function applies an own labour rate, decides its case and keeps settled hours.
-- Migration under test: 3203.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3203: labour_own_rate_put: drop `v_next - 1` from v_to ................ 'WRT-102 ...'
--   3203: labour_own_rate_put: write without the unchanged test ........... 'WRT-104 ...'
--   3203: labour_settled_lines: drop `where l.rate_id is not null` ........ 'WRT-110 ...'
--   3203: labour_own_rate_put: drop the test that sets v_last to null ...... 'WRT-119 ...'
--   3203: labour_settled_changed: compare the amount only .................. 'WRT-115 ...'
--   3203: save_labour_person_rate: drop the version test (mut:version) ..... 'WRT-140 ...'
--   3203: save_labour_class_assignment: drop mut:vendor_class .............. 'WRT-131 ...'
begin;
create extension if not exists pgtap;
select plan(70);

insert into organizations (id, name, default_currency) values
  ('32030000-0000-0000-0000-00000000000a', 'Writer Org', 'IDR'), ('32030000-0000-0000-0000-00000000000b', 'Other Org', 'IDR');
insert into auth.users (id, email) select ('32030000-0000-0000-0000-0000000000' || k)::uuid, 'wrt-' || k || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('32030000-0000-0000-0000-0000000000' || k)::uuid, ('32030000-0000-0000-0000-00000000000' || left(k, 1))::uuid, k, 'wrt-' || k || '@example.com', r::user_role, 'active'
    from (values ('a1', 'Admin'), ('a2', 'Finance'), ('a3', 'Executive'), ('a4', 'Project Manager'), ('a5', 'Engineer'), ('a6', 'Engineer'), ('a7', 'Engineer'),
                 ('a8', 'Engineer'), ('a9', 'Engineer'), ('b1', 'Admin')) v(k, r);
set local session_replication_role = replica;
update organizations set built_in_roles_enabled = true where id = '32030000-0000-0000-0000-00000000000a';
update profiles set built_in_role = 'hr_officer' where id = '32030000-0000-0000-0000-0000000000a6';
update profiles set built_in_role = 'foreman' where id = '32030000-0000-0000-0000-0000000000a7';
set local session_replication_role = origin;
insert into projects (id, org_id, name, status, currency) values
  ('32030000-0000-0000-0000-0000000000d1', '32030000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR'),
  ('32030000-0000-0000-0000-0000000000d2', '32030000-0000-0000-0000-00000000000a', 'Two', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('32030000-0000-0000-0000-000000000401', '32030000-0000-0000-0000-00000000000a', '32030000-0000-0000-0000-0000000000d1', 'R1', 'One', 'Issued', 1, 'exclusive', 0, 'IDR'),
  ('32030000-0000-0000-0000-000000000402', '32030000-0000-0000-0000-00000000000a', '32030000-0000-0000-0000-0000000000d2', 'R2', 'Two', 'Issued', 1, 'exclusive', 0, 'IDR');
insert into crews (id, org_id, code, name) values ('32030000-0000-0000-0000-000000000c01', '32030000-0000-0000-0000-00000000000a', 'RA', 'A');
insert into labour_cost_classes (id, org_id, code, name) values
  ('32030000-0000-0000-0000-000000000e01', '32030000-0000-0000-0000-00000000000a', 'hand', 'Helper'), ('32030000-0000-0000-0000-000000000e02', '32030000-0000-0000-0000-00000000000a', 'lead', 'Lead'),
  ('32030000-0000-0000-0000-000000000e0b', '32030000-0000-0000-0000-00000000000b', 'hand', 'Helper');
insert into labour_cost_settings (org_id, enabled) values ('32030000-0000-0000-0000-00000000000a', false);
-- f01 site hand · f02 with login a5 · f03 left · f04 vendor's worker · f05 class priced · f06 no hours · a8, a9 logins without a people row
insert into people (id, org_id, kind, code, name, profile_id, archived_at) values
  ('32030000-0000-0000-0000-000000000f01', '32030000-0000-0000-0000-00000000000a', 'own', 'R-1', 'Hand', null, null),
  ('32030000-0000-0000-0000-000000000f02', '32030000-0000-0000-0000-00000000000a', 'own', 'R-2', 'Login', '32030000-0000-0000-0000-0000000000a5', null),
  ('32030000-0000-0000-0000-000000000f03', '32030000-0000-0000-0000-00000000000a', 'own', 'R-3', 'Left', null, now()),
  ('32030000-0000-0000-0000-000000000f04', '32030000-0000-0000-0000-00000000000a', 'vendor', 'R-4', 'Vendor hand', null, null),
  ('32030000-0000-0000-0000-000000000f05', '32030000-0000-0000-0000-00000000000a', 'own', 'R-5', 'Class', null, null),
  ('32030000-0000-0000-0000-000000000f06', '32030000-0000-0000-0000-00000000000a', 'own', 'R-6', 'Free', null, null),
  ('32030000-0000-0000-0000-000000000f0b', '32030000-0000-0000-0000-00000000000b', 'own', 'R-B', 'Other', null, null);

create function pg_temp.act_as(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '32030000-0000-0000-0000-0000000000' || p_k, 'role', 'authenticated')::text, true) $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('32030000-0000-0000-0000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.r(p_worker text, p_from text, p_amount text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(case when left(p_worker, 1) = 'f' then 'worker_id' else 'person_id' end, pg_temp.id(p_worker), 'basis', 'hourly', 'amount', p_amount,
                            'class_id', pg_temp.id('e01'), 'effective_from', p_from) || p_more $$;
create function pg_temp.save(p jsonb) returns jsonb language sql as $$
  select public.save_labour_person_rate(p, public.labour_own_rates_version('32030000-0000-0000-0000-00000000000a',
    public.labour_person_keys('32030000-0000-0000-0000-00000000000a', (p->>'worker_id')::uuid, (p->>'person_id')::uuid))) $$;
-- The case, the end of the rate before it, or the refusal with its figures.
create function pg_temp.try(p jsonb) returns text language plpgsql as $$
declare x jsonb; d text; m text;
begin
  x := pg_temp.save(p); return concat_ws(' ', x->>'case', x->>'ended_on');
exception when others then
  get stacked diagnostics d = pg_exception_detail, m = message_text;
  return sqlstate || ' ' || split_part(m, ':', 1) || ' ' || d;
end $$;
create function pg_temp.undo(p jsonb) returns text language plpgsql as $$
declare t text; begin begin t := pg_temp.try(p); raise exception 'undo'; exception when raise_exception then return t; end; end $$;
create function pg_temp.rates(p_worker text) returns text language sql as $$
  select string_agg(r.amount::int || '@' || to_char(r.effective_from, 'MM-DD') || '..' || coalesce(to_char(r.effective_to, 'MM-DD'), ''), ' ' order by r.effective_from)
    from public.labour_cost_rates r where r.archived_at is null and coalesce(r.worker_id, r.person_id) = pg_temp.id(p_worker) $$;
create function pg_temp.att(p_worker text, p_wo int, p_date date, p_hours numeric) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, approved_at)
    values ('32030000-0000-0000-0000-00000000000a', pg_temp.id(p_worker), pg_temp.id('40' || p_wo), pg_temp.id('d' || p_wo), pg_temp.id('c01'), p_date, 'present', p_hours, 'roster_tick', now());
  set local session_replication_role = origin;
end $$;
create function pg_temp.sheet(p_login text, p_wo int, p_date date, p_hours numeric) returns void language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  set local session_replication_role = replica;
  insert into timesheets (id, org_id, user_id, week_start_date, status) values (v, '32030000-0000-0000-0000-00000000000a', pg_temp.id(p_login), p_date, 'Approved');
  insert into timesheet_entries (org_id, timesheet_id, project_id, work_order_id, entry_date, hours)
    values ('32030000-0000-0000-0000-00000000000a', v, pg_temp.id('d' || p_wo), pg_temp.id('40' || p_wo), p_date, p_hours);
  set local session_replication_role = origin;
end $$;
create function pg_temp.money(p_worker text) returns text language sql as $$
  select string_agg(l.amount::text, ' ' order by l.work_date, l.source) from public.labour_cost_lines(p_workers => array[pg_temp.id(p_worker)], p_lock_org => '32030000-0000-0000-0000-00000000000a') l $$;

-- ── who may write ───────────────────────────────────────────────────────────────────────────────────────────
set local role anon;
select throws_ok($$select public.save_labour_person_rate('{}', '')$$, '42501', null, 'WRT-001 a visitor cannot call the save');
reset role;
create function pg_temp.who(p_k text) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(p_k); set local role authenticated;
  perform public.save_labour_person_rate(jsonb_build_object('worker_id', '32030000-0000-0000-0000-000000000f06', 'basis', 'hourly', 'amount', '1', 'class_id', '32030000-0000-0000-0000-000000000e01', 'effective_from', '2030-01-01'), 'x');
  reset role; return 'saved';
exception when others then reset role; return case when sqlerrm like 'LIGHT_ACCOUNT%' then 'light' when sqlerrm like 'LCM\_%' then split_part(sqlerrm, ':', 1) else sqlstate end;
end $$;
select is((select string_agg(k || ' ' || pg_temp.who(k), ', ' order by k) from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'b1']) k),
  'a1 LCM_RATES_CHANGED, a2 LCM_RATES_CHANGED, a3 42501, a4 42501, a5 42501, a6 42501, a7 light, b1 LCM_NO_PERSON',
  'WRT-002 Admin and Finance pass the gate; Executive, Project Manager, Engineer, HR and a light account do not; another organisation finds no person');
select is((select count(*)::int from pg_proc p, unnest(array['anon', 'authenticated']) r where p.pronamespace = 'public'::regnamespace
   and p.proname in ('labour_person_keys', 'labour_own_person', 'labour_rate_observed', 'labour_own_rates_version', 'labour_rate_input', 'labour_settled_lines', 'labour_settled_changed',
                     'labour_refuse_settled', 'labour_own_rate_put', 'labour_own_rate_apply', 'labour_own_rate_close') and has_function_privilege(r, p.oid, 'execute')), 0,
  'WRT-003 no client role can call the internal functions');
select pg_temp.act_as('a2');

-- ── the case table, without hours ───────────────────────────────────────────────────────────────────────────
select is(pg_temp.try(pg_temp.r('f06', '2026-03-01', '100')) || ' | ' || pg_temp.rates('f06'), 'new | 100@03-01..', 'WRT-100 the first rate of a person without a login');
select is(pg_temp.try(pg_temp.r('f06', '2026-06-01', '200')) || ' | ' || pg_temp.rates('f06'), 'new 2026-05-31 | 100@03-01..05-31 200@06-01..', 'WRT-101 a later start ends the current rate the day before');
select is(pg_temp.try(pg_temp.r('f06', '2026-01-01', '50')) || ' | ' || pg_temp.rates('f06'), 'new | 50@01-01..02-28 100@03-01..05-31 200@06-01..', 'WRT-102 an earlier start ends the day before the next rate');
select is(pg_temp.try(pg_temp.r('f06', '2026-04-01', '150', '{"effective_to": "2026-12-31"}')) || ' | ' || pg_temp.rates('f06'), 'new 2026-03-31 | 50@01-01..02-28 100@03-01..03-31 150@04-01..05-31 200@06-01..',
  'WRT-102 a start between two rates does both, also when its end date is later');
select is(pg_temp.try(pg_temp.r('f06', '2026-04-01', '160')) || ' | ' || pg_temp.rates('f06'), 'changed | 50@01-01..02-28 100@03-01..03-31 160@04-01..05-31 200@06-01..', 'WRT-103 the same start with another amount edits the rate');
create temp table n as select count(*) as n from labour_cost_changes;
create temp table xmins as select id, xmin::text as was from labour_cost_rates;
select is(pg_temp.try(pg_temp.r('f06', '2026-04-01', '160.00', '{"overtime_multiplier": "1.0", "day_hours": 8}')), 'unchanged', 'WRT-104 the same values are unchanged');
select is((select count(*) from labour_cost_changes) - (select n from n) + (select count(*) from labour_cost_rates r join xmins x using (id) where r.xmin::text <> x.was), 0::bigint, 'WRT-104 and nothing is written');
select is((select pg_temp.save(pg_temp.r('f06', '2026-04-01', '160')) ?& array['case', 'rate_id', 'ended_rate_id', 'ended_on', 'version']), true, 'WRT-105 the answer has its five keys');
select is(pg_temp.try(pg_temp.r('f06', '2026-04-10', '170', jsonb_build_object('rate_id', (select id from labour_cost_rates where amount = 160)))) || ' | ' || pg_temp.rates('f06'),
  'changed | 50@01-01..02-28 100@03-01..03-31 170@04-10..05-31 200@06-01..', 'WRT-106 an edit by id moves the start date');
select is(pg_temp.try(pg_temp.r('f06', '2026-03-20', '170', jsonb_build_object('rate_id', (select id from labour_cost_rates where amount = 170)))) || ' | ' || pg_temp.rates('f06'),
  'changed 2026-03-19 | 50@01-01..02-28 100@03-01..03-19 170@03-20..05-31 200@06-01..', 'WRT-106 and ends the rate that it reaches');
select is(pg_temp.try(pg_temp.r('f06', '2026-06-01', '170', jsonb_build_object('rate_id', (select id from labour_cost_rates where amount = 170)))), '23505 a rate for this person, role or class already starts on that date ',
  'WRT-106 but not onto the start date of another rate');
select is(pg_temp.try(pg_temp.r('f01', '2026-06-01', '170', jsonb_build_object('rate_id', (select id from labour_cost_rates where amount = 170)))), 'P0002 rate not found ', 'WRT-106 a rate of another person is not found');
select is(pg_temp.try(pg_temp.r('f06', '2026-07-01', '0')), '22023 amount must be greater than 0 with at most 2 decimals ', 'WRT-107 the value rules are those of the older save');
select is(pg_temp.try(pg_temp.r('f06', '2026-07-01', '1', '{"class_id": "32030000-0000-0000-0000-000000000e0b"}')), '22023 class not found or archived ', 'WRT-107 a class of another organisation is not found');
select is((select string_agg(mode, ',') from pg_locks where relation = 'public.labour_cost_rates'::regclass and pid = pg_backend_pid() and mode = 'ShareRowExclusiveLock'), 'ShareRowExclusiveLock', 'WRT-108 a save holds the table lock of the older writers');
-- No day has two own rates.
select is((select count(*)::int from labour_cost_rates a join labour_cost_rates b on a.worker_id = b.worker_id and a.id < b.id and a.archived_at is null and b.archived_at is null
   and daterange(a.effective_from, a.effective_to, '[]') && daterange(b.effective_from, b.effective_to, '[]')), 0, 'WRT-109 no person has two own rates on one day');

-- ── settled hours: attendance of a person without a login ────────────────────────────────────────────────────
select pg_temp.att('f01', 1, '2026-03-02', 8);
select pg_temp.att('f01', 1, '2026-03-10', 8);
select is(pg_temp.try(pg_temp.r('f01', '2026-03-05', '1000')) || ' | ' || pg_temp.money('f01'), 'new | 8000.00', 'WRT-110 hours without a rate never block: 8 x 1000 from 5 March');
select is(pg_temp.try(pg_temp.r('f01', '2026-01-01', '900')) || ' | ' || pg_temp.money('f01'), 'new | 7200.00 8000.00', 'WRT-110 nor does a rate before it, which prices 2 March at 8 x 900');
select is(pg_temp.try(pg_temp.r('f01', '2026-03-05', '1100')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}', 'WRT-111 another amount on the same start would change 10 March');
select is(pg_temp.undo(pg_temp.r('f01', '2026-03-11', '1100')), 'new 2026-03-10', 'WRT-111 the first allowed date is allowed');
select is(pg_temp.try(pg_temp.r('f01', '2026-03-10', '1100')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}', 'WRT-111 and the day before it is not');
select is(pg_temp.try(pg_temp.r('f01', '2026-03-03', '950')), 'new 2026-03-02', 'WRT-112 a start between two settled days changes none: it touches 3 and 4 March only');
select is(pg_temp.try(pg_temp.r('f01', '2026-02-01', '950')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-02", "first_allowed": "2026-03-03"}', 'WRT-113 the check stops at the next own rate');
select pg_temp.att('f01', 1, '2026-03-04', 8);
select is(pg_temp.try(pg_temp.r('f01', '2026-02-01', '800')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-02", "first_allowed": "2026-03-11"}',
  'WRT-113 the first allowed date passes every later rate whose start has settled hours');
select is(pg_temp.undo(pg_temp.r('f01', '2026-03-02', '900')), 'new 2026-03-01', 'WRT-114 a new rate with the same price is allowed over settled hours');
select is(pg_temp.try(pg_temp.r('f01', '2026-03-05', '1000', '{"class_id": "32030000-0000-0000-0000-000000000e02"}')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}', 'WRT-115 another class of a settled hour is a change too');
select is(pg_temp.undo(pg_temp.r('f01', '2026-03-05', '1000', '{"day_hours": 10}')), 'changed', 'WRT-115 another day length that changes no amount is allowed');
select is(pg_temp.try(pg_temp.r('f01', '2026-03-05', '1000', '{"effective_to": "2026-03-09"}')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}', 'WRT-116 an end date that takes the price away is refused');
select is(pg_temp.undo(pg_temp.r('f01', '2026-03-05', '1000', '{"effective_to": "2026-03-10"}')), 'changed', 'WRT-116 an end on the last settled day is allowed');
select is(pg_temp.try(pg_temp.r('f01', '2026-03-05', '1200', jsonb_build_object('rate_id', (select id from labour_cost_rates where amount = 1000)))), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}', 'WRT-117 an edit by id follows the same rule');
select is(pg_temp.try(pg_temp.r('f01', '2026-04-01', '1200', jsonb_build_object('rate_id', (select id from labour_cost_rates where amount = 1000)))), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-10", "first_allowed": "2026-04-01"}',
  'WRT-117 moving a rate away from settled hours is refused; a new rate on the asked date is allowed');
select is(pg_temp.money('f01'), '7200.00 7600.00 8000.00', 'WRT-118 after all refusals the settled money is as it was: 8x900, 8x950, 8x1000');

-- Older data can hold two own rates on one day. The check then reaches as far as the rate that the change cuts.
insert into people (id, org_id, kind, code, name) values (pg_temp.id('f07'), '32030000-0000-0000-0000-00000000000a', 'own', 'R-7', 'Overlap');
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from, effective_to) values
  ('32030000-0000-0000-0000-00000000000a', 'person', pg_temp.id('f07'), pg_temp.id('e01'), 'hourly', 100, '2026-01-01', null),
  ('32030000-0000-0000-0000-00000000000a', 'person', pg_temp.id('f07'), pg_temp.id('e01'), 'hourly', 200, '2026-03-01', '2026-03-31');
select pg_temp.att('f07', 1, '2026-04-05', 8);
select is(pg_temp.try(pg_temp.r('f07', '2026-02-01', '150')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-04-05", "first_allowed": "2026-04-06"}', 'WRT-119 a cut that takes the price of a later settled day is refused');

-- ── class-priced attendance, role-priced timesheets ─────────────────────────────────────────────────────────
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from) values
  ('32030000-0000-0000-0000-00000000000a', 'class', null, '32030000-0000-0000-0000-000000000e01', 'hourly', 500, '2026-01-01'),
  ('32030000-0000-0000-0000-00000000000a', 'role', 'Engineer', '32030000-0000-0000-0000-000000000e01', 'hourly', 2000, '2026-03-01');
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) values ('32030000-0000-0000-0000-00000000000a', '32030000-0000-0000-0000-000000000f05', '32030000-0000-0000-0000-000000000e01', '2026-01-01');
select pg_temp.att('f05', 1, '2026-03-02', 8);
select pg_temp.sheet('a5', 1, '2026-02-02', 8);   -- before any rate
select pg_temp.sheet('a5', 1, '2026-03-02', 8);
select pg_temp.sheet('a8', 1, '2026-03-02', 8);
select is(pg_temp.try(pg_temp.r('f05', '2026-03-01', '600')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-02", "first_allowed": "2026-03-03"}', 'WRT-120 an own rate does not replace the class price of a settled day');
select is(pg_temp.try(pg_temp.r('f05', '2026-03-03', '600')), 'new', 'WRT-120 it starts after it');
select is(pg_temp.try(pg_temp.r('a5', '2026-02-01', '3000')), '23514 LCM_RATE_LOCKED {"priced_until": "2026-03-02", "first_allowed": "2026-03-03"}', 'WRT-121 an own rate does not replace the role price of a settled timesheet');
select is(pg_temp.try(pg_temp.r('a5', '2026-02-01', '3000', '{"effective_to": "2026-02-28"}')) || ' | ' || pg_temp.money('f02'), 'new | 24000.00 16000.00', 'WRT-121 with an end date it prices only the hours without a rate: 8 x 3000, and 8 x 2000 stays');
select is(pg_temp.rates('f02'), '3000@02-01..02-28', 'WRT-122 a rate given for a login stands on the people row');
select is(pg_temp.try(pg_temp.r('a9', '2026-02-01', '3000')) || ' ' || pg_temp.rates('a9'), 'new 3000@02-01..', 'WRT-122 a login without a people row keeps its rate on the login');
select is(pg_temp.try(pg_temp.r('a8', '2026-03-03', '3000')), 'new', 'WRT-122 the same lock holds for such a login');
-- The switch is off in all tests above, as today: the history lock does not ask for it.
select is((select enabled from labour_cost_settings where org_id = '32030000-0000-0000-0000-00000000000a'), false, 'WRT-123 control: the switch was off');

-- ── who can have an own rate ────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.try(pg_temp.r('f04', '2026-03-01', '1')), '23514 LCM_VENDOR_WORKER {}', 'WRT-130 a vendor''s worker is refused');
select is(pg_temp.try(pg_temp.r('f03', '2026-03-01', '1')), '22023 LCM_NO_PERSON {}', 'WRT-130 a former person is refused');
select is(pg_temp.try(pg_temp.r('f0b', '2026-03-01', '1')) || ' ' || pg_temp.try(pg_temp.r('b1', '2026-03-01', '1')), '22023 LCM_NO_PERSON {} 22023 LCM_NO_PERSON {}', 'WRT-130 a person of another organisation is unknown');
select is(pg_temp.try(pg_temp.r('f06', '2026-03-01', '1') || '{"person_id": "32030000-0000-0000-0000-0000000000a5"}'), '22023 give a worker or a login ', 'WRT-130 exactly one person');
select throws_ok($$select public.save_labour_class_assignment('{"worker_id": "32030000-0000-0000-0000-000000000f04", "class_id": "32030000-0000-0000-0000-000000000e01", "effective_from": "2026-03-01"}')$$, '23514',
  'LCM_VENDOR_WORKER: the vendor''s bill is the cost of this person', 'WRT-131 a vendor''s worker gets no class');

-- ── the version ─────────────────────────────────────────────────────────────────────────────────────────────
select throws_ok($$select public.save_labour_person_rate(pg_temp.r('f06', '2026-09-01', '1'), 'old')$$, '40001', 'LCM_RATES_CHANGED: somebody changed the rates of this person', 'WRT-140 another version is refused');
select is((select public.save_labour_person_rate(pg_temp.r('f06', '2026-09-02', '2'), x->>'version')->>'case' from (select pg_temp.save(pg_temp.r('f06', '2026-09-01', '1')) as x) z), 'new', 'WRT-140 the version of one answer fits the next save');

-- ── the older functions for a person, an end and an archive ─────────────────────────────────────────────────
select is((select public.save_labour_cost_rate(pg_temp.r('a5', '2026-04-01', '3000', '{"subject_kind": "person"}')) is not null) and pg_temp.rates('f02') = '3000@02-01..02-28 3000@04-01..', true, 'WRT-150 the older save uses the same rule and the people row');
select throws_ok($$select public.save_labour_cost_rate(pg_temp.r('f01', '2026-03-05', '1100', '{"subject_kind": "person"}'))$$, '23514', null, 'WRT-150 and the same lock');
create function pg_temp.rate(p_worker text, p_amount numeric) returns uuid language sql as $$ select id from public.labour_cost_rates where coalesce(worker_id, person_id) = pg_temp.id(p_worker) and amount = p_amount and archived_at is null $$;
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
declare d text; begin execute p_sql; return 'done'; exception when others then get stacked diagnostics d = pg_exception_detail; return split_part(sqlerrm, ':', 1) || ' ' || d; end $$;
select is(pg_temp.refusal($$select public.end_labour_cost_rate(pg_temp.rate('f01', 1000), '2026-03-09')$$), 'LCM_RATE_LOCKED {"priced_until": "2026-03-10", "first_allowed": "2026-03-11"}', 'WRT-151 an end before a settled day is refused');
select is(pg_temp.refusal($$select public.end_labour_cost_rate(pg_temp.rate('f01', 1000), '2026-03-10')$$) || ' ' || pg_temp.rates('f01'), 'done 900@01-01..03-02 950@03-03..03-04 1000@03-05..03-10', 'WRT-151 an end on it is allowed');
select pg_temp.att('f01', 1, '2026-03-12', 8);
select is(pg_temp.refusal($$select public.end_labour_cost_rate(pg_temp.rate('f01', 1000), '2026-03-31')$$), 'done', 'WRT-152 a later end over hours without a rate is allowed');
select is(pg_temp.refusal($$select public.end_labour_cost_rate(pg_temp.rate('f01', 950), '2026-12-31')$$) || ' ' || pg_temp.rates('f01'), 'done 900@01-01..03-02 950@03-03..03-04 1000@03-05..03-31', 'WRT-152 a later end stops before the next own rate');
select is(pg_temp.refusal($$select public.archive_labour_cost_rate(pg_temp.rate('f01', 900))$$), 'LCM_RATE_LOCKED {"priced_until": "2026-03-02", "first_allowed": "2026-03-03"}', 'WRT-153 a rate with a settled day is not archived');
select is(pg_temp.refusal($$select public.archive_labour_cost_rate(pg_temp.rate('f06', 50))$$), 'done', 'WRT-153 a rate without settled hours is');
-- An own rate of the same class does not stop a longer class rate.
update labour_cost_rates set effective_to = '2026-03-31' where subject_kind = 'class';
select pg_temp.att('f05', 1, '2026-04-02', 8);
select is(pg_temp.refusal($$select public.end_labour_cost_rate((select id from public.labour_cost_rates where subject_kind = 'class'), '2026-06-30')$$), 'done', 'WRT-154 days priced by an own rate do not stop a longer class rate');
-- Conditional end and archive compare worker_id.
update labour_cost_settings set enabled = true where org_id = '32030000-0000-0000-0000-00000000000a';
create temp table o as select public.labour_rate_observed(r) as x from public.labour_cost_rates r where id = pg_temp.rate('f06', 2);
select is((select x ? 'worker_id' from o), true, 'WRT-155 a compared rate names its worker');
select is(pg_temp.refusal($$select public.end_labour_rate_if_current((select x - 'worker_id' from o), '2026-12-31', (select jsonb_build_array(x) from o))$$), 'labour rate changed ', 'WRT-155 an observed rate without its worker is another rate');
select is(pg_temp.refusal($$select public.end_labour_rate_if_current((select x from o), '2026-12-31', (select jsonb_build_array(x) from o))$$), 'done', 'WRT-155 the full rate is ended');
select is(pg_temp.refusal($$select public.archive_labour_rate_if_current((select x || '{"effective_to": "2026-12-31"}' from o), (select jsonb_build_array(x || '{"effective_to": "2026-12-31"}') from o))$$), 'done', 'WRT-155 and archived');
select is(pg_temp.refusal($$select public.save_labour_rate_if_current(pg_temp.r('f06', '2027-01-01', '5', '{"subject_kind": "person"}'), '[]')$$), 'done', 'WRT-155 the conditional save accepts a worker');

-- ── the change rows ─────────────────────────────────────────────────────────────────────────────────────────
delete from labour_cost_changes;
select pg_temp.act_as('a1');
select public.save_labour_cost_settings(true);
select is((select count(*)::int from labour_cost_changes), 0, 'WRT-160 a switch that stays on writes no row');
select public.save_labour_cost_settings(false);
select public.set_labour_cost_enabled_if_current(false, true);
select pg_temp.save(pg_temp.r('f06', '2028-01-01', '77771'));
select pg_temp.save(pg_temp.r('f06', '2028-01-01', '77772'));
select public.archive_labour_cost_rate(pg_temp.rate('f06', 77772));
select public.end_labour_cost_rate(pg_temp.rate('a9', 3000), '2028-01-31');
select public.end_labour_cost_rate(pg_temp.rate('a9', 3000), '2028-01-31');
select public.save_labour_cost_rate('{"subject_kind": "role", "role_key": "Finance", "class_id": "32030000-0000-0000-0000-000000000e01", "basis": "daily", "amount": 77773, "effective_from": "2028-01-01"}');
select is((select string_agg(concat_ws(' ', kind, right(worker_id::text, 3), right(profile_id::text, 2), detail->>'effective_from', detail->>'effective_to'), ', ' order by at, kind) from labour_cost_changes),
  'money_off, money_on, rate_ended f06 2027-01-01 2027-12-31, rate_added f06 2028-01-01, rate_edited f06 2028-01-01, rate_archived f06 2028-01-01, rate_ended a9 2026-02-01 2028-01-31, rate_added 2028-01-01',
  'WRT-161 one row for each change, with the person and the kind; the same end date again writes none');
select is((select count(*)::int from labour_cost_changes where actor_id is distinct from pg_temp.id('a1') or at is null), 0, 'WRT-161 each row has the person who did it and the time');
select is((select count(*)::int from labour_cost_changes c where c.detail::text ~ '7777|amount'), 0, 'WRT-162 no row holds an amount');
select is((select count(*)::int from audit_events where action in ('labour_cost_rate.end', 'labour_cost_rate.archive', 'labour_cost_settings.set') and org_id = '32030000-0000-0000-0000-00000000000a') >= 6, true, 'WRT-163 the audit trail is still written');
select * from finish();
rollback;
