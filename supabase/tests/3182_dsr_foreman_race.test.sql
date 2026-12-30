-- 3182_dsr_foreman_race.test.sql — migration 3182: two real sessions cannot both start a report for the same foreman, work order and day.
-- dsr_save_draft takes an advisory lock on the work order, the day and the foreman, then tests for an existing original report. Between committed
-- transactions that lock and the unique index are the only things that stop a second report, so this uses independent sessions over dblink
-- (pattern: 3008_dsr_stale_write_race.test.sql). Sessions: setup (autocommit fixtures and reads), a and b (two different people).
--   1 a starts a report for foreman one and stays open; b starts a report for the same foreman and WAITS on the lock; after a commits b is refused
--     (23505, the existing report named in DETAIL) and exactly one report exists;
--   2 a starts a report for foreman two and stays open; b starts one for foreman three and is NOT held up: both exist.
-- Committed fixtures use the 31830000- id prefix; the pre-clean at the top and the cleanup at the end remove them (a mid-run failure heals on the next run).
-- Run (coordinator, under the DB lock, test box): scripts/with-db-lock.sh supabase test db supabase/tests/3182_dsr_foreman_race.test.sql
-- MUTATION: take the foreman out of the lock key in dsr_save_draft -> assertion 5 goes red; take the foreman out of the duplicate test -> assertions 3 and 4 go red
-- (the unique index then still refuses b, with a different message: assertion 3 names the message).
begin;
select plan(9);
create extension if not exists dblink with schema extensions;

