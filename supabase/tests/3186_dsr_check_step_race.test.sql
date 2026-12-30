-- 3186_dsr_check_step_race.test.sql: migration 3186. Two real sessions: the step setting is locked before the report, in the same order for the send, the return and the setter.
-- dsr_submit and dsr_return take the organisation row FOR SHARE before they lock the report. set_daily_report_steps takes it FOR UPDATE. A send or a return in flight
-- finishes before the step changes, so no report is left in a state the new setting does not know. Independent sessions over dblink (pattern: 3182_dsr_foreman_race.test.sql).
-- Sessions: setup (autocommit fixtures and reads), a (the author, then the validator) and b (the Admin who changes the step).
--   1 b turns the step on and stays open; a sends a draft and WAITS; once b commits the report waits for its check (the send read the new step);
--   2 b turns the step off and stays open; a (a validator) returns a checked report and WAITS; once b commits the report is returned to its author (the return read the new step).
-- Committed fixtures use the 31860000- id prefix; the pre-clean at the top and the cleanup at the end remove them.
-- MUTATION: take the share lock out of dsr_submit (mut:dsr_submit_share) -> assertion 4 goes red; out of dsr_return (mut:dsr_return_share) -> assertion 8 goes red.
begin;
select plan(9);
create extension if not exists dblink with schema extensions;

