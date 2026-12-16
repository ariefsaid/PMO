-- 3011_answer_missing_material_race.test.sql — migration 3011: concurrent retries and concurrent answers notify once (#3564).
-- Independent sessions over dblink (pattern: 3008_dsr_stale_write_race.test.sql). Sessions: setup (autocommit fixtures and reads), a and b.
--   1 the requester's request is sent from two sessions at once with the same request id: b WAITS on the advisory lock until a commits, then returns 0; each maintainer has exactly one notification;
--   2 two maintainers answer the same request at once: the second WAITS on the first, then returns 0; the requester has exactly one answer notification and one stored link.
-- Fixtures use the 30101000- prefix; the pre-clean at the top and the cleanup at the end remove them.
-- Run (coordinator, under the DB lock, test box): scripts/with-db-lock.sh supabase test db supabase/tests/3011_answer_missing_material_race.test.sql
-- MUTATION: delete the pg_advisory_xact_lock line from request_missing_material -> the first wait assertion goes red (b does not wait) and the notification count goes red;
-- delete `on conflict (org_id, request_id) do nothing` from answer_missing_material -> the second b result goes red (unique violation instead of 0).
begin;
select plan(8);
create extension if not exists dblink with schema extensions;

select dblink_connect('amm_setup', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('amm_a', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('amm_b', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));

select dblink_exec('amm_setup', $clean$
delete from notifications where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from material_request_answers where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from missing_material_requests where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from stock_items where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from stock_units where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from profiles where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from auth.users where id in ('30101000-0000-0000-0000-0000000000b1', '30101000-0000-0000-0000-0000000000b3', '30101000-0000-0000-0000-0000000000b4');
delete from organizations where id = '30101000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_exec('amm_setup', $fix$
insert into organizations (id, name, default_currency, default_timezone) values ('30101000-0000-0000-0000-0000000000a1', 'AMM Race Org', 'USD', 'UTC');
insert into auth.users (id, email) values ('30101000-0000-0000-0000-0000000000b1', 'amm-race-eng@example.invalid'), ('30101000-0000-0000-0000-0000000000b3', 'amm-race-pm@example.invalid'), ('30101000-0000-0000-0000-0000000000b4', 'amm-race-admin@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30101000-0000-0000-0000-0000000000b1', '30101000-0000-0000-0000-0000000000a1', 'AMM Race Requester', 'amm-race-eng@example.invalid', 'Engineer', 'active'),
  ('30101000-0000-0000-0000-0000000000b3', '30101000-0000-0000-0000-0000000000a1', 'AMM Race PM', 'amm-race-pm@example.invalid', 'Project Manager', 'active'),
  ('30101000-0000-0000-0000-0000000000b4', '30101000-0000-0000-0000-0000000000a1', 'AMM Race Admin', 'amm-race-admin@example.invalid', 'Admin', 'active');
insert into stock_units (id, org_id, code, name, whole_only) values ('30101000-0000-0000-0000-0000000000d1', '30101000-0000-0000-0000-0000000000a1', 'EA', 'Each', true);
insert into stock_items (id, org_id, code, name, unit_id) values ('30101000-0000-0000-0000-0000000000e1', '30101000-0000-0000-0000-0000000000a1', 'ELB-2', 'Galvanised elbow 2 in', '30101000-0000-0000-0000-0000000000d1');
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
create function pg_temp.begin_as(p_conn text, p_user text) returns void language plpgsql as $$
begin
  perform dblink_exec(p_conn, format('begin; set local role authenticated; set local request.jwt.claims = ''{"sub":"%s","role":"authenticated"}''', p_user));
end $$;
-- True once the backend waits on another transaction (a row, a transaction id or an advisory lock).
create function pg_temp.waits_on_lock(p_pid int) returns boolean language plpgsql as $$
declare i int := 0;
begin
  while i < 200 loop
    if exists (select 1 from pg_stat_activity where pid = p_pid and wait_event_type = 'Lock' and wait_event in ('transactionid', 'tuple', 'advisory')) then return true; end if;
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
create function pg_temp.count_of(p_sql text) returns bigint language sql as $$ select n from dblink('amm_setup', p_sql) as t(n bigint) $$;
create temp table amm_pid as
  select (select pid from dblink('amm_a', 'select pg_backend_pid()') as t(pid int)) as a,
         (select pid from dblink('amm_b', 'select pg_backend_pid()') as t(pid int)) as b;

-- 1. The same request, sent twice at once by the requester.
select pg_temp.begin_as('amm_a', '30101000-0000-0000-0000-0000000000b1');
select pg_temp.begin_as('amm_b', '30101000-0000-0000-0000-0000000000b1');
select is(pg_temp.remote('amm_a', $q$select public.request_missing_material('30101000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', null, null, null)$q$), 'OK', 'a: the first send is accepted (transaction still open)');
select dblink_send_query('amm_b', $q$select public.request_missing_material('30101000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', null, null, null)$q$);
select ok(pg_temp.waits_on_lock((select b from amm_pid)), '1 the second send of the same request waits on the requester''s advisory lock');
select dblink_exec('amm_a', 'commit');
select is(pg_temp.result_of('amm_b'), '0|OK', '1 once a has committed, b adds nothing (returns 0)');
select dblink_exec('amm_b', 'commit');
select is(pg_temp.count_of($q$select count(*) from notifications where metadata->>'request_id' = '30101000-0000-0000-0000-0000000000f1' and metadata->>'kind' = 'missing_material'$q$), 2::bigint, '1 the PM and the Admin have one notification each, 2 in all');

-- 2. Two maintainers answer the same request at once.
select pg_temp.begin_as('amm_a', '30101000-0000-0000-0000-0000000000b3');
select pg_temp.begin_as('amm_b', '30101000-0000-0000-0000-0000000000b4');
select is(pg_temp.remote('amm_a', $q$select public.answer_missing_material('30101000-0000-0000-0000-0000000000f1', '30101000-0000-0000-0000-0000000000e1')$q$), 'OK', 'a: the first answer is accepted (transaction still open)');
select dblink_send_query('amm_b', $q$select public.answer_missing_material('30101000-0000-0000-0000-0000000000f1', '30101000-0000-0000-0000-0000000000e1')$q$);
select ok(pg_temp.waits_on_lock((select b from amm_pid)), '2 the second answer waits on the first');
select dblink_exec('amm_a', 'commit');
select is(pg_temp.result_of('amm_b'), '0|OK', '2 once a has committed, b adds nothing (returns 0)');
select dblink_exec('amm_b', 'commit');
select is(pg_temp.count_of($q$select (select count(*) from notifications where metadata->>'kind' = 'missing_material_answer' and org_id = '30101000-0000-0000-0000-0000000000a1') * 10 + (select count(*) from material_request_answers where org_id = '30101000-0000-0000-0000-0000000000a1')$q$), 11::bigint, '2 the requester has one answer notification and one stored link');

select dblink_exec('amm_setup', $clean$
delete from notifications where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from material_request_answers where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from missing_material_requests where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from stock_items where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from stock_units where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from profiles where org_id = '30101000-0000-0000-0000-0000000000a1';
delete from auth.users where id in ('30101000-0000-0000-0000-0000000000b1', '30101000-0000-0000-0000-0000000000b3', '30101000-0000-0000-0000-0000000000b4');
delete from organizations where id = '30101000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_disconnect('amm_a');
select dblink_disconnect('amm_b');
select dblink_disconnect('amm_setup');

select * from finish();
rollback;
