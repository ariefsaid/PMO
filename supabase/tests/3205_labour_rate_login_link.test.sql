-- 3205_labour_rate_login_link.test.sql — own labour rates follow a login that is linked to a person, or taken away.
-- Migration under test: 3205.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3205: drop the settled test (mut:settled) ............................. 'LNK-103 ...'
--   3205: drop the end of a kept rate (mut:kept_ends) ..................... 'LNK-103 ...' and 'LNK-150 ...'
--   3205: drop the archive of a kept rate (mut:kept_unused) ............... 'LNK-151 ...'
--   3205: drop the block for v_old is not null ............................ 'LNK-120 ...'
--   3205: drop the loop that ends the earlier rate ........................ 'LNK-105 ...'
--   3205: drop the last test (mut:link) ................................... 'LNK-141 ...'
--   3205: trigger on insert only .......................................... 'LNK-101 ...'
begin;
create extension if not exists pgtap;
select plan(36);

insert into organizations (id, name, default_currency) values ('32050000-0000-0000-0000-00000000000a', 'Link Org', 'IDR');
insert into auth.users (id, email) select ('32050000-0000-0000-0000-0000000000' || k)::uuid, 'lnk-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8']) k;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('32050000-0000-0000-0000-0000000000' || k)::uuid, '32050000-0000-0000-0000-00000000000a', k, 'lnk-' || k || '@example.com', (case when k = 'a1' then 'Admin' else 'Engineer' end)::user_role, 'active'
    from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8']) k;
insert into projects (id, org_id, name, status, currency) values ('32050000-0000-0000-0000-0000000000d1', '32050000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('32050000-0000-0000-0000-000000000401', '32050000-0000-0000-0000-00000000000a', '32050000-0000-0000-0000-0000000000d1', 'L1', 'One', 'Issued', 1, 'exclusive', 0, 'IDR');
insert into labour_cost_classes (id, org_id, code, name) values ('32050000-0000-0000-0000-000000000e01', '32050000-0000-0000-0000-00000000000a', 'hand', 'Helper');
insert into labour_cost_settings (org_id, enabled) values ('32050000-0000-0000-0000-00000000000a', true);
insert into people (id, org_id, code, name) select ('32050000-0000-0000-0000-000000000f0' || n)::uuid, '32050000-0000-0000-0000-00000000000a', 'L-' || n, 'P' || n from generate_series(2, 7) n;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('32050000-0000-0000-0000-' || lpad(p, 12, '0'))::uuid $$;
-- A rate of a login (a.., b..) or of a person (f..).
create function pg_temp.rate(p_who text, p_from date, p_to date, p_amount numeric) returns void language sql as $$
  insert into public.labour_cost_rates (org_id, subject_kind, worker_id, person_id, class_id, basis, amount, effective_from, effective_to)
    values ('32050000-0000-0000-0000-00000000000a', 'person', case when left(p_who, 1) = 'f' then pg_temp.id(p_who) end, case when left(p_who, 1) <> 'f' then pg_temp.id(p_who) end, pg_temp.id('e01'), 'hourly', p_amount, p_from, p_to) $$;
create function pg_temp.sheet(p_login text, p_date date) returns void language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  set local session_replication_role = replica;
  insert into timesheets (id, org_id, user_id, week_start_date, status) values (v, '32050000-0000-0000-0000-00000000000a', pg_temp.id(p_login), p_date, 'Approved');
  insert into timesheet_entries (org_id, timesheet_id, project_id, work_order_id, entry_date, hours) values ('32050000-0000-0000-0000-00000000000a', v, pg_temp.id('d1'), pg_temp.id('401'), p_date, 8);
  set local session_replication_role = origin;
end $$;
create function pg_temp.rates(p_who text) returns text language sql as $$
  select coalesce(string_agg(r.amount::int || '@' || to_char(r.effective_from, 'MM-DD') || '..' || coalesce(to_char(r.effective_to, 'MM-DD'), ''), ' ' order by r.effective_from), 'none')
    from public.labour_cost_rates r where r.archived_at is null and coalesce(r.worker_id, r.person_id) = pg_temp.id(p_who) $$;
create function pg_temp.money(p_login text) returns text language sql as $$
  select string_agg(coalesce(l.amount::int::text, '-'), ' ' order by l.work_date) from public.labour_cost_lines(p_workers => array[pg_temp.id(p_login)], p_lock_org => '32050000-0000-0000-0000-00000000000a') l where l.source = 'timesheet_entry' $$;
create function pg_temp.link(p_person text, p_login text) returns void language sql as $$ update public.people set profile_id = pg_temp.id(p_login) where id = pg_temp.id(p_person) $$;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('a1'), 'role', 'authenticated')::text, true);