select dblink_connect('dsr_setup', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('dsr_a', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('dsr_b', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));

select dblink_exec('dsr_setup', $clean$
delete from audit_events where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from notifications where owner_id in ('31860000-0000-0000-0000-0000000000b1', '31860000-0000-0000-0000-0000000000b2', '31860000-0000-0000-0000-0000000000b3', '31860000-0000-0000-0000-0000000000b4');
delete from dsr_events where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from daily_site_reports where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from work_orders where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from projects where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from profiles where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from auth.users where id in ('31860000-0000-0000-0000-0000000000b1', '31860000-0000-0000-0000-0000000000b2', '31860000-0000-0000-0000-0000000000b3', '31860000-0000-0000-0000-0000000000b4');
delete from organizations where id = '31860000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_exec('dsr_setup', $fix$
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values ('31860000-0000-0000-0000-0000000000a1', 'DSR Step Race Org', 'USD', 'UTC', true);
insert into auth.users (id, email) values ('31860000-0000-0000-0000-0000000000b1', 'step-race-eng@example.invalid'), ('31860000-0000-0000-0000-0000000000b2', 'step-race-admin@example.invalid'),
  ('31860000-0000-0000-0000-0000000000b3', 'step-race-val@example.invalid'), ('31860000-0000-0000-0000-0000000000b4', 'step-race-chk@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31860000-0000-0000-0000-0000000000b1', '31860000-0000-0000-0000-0000000000a1', 'Race Eng', 'step-race-eng@example.invalid', 'Engineer', 'active'),
  ('31860000-0000-0000-0000-0000000000b2', '31860000-0000-0000-0000-0000000000a1', 'Race Admin', 'step-race-admin@example.invalid', 'Admin', 'active'),
  ('31860000-0000-0000-0000-0000000000b3', '31860000-0000-0000-0000-0000000000a1', 'Race Validator', 'step-race-val@example.invalid', 'Admin', 'active'),
  ('31860000-0000-0000-0000-0000000000b4', '31860000-0000-0000-0000-0000000000a1', 'Race Checker', 'step-race-chk@example.invalid', 'Engineer', 'active');
insert into projects (id, org_id, name, status, currency) values ('31860000-0000-0000-0000-0000000000c1', '31860000-0000-0000-0000-0000000000a1', 'Race Contract', 'Ongoing Project', 'USD');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31860000-0000-0000-0000-0000000000e1', '31860000-0000-0000-0000-0000000000a1', '31860000-0000-0000-0000-0000000000c1', 'WO', 'Issued', 1000, 'exclusive', 0);
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, start_time, end_time) values
  ('31860000-0000-0000-0000-000000000901', '31860000-0000-0000-0000-0000000000a1', '31860000-0000-0000-0000-0000000000c1', '31860000-0000-0000-0000-0000000000e1', '2026-04-01', 'draft', '31860000-0000-0000-0000-0000000000b1', '08:00', '16:00');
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
-- True once the backend waits on a lock held by another transaction.
create function pg_temp.waits(p_pid int) returns boolean language plpgsql as $$
declare i int := 0;
begin
  while i < 200 loop
    if exists (select 1 from pg_stat_activity where pid = p_pid and wait_event_type = 'Lock') then return true; end if;
    perform pg_sleep(0.05); i := i + 1;
  end loop;
  return false;
end $$;
create function pg_temp.finishes(p_conn text) returns boolean language plpgsql as $$
declare i int := 0;
begin
  while i < 200 loop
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
create function pg_temp.one(p_sql text) returns text language sql as $$ select r from dblink('dsr_setup', p_sql) as t(r text) $$;

create temp table dsr_pid as
  select (select pid from dblink('dsr_a', 'select pg_backend_pid()') as t(pid int)) as a,
         (select pid from dblink('dsr_b', 'select pg_backend_pid()') as t(pid int)) as b;

-- 1. The step is turned on and the change is still open: a send that starts now reads the new step.
select pg_temp.begin_as('dsr_b', '31860000-0000-0000-0000-0000000000b2');
select is(pg_temp.remote('dsr_b', $$select public.set_daily_report_steps(true, '{}', '{}', false)::text$$), 'OK', '1 b turns the step on (transaction still open)');
select pg_temp.begin_as('dsr_a', '31860000-0000-0000-0000-0000000000b1');
select dblink_send_query('dsr_a', $$select public.dsr_submit('31860000-0000-0000-0000-000000000901')::text$$);
select ok(pg_temp.waits((select a from dsr_pid)), '2 a sends the draft and waits for the change of the step');
select dblink_exec('dsr_b', 'commit');
select ok(pg_temp.finishes('dsr_a'), '3 once b has committed, the send finishes');
select pg_temp.result_of('dsr_a');
select dblink_exec('dsr_a', 'commit');
select is(pg_temp.one($$select status from daily_site_reports where id = '31860000-0000-0000-0000-000000000901'$$), 'waiting_check', '4 the sent report waits for its check, as the new setting says');

-- 2. The step is turned off and the change is still open: a return that starts now reads the new step.
select dblink_exec('dsr_setup', $fix$
update daily_site_reports set status = 'submitted', submitted_at = now(), checked_by = '31860000-0000-0000-0000-0000000000b4', checked_at = now(),
  checked_by_ids = array['31860000-0000-0000-0000-0000000000b4']::uuid[] where id = '31860000-0000-0000-0000-000000000901';
$fix$);
select pg_temp.begin_as('dsr_b', '31860000-0000-0000-0000-0000000000b2');
select is(pg_temp.remote('dsr_b', $$select public.set_daily_report_steps(false, '{}', '{}', false)::text$$), 'OK', '5 b turns the step off (transaction still open)');
select pg_temp.begin_as('dsr_a', '31860000-0000-0000-0000-0000000000b3');
select dblink_send_query('dsr_a', $$select public.dsr_return('31860000-0000-0000-0000-000000000901', 'Measure again')::text$$);
select ok(pg_temp.waits((select a from dsr_pid)), '6 the validator returns the checked report and waits for the change of the step');
select dblink_exec('dsr_b', 'commit');
select ok(pg_temp.finishes('dsr_a'), '7 once b has committed, the return finishes');
select pg_temp.result_of('dsr_a');
select dblink_exec('dsr_a', 'commit');
select is(pg_temp.one($$select status from daily_site_reports where id = '31860000-0000-0000-0000-000000000901'$$) || ',' || pg_temp.one($$select daily_report_check_step::text from organizations where id = '31860000-0000-0000-0000-0000000000a1'$$), 'returned,false',
  '8 the report goes back to its author with the step off, not to a check that no longer exists');

select dblink_exec('dsr_setup', $clean$
delete from audit_events where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from notifications where owner_id in ('31860000-0000-0000-0000-0000000000b1', '31860000-0000-0000-0000-0000000000b2', '31860000-0000-0000-0000-0000000000b3', '31860000-0000-0000-0000-0000000000b4');
delete from dsr_events where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from daily_site_reports where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from work_orders where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from projects where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from profiles where org_id = '31860000-0000-0000-0000-0000000000a1';
delete from auth.users where id in ('31860000-0000-0000-0000-0000000000b1', '31860000-0000-0000-0000-0000000000b2', '31860000-0000-0000-0000-0000000000b3', '31860000-0000-0000-0000-0000000000b4');
delete from organizations where id = '31860000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_disconnect('dsr_a');
select dblink_disconnect('dsr_b');
select dblink_disconnect('dsr_setup');
select ok(true, '9 the fixtures are removed');

select * from finish();
rollback;