select dblink_connect('dsr_setup', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('dsr_a', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('dsr_b', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));

select dblink_exec('dsr_setup', $clean$
delete from daily_site_reports where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from people where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from work_orders where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from projects where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from profiles where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from auth.users where id in ('31830000-0000-0000-0000-0000000000b1', '31830000-0000-0000-0000-0000000000b2');
delete from organizations where id = '31830000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_exec('dsr_setup', $fix$
insert into organizations (id, name, default_currency, default_timezone) values ('31830000-0000-0000-0000-0000000000a1', 'DSR Foreman Race Org', 'USD', 'UTC');
insert into auth.users (id, email) values ('31830000-0000-0000-0000-0000000000b1', 'dsr-race-a@example.invalid'), ('31830000-0000-0000-0000-0000000000b2', 'dsr-race-b@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31830000-0000-0000-0000-0000000000b1', '31830000-0000-0000-0000-0000000000a1', 'Race A', 'dsr-race-a@example.invalid', 'Engineer', 'active'),
  ('31830000-0000-0000-0000-0000000000b2', '31830000-0000-0000-0000-0000000000a1', 'Race B', 'dsr-race-b@example.invalid', 'Engineer', 'active');
insert into people (id, org_id, kind, name) values
  ('31830000-0000-0000-0000-0000000000f1', '31830000-0000-0000-0000-0000000000a1', 'own', 'Race Foreman One'), ('31830000-0000-0000-0000-0000000000f2', '31830000-0000-0000-0000-0000000000a1', 'own', 'Race Foreman Two'), ('31830000-0000-0000-0000-0000000000f3', '31830000-0000-0000-0000-0000000000a1', 'own', 'Race Foreman Three');
insert into projects (id, org_id, name, status, currency) values ('31830000-0000-0000-0000-0000000000c1', '31830000-0000-0000-0000-0000000000a1', 'Race Contract', 'Ongoing Project', 'USD');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31830000-0000-0000-0000-0000000000e1', '31830000-0000-0000-0000-0000000000a1', '31830000-0000-0000-0000-0000000000c1', 'WO', 'Issued', 1000, 'exclusive', 0);
$fix$);

create function pg_temp.remote(p_conn text, p_sql text) returns text language plpgsql as $$
declare v_err text;
begin
  perform dblink_send_query(p_conn, p_sql);
  perform 1 from dblink_get_result(p_conn, false) as t(r text);
  v_err := dblink_error_message(p_conn);
  perform count(*) from dblink_get_result(p_conn, false) as t(r text);
  return v_err;
end $$;
create function pg_temp.begin_as(p_conn text, p_uid text) returns void language plpgsql as $$
begin
  perform dblink_exec(p_conn, format('begin; set local role authenticated; set local request.jwt.claims = ''{"sub":"%s","role":"authenticated"}''', p_uid));
end $$;
-- True once the backend waits on another transaction's advisory lock.
create function pg_temp.waits_on_lock(p_pid int) returns boolean language plpgsql as $$
declare i int := 0;
begin
  while i < 200 loop
    if exists (select 1 from pg_stat_activity where pid = p_pid and wait_event_type = 'Lock' and wait_event = 'advisory') then return true; end if;
    perform pg_sleep(0.05); i := i + 1;
  end loop;
  return false;
end $$;
-- True when the remote statement finishes by itself within about two seconds (it is not held up).
create function pg_temp.finishes(p_conn text) returns boolean language plpgsql as $$
declare i int := 0;
begin
  while i < 40 loop
    if dblink_is_busy(p_conn) = 0 then return true; end if;
    perform pg_sleep(0.05); i := i + 1;
  end loop;
  return false;
end $$;
create function pg_temp.result_of(p_conn text) returns text language plpgsql as $$
declare v_row text; v_err text;
begin
  select r into v_row from dblink_get_result(p_conn, false) as t(r text);
  v_err := dblink_error_message(p_conn);
  perform count(*) from dblink_get_result(p_conn, false) as t(r text);
  return coalesce(v_row, '') || '|' || v_err;
end $$;
create function pg_temp.start_sql(p_date text, p_foreman text, p_request text) returns text language sql as $$
  select format($q$select public.dsr_save_draft(jsonb_build_object('work_order_id', '31830000-0000-0000-0000-0000000000e1', 'work_date', %L, 'foreman_person_id', %L, 'client_request_id', %L))::text$q$, p_date, p_foreman, p_request) $$;
create function pg_temp.count_for(p_date text, p_foreman text) returns integer language sql as $$
  select n from dblink('dsr_setup', format($q$select count(*)::integer from daily_site_reports where org_id = '31830000-0000-0000-0000-0000000000a1' and work_date = %L
    and foreman_person_id = %L and supersedes_id is null and archived_at is null$q$, p_date, p_foreman)) as t(n integer) $$;

create temp table dsr_pid as
  select (select pid from dblink('dsr_a', 'select pg_backend_pid()') as t(pid int)) as a,
         (select pid from dblink('dsr_b', 'select pg_backend_pid()') as t(pid int)) as b;

-- 1. The same foreman, work order and day, started by two people at the same moment.
select pg_temp.begin_as('dsr_a', '31830000-0000-0000-0000-0000000000b1');
select is(pg_temp.remote('dsr_a', pg_temp.start_sql('2026-04-01', '31830000-0000-0000-0000-0000000000f1', '31830000-0000-0000-0000-000000000901')), 'OK', '1 a starts the report for foreman one (transaction still open)');
select pg_temp.begin_as('dsr_b', '31830000-0000-0000-0000-0000000000b2');
select dblink_send_query('dsr_b', pg_temp.start_sql('2026-04-01', '31830000-0000-0000-0000-0000000000f1', '31830000-0000-0000-0000-000000000902'));
select ok(pg_temp.waits_on_lock((select b from dsr_pid)), '2 b starts the same foreman''s report and waits on the lock');
select dblink_exec('dsr_a', 'commit');
select matches(pg_temp.result_of('dsr_b'), 'A report exists for this date', '3 once a has committed, b is refused: a report exists');
select dblink_exec('dsr_b', 'rollback');
select is(pg_temp.count_for('2026-04-01', '31830000-0000-0000-0000-0000000000f1'), 1, '4 exactly one report exists for that foreman and day');

-- 2. Two different foremen do not wait for each other.
select pg_temp.begin_as('dsr_a', '31830000-0000-0000-0000-0000000000b1');
select is(pg_temp.remote('dsr_a', pg_temp.start_sql('2026-04-02', '31830000-0000-0000-0000-0000000000f2', '31830000-0000-0000-0000-000000000903')), 'OK', '5 a starts the report for foreman two (transaction still open)');   -- mut:dsr_lock_foreman
select pg_temp.begin_as('dsr_b', '31830000-0000-0000-0000-0000000000b2');
select dblink_send_query('dsr_b', pg_temp.start_sql('2026-04-02', '31830000-0000-0000-0000-0000000000f3', '31830000-0000-0000-0000-000000000904'));
select ok(pg_temp.finishes('dsr_b'), '6 b starts foreman three''s report on the same day and is not held up');
select matches(pg_temp.result_of('dsr_b'), '^[0-9a-f-]{36}\|OK$', '7 and that report is made');
select dblink_exec('dsr_b', 'commit');
select dblink_exec('dsr_a', 'commit');
select is(pg_temp.count_for('2026-04-02', '31830000-0000-0000-0000-0000000000f2') + pg_temp.count_for('2026-04-02', '31830000-0000-0000-0000-0000000000f3'), 2, '8 both reports of that day exist');

select dblink_exec('dsr_setup', $clean$
delete from daily_site_reports where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from people where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from work_orders where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from projects where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from profiles where org_id = '31830000-0000-0000-0000-0000000000a1';
delete from auth.users where id in ('31830000-0000-0000-0000-0000000000b1', '31830000-0000-0000-0000-0000000000b2');
delete from organizations where id = '31830000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_disconnect('dsr_a');
select dblink_disconnect('dsr_b');
select dblink_disconnect('dsr_setup');
select ok(true, '9 the fixtures are removed');

select * from finish();
rollback;