-- ── a person gets a login ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.rate('a2', '2026-03-01', null, 1000);
select pg_temp.sheet('a2', '2026-03-02');
create temp table was as select id, amount from labour_cost_rates;
update people set name = 'P2 again' where id = pg_temp.id('f02');
select is(pg_temp.rates('a2'), '1000@03-01..', 'LNK-100 another change of a person moves nothing');
select pg_temp.link('f02', 'a2');
select is(pg_temp.rates('f02') || ' | ' || pg_temp.rates('a2'), '1000@03-01.. | none', 'LNK-101 the own rate of the login moves to the person');
select is((select count(*)::int from was join labour_cost_rates using (id, amount)), 1, 'LNK-101 it is the same rate');
select is(pg_temp.money('a2'), '8000', 'LNK-101 and the settled timesheet keeps 8 x 1000');
insert into people (id, org_id, code, name, profile_id) select pg_temp.id('f01'), '32050000-0000-0000-0000-00000000000a', 'L-1', 'P1', pg_temp.id('a8') where pg_temp.rate('a8', '2026-03-01', null, 700) is null;
select is(pg_temp.rates('f01') || ' | ' || pg_temp.rates('a8'), '700@03-01.. | none', 'LNK-102 a new people row with a login takes its rates too');

-- The same start date: the person's rate wins, unless a settled hour would change.
select pg_temp.rate('a3', '2026-03-01', null, 1000), pg_temp.rate('f03', '2026-03-01', null, 1500), pg_temp.sheet('a3', '2026-03-02');
select pg_temp.rate('a4', '2026-03-01', null, 1000), pg_temp.rate('f04', '2026-03-01', null, 1500);
delete from labour_cost_changes;
select pg_temp.link('f03', 'a3');
select is(pg_temp.rates('f03') || ' | ' || pg_temp.rates('a3'), '1500@03-01.. | 1000@03-01..03-02', 'LNK-103 with a settled timesheet the login''s rate stays, and ends on that day');
select is(pg_temp.money('a3'), '8000', 'LNK-103 and the lookup still finds it: 8 x 1000');
select is((select string_agg(concat_ws(' ', kind, right(profile_id::text, 2), detail->>'effective_to', detail->>'reason'), ', ') from labour_cost_changes), 'rate_ended a3 2026-03-02 login_linked', 'LNK-103 with one change row');
select pg_temp.sheet('a3', '2026-03-09');
select is(pg_temp.money('a3'), '8000 12000', 'LNK-103 a later timesheet takes the rate of the person, as the Labour cost page shows it');
delete from labour_cost_changes;
select pg_temp.link('f04', 'a4');
select is(pg_temp.rates('f04') || ' | ' || pg_temp.rates('a4'), '1500@03-01.. | none', 'LNK-104 without settled hours the login''s rate is archived');
select is((select string_agg(concat_ws(' ', kind, right(worker_id::text, 3), right(actor_id::text, 2), detail->>'reason', detail ? 'amount'), ', ') from labour_cost_changes), 'rate_archived f04 a1 login_linked f', 'LNK-104 with one change row, without an amount');

-- Other start dates.
select pg_temp.rate('a5', '2026-04-01', null, 1000), pg_temp.rate('f05', '2026-03-01', null, 1500);
select pg_temp.link('f05', 'a5');
select is(pg_temp.rates('f05') || ' | ' || pg_temp.rates('a5'), '1500@03-01..03-31 1000@04-01.. | none', 'LNK-105 two rates in a row: the earlier one ends the day before');
select is((select count(*)::int from labour_cost_changes where kind = 'rate_ended' and worker_id = pg_temp.id('f05')), 1, 'LNK-105 with a change row');
select pg_temp.rate('a6', '2026-04-01', '2026-04-30', 1000), pg_temp.rate('f06', '2026-03-01', null, 1500);
select pg_temp.link('f06', 'a6');
select is(pg_temp.rates('f06'), '1500@03-01.. 1000@04-01..04-30', 'LNK-106 a short rate inside a long one takes no later day away from the long one');
select is((select string_agg((select o.amount::int from public.labour_own_rate_for('32050000-0000-0000-0000-00000000000a', pg_temp.id('f06'), null, d) o)::text, ' ' order by d) from unnest(array['2026-03-31', '2026-04-01', '2026-04-30', '2026-05-01']::date[]) d),
  '1500 1000 1000 1500', 'LNK-106 and each day still has one price');

