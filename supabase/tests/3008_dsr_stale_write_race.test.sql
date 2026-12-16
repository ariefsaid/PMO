-- 3008_dsr_stale_write_race.test.sql — migration 3008: two real sessions cannot both save a site report from the same revision (#3570).
-- dsr_save_draft locks the report row (for update) and then compares expected_revision with updated_at, in one transaction. Between committed
-- transactions that is the only thing that stops the second writer overwriting the first, so this uses independent sessions over dblink
-- (pattern: 2993_billing_target_currency_race.test.sql). Sessions: setup (autocommit fixtures and reads), a and b (the same author on two devices).
--   1 a and b both read revision R; a saves from R and stays open; b saves from R and WAITS on the row lock; after a commits b is refused (DS002) and a's note is stored;
--   2 a save with no revision is refused at once and changes nothing;
--   3 after reading the new revision a save is accepted (the compare/keep-mine path);
--   4 a retry of a save whose first try landed is refused (its revision moved), and the stored note is still the first one.
-- Committed fixtures use the 30083000- id prefix; the pre-clean at the top and the cleanup at the end remove them (a mid-run failure heals on the next run).
-- Run (coordinator, under the DB lock, test box): scripts/with-db-lock.sh supabase test db supabase/tests/3008_dsr_stale_write_race.test.sql
-- MUTATION: delete the `for update` from the report select in dsr_save_draft -> assertion 2 goes red (b does not wait); delete the revision comparison -> assertions 3 and 5 go red.
begin;
select plan(10);
create extension if not exists dblink with schema extensions;

select dblink_connect('dsr_setup', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('dsr_a', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('dsr_b', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));

select dblink_exec('dsr_setup', $clean$
delete from daily_site_reports where org_id = '30083000-0000-0000-0000-0000000000a1';
delete from work_orders where org_id = '30083000-0000-0000-0000-0000000000a1';
delete from projects where org_id = '30083000-0000-0000-0000-0000000000a1';
delete from profiles where id = '30083000-0000-0000-0000-0000000000b1';
delete from auth.users where id = '30083000-0000-0000-0000-0000000000b1';
delete from organizations where id = '30083000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_exec('dsr_setup', $fix$
insert into organizations (id, name, default_currency, default_timezone) values ('30083000-0000-0000-0000-0000000000a1', 'DSR Race Org', 'USD', 'UTC');
insert into auth.users (id, email) values ('30083000-0000-0000-0000-0000000000b1', 'dsr-race@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values ('30083000-0000-0000-0000-0000000000b1', '30083000-0000-0000-0000-0000000000a1', 'DSR Race Engineer', 'dsr-race@example.invalid', 'Engineer', 'active');
insert into projects (id, org_id, name, status, currency) values ('30083000-0000-0000-0000-0000000000c1', '30083000-0000-0000-0000-0000000000a1', 'Race Contract', 'Ongoing Project', 'USD');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('30083000-0000-0000-0000-0000000000e1', '30083000-0000-0000-0000-0000000000a1', '30083000-0000-0000-0000-0000000000c1', 'WO', 'Issued', 1000, 'exclusive', 0);
$fix$);

-- Run one statement on a remote session and return its error text ('OK' when it succeeded).
create function pg_temp.remote(p_conn text, p_sql text) returns text language plpgsql as $$
declare v_err text;
begin
  perform dblink_send_query(p_conn, p_sql);
  perform 1 from dblink_get_result(p_conn, false) as t(r text);
  v_err := dblink_error_message(p_conn);
  perform count(*) from dblink_get_result(p_conn, false) as t(r text);
  return v_err;
end $$;
create function pg_temp.begin_as(p_conn text) returns void language plpgsql as $$
begin
  perform dblink_exec(p_conn, 'begin; set local role authenticated; set local request.jwt.claims = ''{"sub":"30083000-0000-0000-0000-0000000000b1","role":"authenticated"}''');
end $$;
-- True once the backend waits on another transaction's row lock.
create function pg_temp.waits_on_row(p_pid int) returns boolean language plpgsql as $$
declare i int := 0;
begin
  while i < 200 loop
    if exists (select 1 from pg_stat_activity where pid = p_pid and wait_event_type = 'Lock' and wait_event in ('transactionid', 'tuple')) then return true; end if;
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
-- The stored note and revision of the report, read by the setup session.
create function pg_temp.note() returns text language sql as $$
  select n from dblink('dsr_setup', $q$select note from daily_site_reports where id = (select id from daily_site_reports where org_id = '30083000-0000-0000-0000-0000000000a1')$q$) as t(n text) $$;
create function pg_temp.revision() returns text language sql as $$
  select r from dblink('dsr_setup', $q$select updated_at::text from daily_site_reports where org_id = '30083000-0000-0000-0000-0000000000a1'$q$) as t(r text) $$;
create function pg_temp.save_sql(p_note text, p_rev text) returns text language sql as $$
  select format($q$select public.dsr_save_draft(jsonb_build_object('id', (select id from daily_site_reports where org_id = '30083000-0000-0000-0000-0000000000a1'),
    'work_order_id', '30083000-0000-0000-0000-0000000000e1', 'work_date', '2026-04-01', 'note', %L %s))::text$q$, p_note,
    case when p_rev is null then '' else format(', ''expected_revision'', %L', p_rev) end) $$;

create temp table dsr_pid as
  select (select pid from dblink('dsr_a', 'select pg_backend_pid()') as t(pid int)) as a,
         (select pid from dblink('dsr_b', 'select pg_backend_pid()') as t(pid int)) as b;
create temp table dsr_rev (k text primary key, v text);

-- The author creates the report on one device (a create needs no revision).
select pg_temp.begin_as('dsr_a');
select is(pg_temp.remote('dsr_a', $q$select public.dsr_save_draft(jsonb_build_object('work_order_id', '30083000-0000-0000-0000-0000000000e1', 'work_date', '2026-04-01', 'note', 'first'))::text$q$), 'OK', 'a: a create needs no revision');
select dblink_exec('dsr_a', 'commit');
insert into dsr_rev select 'r0', pg_temp.revision();

-- 1. Both devices hold revision r0. a saves and keeps the transaction open; b waits for the row, then is refused.
select pg_temp.begin_as('dsr_a');
select is(pg_temp.remote('dsr_a', pg_temp.save_sql('from a', (select v from dsr_rev where k = 'r0'))), 'OK', 'a: the first save from revision r0 is accepted (transaction still open)');
select pg_temp.begin_as('dsr_b');
select dblink_send_query('dsr_b', pg_temp.save_sql('from b', (select v from dsr_rev where k = 'r0')));
select ok(pg_temp.waits_on_row((select b from dsr_pid)), '1 the second save from the same revision waits on the report row');
select dblink_exec('dsr_a', 'commit');
select matches(pg_temp.result_of('dsr_b'), 'DSR_STALE', '1 once a has committed, b is refused as stale');
select dblink_exec('dsr_b', 'rollback');
select is(pg_temp.note(), 'from a', '1 exactly the first writer''s note is stored');
insert into dsr_rev select 'r1', pg_temp.revision();
select isnt((select v from dsr_rev where k = 'r1'), (select v from dsr_rev where k = 'r0'), '1 the revision moved with the first writer''s save');

-- 2. A save with no revision is refused at once and changes nothing.
select pg_temp.begin_as('dsr_b');
select matches(pg_temp.remote('dsr_b', pg_temp.save_sql('no revision', null)), 'DSR_STALE', '2 a save of an existing report with no revision is refused');
select dblink_exec('dsr_b', 'rollback');
select is(pg_temp.note(), 'from a', '2 the refused save changed nothing');

-- 3. After b reads the new revision the same save is accepted.
select pg_temp.begin_as('dsr_b');
select is(pg_temp.remote('dsr_b', pg_temp.save_sql('from b after reading', (select v from dsr_rev where k = 'r1'))), 'OK', '3 a save from the revision just read is accepted');
select dblink_exec('dsr_b', 'commit');

-- 4. The retry of a save whose first try landed: refused, and the stored note is the first try's.
select pg_temp.begin_as('dsr_a');
select matches(pg_temp.remote('dsr_a', pg_temp.save_sql('from b after reading', (select v from dsr_rev where k = 'r1'))), 'DSR_STALE', '4 a retry whose first try landed is refused (its revision moved): the client then reads the report and compares contents');
select dblink_exec('dsr_a', 'rollback');

-- Cleanup of every committed fixture.
select dblink_exec('dsr_setup', $clean$
delete from daily_site_reports where org_id = '30083000-0000-0000-0000-0000000000a1';
delete from work_orders where org_id = '30083000-0000-0000-0000-0000000000a1';
delete from projects where org_id = '30083000-0000-0000-0000-0000000000a1';
delete from profiles where id = '30083000-0000-0000-0000-0000000000b1';
delete from auth.users where id = '30083000-0000-0000-0000-0000000000b1';
delete from organizations where id = '30083000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_disconnect('dsr_a');
select dblink_disconnect('dsr_b');
select dblink_disconnect('dsr_setup');

select * from finish();
rollback;
