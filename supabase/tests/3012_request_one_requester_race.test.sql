-- 3012_request_one_requester_race.test.sql — two people sending one request id at once: one wins, the other is refused (#3564).
-- Independent sessions over dblink (pattern: 3011_answer_missing_material_race.test.sql). a and b are two different requesters of one organisation.
--   1 a sends request id R and stays open; b sends the same R and WAITS on the request lock; after a commits b is refused (42501); exactly one request exists, owned by a, one notification for the maintainer;
--   2 the maintainer's answer tells a only.
-- Fixtures use the 30102000- prefix; the pre-clean and the cleanup remove them.
-- Run (coordinator, under the DB lock, test box): scripts/with-db-lock.sh supabase test db supabase/tests/3012_request_one_requester_race.test.sql
-- MUTATION: delete the pg_advisory_xact_lock('missing_material_request:' ...) line -> the wait assertion goes red; delete the `requested_by <> v_uid` refusal -> the refusal assertion goes red.
begin;
select plan(7);
create extension if not exists dblink with schema extensions;

select dblink_connect('ror_setup', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('ror_a', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('ror_b', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));

select dblink_exec('ror_setup', $clean$
delete from notifications where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from material_request_answers where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from missing_material_requests where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from stock_items where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from stock_units where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from profiles where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from auth.users where id in ('30102000-0000-0000-0000-0000000000b1', '30102000-0000-0000-0000-0000000000b2', '30102000-0000-0000-0000-0000000000b3');
delete from organizations where id = '30102000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_exec('ror_setup', $fix$
insert into organizations (id, name, default_currency, default_timezone) values ('30102000-0000-0000-0000-0000000000a1', 'ROR Race Org', 'USD', 'UTC');
insert into auth.users (id, email) values ('30102000-0000-0000-0000-0000000000b1', 'ror-a@example.invalid'), ('30102000-0000-0000-0000-0000000000b2', 'ror-b@example.invalid'), ('30102000-0000-0000-0000-0000000000b3', 'ror-pm@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30102000-0000-0000-0000-0000000000b1', '30102000-0000-0000-0000-0000000000a1', 'ROR Race A', 'ror-a@example.invalid', 'Engineer', 'active'),
  ('30102000-0000-0000-0000-0000000000b2', '30102000-0000-0000-0000-0000000000a1', 'ROR Race B', 'ror-b@example.invalid', 'Engineer', 'active'),
  ('30102000-0000-0000-0000-0000000000b3', '30102000-0000-0000-0000-0000000000a1', 'ROR Race PM', 'ror-pm@example.invalid', 'Project Manager', 'active');
insert into stock_units (id, org_id, code, name, whole_only) values ('30102000-0000-0000-0000-0000000000d1', '30102000-0000-0000-0000-0000000000a1', 'EA', 'Each', true);
insert into stock_items (id, org_id, code, name, unit_id) values ('30102000-0000-0000-0000-0000000000e1', '30102000-0000-0000-0000-0000000000a1', 'ELB-2', 'Galvanised elbow 2 in', '30102000-0000-0000-0000-0000000000d1');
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
create function pg_temp.count_of(p_sql text) returns bigint language sql as $$ select n from dblink('ror_setup', p_sql) as t(n bigint) $$;
create temp table ror_pid as
  select (select pid from dblink('ror_a', 'select pg_backend_pid()') as t(pid int)) as a,
         (select pid from dblink('ror_b', 'select pg_backend_pid()') as t(pid int)) as b;

-- 1. Two requesters send the same request id at once.
select pg_temp.begin_as('ror_a', '30102000-0000-0000-0000-0000000000b1');
select pg_temp.begin_as('ror_b', '30102000-0000-0000-0000-0000000000b2');
select is(pg_temp.remote('ror_a', $q$select public.request_missing_material('30102000-0000-0000-0000-0000000000f1', 'Galvanised elbow 2 in', null, null, null)$q$), 'OK', 'a: the first requester''s send is accepted (transaction still open)');
select dblink_send_query('ror_b', $q$select public.request_missing_material('30102000-0000-0000-0000-0000000000f1', 'Something else', null, null, null)$q$);
select ok(pg_temp.waits_on_lock((select b from ror_pid)), '1 the second requester sending the same id waits on the request lock');
select dblink_exec('ror_a', 'commit');
select matches(pg_temp.result_of('ror_b'), 'this request could not be sent', '1 once a has committed, b is refused with the plain message');
select dblink_exec('ror_b', 'rollback');
select is(pg_temp.count_of($q$select (select count(*) from notifications where metadata->>'request_id' = '30102000-0000-0000-0000-0000000000f1' and metadata->>'kind' = 'missing_material') * 10 + (select count(*) from notifications where metadata->>'request_id' = '30102000-0000-0000-0000-0000000000f1' and metadata->>'requested_by' = '30102000-0000-0000-0000-0000000000b1')$q$), 11::bigint, '1 exactly one request exists for the id, owned by a');

-- 2. The maintainer's answer tells a only.
select pg_temp.begin_as('ror_a', '30102000-0000-0000-0000-0000000000b3');
select is(pg_temp.remote('ror_a', $q$select public.answer_missing_material('30102000-0000-0000-0000-0000000000f1', '30102000-0000-0000-0000-0000000000e1')$q$), 'OK', 'the maintainer answers the request');
select dblink_exec('ror_a', 'commit');
select is(pg_temp.count_of($q$select count(*) from notifications where metadata->>'kind' = 'missing_material_answer' and metadata->>'request_id' = '30102000-0000-0000-0000-0000000000f1' and owner_id = '30102000-0000-0000-0000-0000000000b1'$q$), 1::bigint, '2 the answer tells a');
select is(pg_temp.count_of($q$select count(*) from notifications where metadata->>'kind' = 'missing_material_answer' and org_id = '30102000-0000-0000-0000-0000000000a1' and owner_id <> '30102000-0000-0000-0000-0000000000b1'$q$), 0::bigint, '2 and nobody else');

select dblink_exec('ror_setup', $clean$
delete from notifications where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from material_request_answers where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from missing_material_requests where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from stock_items where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from stock_units where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from profiles where org_id = '30102000-0000-0000-0000-0000000000a1';
delete from auth.users where id in ('30102000-0000-0000-0000-0000000000b1', '30102000-0000-0000-0000-0000000000b2', '30102000-0000-0000-0000-0000000000b3');
delete from organizations where id = '30102000-0000-0000-0000-0000000000a1';
$clean$);
select dblink_disconnect('ror_a');
select dblink_disconnect('ror_b');
select dblink_disconnect('ror_setup');

select * from finish();
rollback;