-- ── a person leaves ─────────────────────────────────────────────────────────────────────────────────────────
select public.person_mark_left(pg_temp.id('f02'), '2026-06-01');
select is(pg_temp.rates('f02') || ' | ' || pg_temp.money('a2'), '1000@03-01.. | 8000', 'LNK-110 a person who leaves keeps the rate and the settled price');
insert into people (id, org_id, code, name, profile_id) values (pg_temp.id('f09'), '32050000-0000-0000-0000-00000000000a', 'L-9', 'P2 back', pg_temp.id('a2'));
select is(pg_temp.rates('f02') || ' | ' || pg_temp.rates('f09') || ' | ' || pg_temp.money('a2'), '1000@03-01.. | none | 8000', 'LNK-110 a new people row of the same login changes no settled price');

-- ── a person loses the login ────────────────────────────────────────────────────────────────────────────────
select pg_temp.link('f07', 'a7');
select pg_temp.rate('f07', '2026-03-01', '2026-03-31', 1000), pg_temp.rate('f07', '2026-04-01', null, 2000), pg_temp.rate('f07', '2026-08-01', null, 3000);
select pg_temp.sheet('a7', '2026-03-09'), pg_temp.sheet('a7', '2026-04-06'), pg_temp.sheet('a7', '2026-04-20');
delete from labour_cost_changes;
select is(pg_temp.money('a7'), '8000 16000 16000', 'LNK-120 control: three settled timesheets by the rates of the person');
update people set profile_id = null where id = pg_temp.id('f07');
select is(pg_temp.money('a7'), '8000 16000 16000', 'LNK-120 without the link they keep their price');
select is(pg_temp.rates('f07') || ' | ' || pg_temp.rates('a7'), '1000@03-01..03-31 2000@04-01.. 3000@08-01.. | 1000@03-01..03-09 2000@04-01..04-20', 'LNK-121 the login holds each rate up to the last settled day; the person keeps all');
select is((select string_agg(concat_ws(' ', kind, right(profile_id::text, 2), detail->>'reason', detail->>'effective_to'), ', ' order by at) from labour_cost_changes), 'rate_added a7 login_removed 2026-03-09, rate_added a7 login_removed 2026-04-20', 'LNK-121 with a change row for each');
select pg_temp.link('f07', 'a7');
select is(pg_temp.rates('f07') || ' | ' || pg_temp.rates('a7') || ' | ' || pg_temp.money('a7'), '1000@03-01..03-31 2000@04-01.. 3000@08-01.. | none | 8000 16000 16000', 'LNK-122 linked again, the person''s rates win and nothing changes');

select is((select count(*)::int from labour_cost_changes c where c.detail::text ~ 'amount|[123]000'), 0, 'LNK-130 no change row holds an amount');
select is((select bool_or(has_function_privilege(r, 'public.labour_rate_login_link()', 'execute')) from unnest(array['anon', 'authenticated']) r), false, 'LNK-130 no client role can call the trigger function');
update people set profile_id = null where id = pg_temp.id('f05');
select is(pg_temp.rates('f05') || ' | ' || pg_temp.rates('a5'), '1500@03-01..03-31 1000@04-01.. | none', 'LNK-131 a login without settled timesheets leaves nothing behind');
-- ── a link never changes the price of a settled hour ────────────────────────────────────────────────────────
insert into auth.users (id, email) select pg_temp.id(k), 'lnk-' || k || '@example.com' from unnest(array['b1', 'b2', 'b3']) k;
insert into profiles (id, org_id, full_name, email, role, status) select pg_temp.id(k), '32050000-0000-0000-0000-00000000000a', k, 'lnk-' || k || '@example.com', 'Engineer', 'active' from unnest(array['b1', 'b2', 'b3']) k;
insert into people (id, org_id, code, name) select pg_temp.id(k), '32050000-0000-0000-0000-00000000000a', k, k from unnest(array['f11', 'f12', 'f13']) k;
insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from)
  values ('32050000-0000-0000-0000-00000000000a', 'role', 'Engineer', pg_temp.id('e01'), 'hourly', 100, '2026-01-01'),
         ('32050000-0000-0000-0000-00000000000a', 'class', null, pg_temp.id('e01'), 'hourly', 50, '2026-01-01');
-- The person has a rate, and the login has a settled timesheet at the role rate.
select pg_temp.rate('f11', '2026-03-01', null, 200), pg_temp.sheet('b1', '2026-03-02');
select is(pg_temp.money('b1'), '800', 'LNK-140 control: 8 x the role rate 100');
select throws_ok($$select pg_temp.link('f11', 'b1')$$, '23514', 'LCM_LINK_PRICED: this link would change hours that already have a price', 'LNK-141 the rate of the person would price the settled timesheet: refused');
select is(pg_temp.money('b1') || ' | ' || pg_temp.rates('f11'), '800 | 200@03-01..', 'LNK-141 and nothing changed');
update labour_cost_rates set effective_from = '2026-03-03' where worker_id = pg_temp.id('f11');
select pg_temp.link('f11', 'b1');
select is(pg_temp.money('b1'), '800', 'LNK-142 with a rate that starts after the settled day the link is saved');
-- The login has a rate, and the person has settled attendance at the class rate.
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) values ('32050000-0000-0000-0000-00000000000a', pg_temp.id('f12'), pg_temp.id('e01'), '2026-01-01');
insert into crews (id, org_id, code, name) values (pg_temp.id('c01'), '32050000-0000-0000-0000-00000000000a', 'LA', 'A');
set local session_replication_role = replica;
insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, approved_at)
  values ('32050000-0000-0000-0000-00000000000a', pg_temp.id('f12'), pg_temp.id('401'), pg_temp.id('d1'), pg_temp.id('c01'), '2026-03-02', 'present', 8, 'roster_tick', now());
set local session_replication_role = origin;
select pg_temp.rate('b2', '2026-03-01', null, 300);
select is((select sum(l.amount)::int from public.labour_cost_lines(p_workers => array[pg_temp.id('f12')], p_lock_org => '32050000-0000-0000-0000-00000000000a') l), 400, 'LNK-143 control: 8 x the class rate 50');
select throws_ok($$select pg_temp.link('f12', 'b2')$$, '23514', null, 'LNK-143 the rate of the login would price the settled attendance: refused');
-- No own rate on either side: the link needs no check.
select pg_temp.sheet('b3', '2026-03-02');
select pg_temp.link('f13', 'b3');
select is(pg_temp.money('b3'), '800', 'LNK-144 without an own rate a link keeps every price');
-- ── a rate that stays on the login prices no later day ──────────────────────────────────────────────────────
insert into auth.users (id, email) select pg_temp.id(k), 'lnk-' || k || '@example.com' from unnest(array['b4', 'b5']) k;
insert into profiles (id, org_id, full_name, email, role, status) select pg_temp.id(k), '32050000-0000-0000-0000-00000000000a', k, 'lnk-' || k || '@example.com', 'Engineer', 'active' from unnest(array['b4', 'b5']) k;
insert into people (id, org_id, code, name) select pg_temp.id(k), '32050000-0000-0000-0000-00000000000a', k, k from unnest(array['f14', 'f15']) k;
-- The older rate of the login has a settled day after the start of the person's newer rate.
select pg_temp.rate('b4', '2026-03-01', null, 1000), pg_temp.rate('f14', '2026-04-01', null, 1500), pg_temp.sheet('b4', '2026-04-15');
select pg_temp.link('f14', 'b4');
select is(pg_temp.rates('f14') || ' | ' || pg_temp.rates('b4'), '1500@04-01.. | 1000@03-01..04-15', 'LNK-150 the older rate ends on the last settled day that it priced');
select pg_temp.sheet('b4', '2026-04-20');
select is(pg_temp.money('b4'), '8000 12000', 'LNK-150 the settled day keeps its price, and a later one takes the newer rate of the person');
-- The rate of the login priced nothing, and settled attendance of the person holds it back.
set local session_replication_role = replica;
insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, approved_at)
  values ('32050000-0000-0000-0000-00000000000a', pg_temp.id('f15'), pg_temp.id('401'), pg_temp.id('d1'), pg_temp.id('c01'), '2026-04-15', 'present', 8, 'roster_tick', now());
set local session_replication_role = origin;
select pg_temp.rate('f15', '2026-03-01', null, 1500), pg_temp.rate('b5', '2026-04-01', null, 1000);
select pg_temp.link('f15', 'b5');
select is(pg_temp.rates('f15') || ' | ' || pg_temp.rates('b5'), '1500@03-01.. | none', 'LNK-151 a rate that priced nothing is archived');
select pg_temp.sheet('b5', '2026-04-20');
select is((select string_agg(l.amount::int::text, ' ' order by l.work_date) from public.labour_cost_lines(p_workers => array[pg_temp.id('f15')], p_lock_org => '32050000-0000-0000-0000-00000000000a') l), '12000 12000', 'LNK-151 the settled attendance and a later timesheet both have the rate of the person');
select * from finish();
rollback;
