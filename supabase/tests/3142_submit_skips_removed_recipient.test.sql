-- 3142_submit_skips_removed_recipient.test.sql (#2490)
-- A submit for approval goes through when a member who would be told is removed at that same moment.
-- Independent sessions over dblink (pattern: 3012_request_one_requester_race.test.sql). The removal is open and not committed when the
-- submit starts, so the submit still finds the member in its recipient list. The submit waits, the removal commits, the submit ends.
--   1 a purchase request   2 an expense claim   3 who may read the notices, and a recipient of another organisation
-- Fixtures use the 31420000- prefix. The pre-clean and the cleanup remove them.
-- Run (coordinator, under the DB lock, test box): scripts/with-db-lock.sh supabase test db supabase/tests/3142_submit_skips_removed_recipient.test.sql
-- MUTATION: remove the "for key share" line and its return from notify_workflow_user -> both 'the submit is accepted' assertions go red
-- with a foreign key error on notifications. Remove "for key share" alone -> the same.
begin;
select plan(19);
create extension if not exists dblink with schema extensions;

select dblink_connect('sub_setup', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('sub_remover', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('sub_requester', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));

select dblink_exec('sub_setup', $clean$
do $do$
declare r record; v_blocked int; v_pass int := 0;
begin
  loop
    v_blocked := 0;
    for r in select c.table_name from information_schema.columns c
               join pg_tables t on t.schemaname = 'public' and t.tablename = c.table_name
              where c.table_schema = 'public' and c.column_name = 'org_id' and c.table_name <> 'organizations' loop
      begin
        execute format('delete from public.%I where org_id in (%L, %L)', r.table_name, '31420000-0000-0000-0000-0000000000a1', '31420000-0000-0000-0000-0000000000a2');
      exception when foreign_key_violation then v_blocked := v_blocked + 1;
      end;
    end loop;
    v_pass := v_pass + 1;
    exit when v_blocked = 0 or v_pass > 10;
  end loop;
  delete from public.organizations where id in ('31420000-0000-0000-0000-0000000000a1', '31420000-0000-0000-0000-0000000000a2');
  delete from auth.users where id in ('31420000-0000-0000-0000-0000000000b1', '31420000-0000-0000-0000-0000000000b2', '31420000-0000-0000-0000-0000000000b3', '31420000-0000-0000-0000-0000000000b4', '31420000-0000-0000-0000-0000000000b5', '31420000-0000-0000-0000-0000000000b6', '31420000-0000-0000-0000-0000000000b7');
end $do$;
$clean$);
select dblink_exec('sub_setup', $fix$
insert into organizations (id, name, default_currency) values ('31420000-0000-0000-0000-0000000000a1', '3142 org', 'USD'), ('31420000-0000-0000-0000-0000000000a2', '3142 other org', 'USD');
insert into auth.users (id, email) values
  ('31420000-0000-0000-0000-0000000000b1', '3142-requester@example.invalid'),
  ('31420000-0000-0000-0000-0000000000b2', '3142-admin@example.invalid'),
  ('31420000-0000-0000-0000-0000000000b3', '3142-finance@example.invalid'),
  ('31420000-0000-0000-0000-0000000000b4', '3142-removed-1@example.invalid'),
  ('31420000-0000-0000-0000-0000000000b5', '3142-removed-2@example.invalid'),
  ('31420000-0000-0000-0000-0000000000b6', '3142-bystander@example.invalid'),
  ('31420000-0000-0000-0000-0000000000b7', '3142-other@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31420000-0000-0000-0000-0000000000b1', '31420000-0000-0000-0000-0000000000a1', '3142 Requester', '3142-requester@example.invalid', 'Engineer', 'active'),
  ('31420000-0000-0000-0000-0000000000b2', '31420000-0000-0000-0000-0000000000a1', '3142 Admin', '3142-admin@example.invalid', 'Admin', 'active'),
  ('31420000-0000-0000-0000-0000000000b3', '31420000-0000-0000-0000-0000000000a1', '3142 Finance', '3142-finance@example.invalid', 'Finance', 'active'),
  ('31420000-0000-0000-0000-0000000000b4', '31420000-0000-0000-0000-0000000000a1', '3142 Removed One', '3142-removed-1@example.invalid', 'Project Manager', 'active'),
  ('31420000-0000-0000-0000-0000000000b5', '31420000-0000-0000-0000-0000000000a1', '3142 Removed Two', '3142-removed-2@example.invalid', 'Executive', 'active'),
  ('31420000-0000-0000-0000-0000000000b6', '31420000-0000-0000-0000-0000000000a1', '3142 Bystander', '3142-bystander@example.invalid', 'Engineer', 'active'),
  ('31420000-0000-0000-0000-0000000000b7', '31420000-0000-0000-0000-0000000000a2', '3142 Other Org', '3142-other@example.invalid', 'Executive', 'active');
insert into projects (id, org_id, name, status) values ('31420000-0000-0000-0000-0000000000c1', '31420000-0000-0000-0000-0000000000a1', '3142 project', 'Ongoing Project');
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, budget_category) values
  ('31420000-0000-0000-0000-0000000000d1', '31420000-0000-0000-0000-0000000000a1', '3142 purchase', '31420000-0000-0000-0000-0000000000c1', '31420000-0000-0000-0000-0000000000b1', 'Draft', 10, 'Materials');
insert into expense_claims (id, org_id, kind, claimant_id, title, amount, status) values
  ('31420000-0000-0000-0000-0000000000d2', '31420000-0000-0000-0000-0000000000a1', 'advance', '31420000-0000-0000-0000-0000000000b1', '3142 advance', 300, 'Draft');
$fix$);

create function pg_temp.begin_as(p_conn text, p_user text) returns void language plpgsql as $$
begin
  perform dblink_exec(p_conn, format('begin; set local role authenticated; set local request.jwt.claims = ''{"sub":"%s","role":"authenticated"}''', p_user));
end $$;
-- True once the backend waits on another transaction.
create function pg_temp.waits_on_lock(p_pid int) returns boolean language plpgsql as $$
declare i int := 0;
begin
  while i < 200 loop
    if exists (select 1 from pg_stat_activity where pid = p_pid and wait_event_type = 'Lock' and wait_event in ('transactionid', 'tuple')) then return true; end if;
    perform pg_sleep(0.05); i := i + 1;
  end loop;
  return false;
end $$;
-- The error text of the statement that was sent ('OK' when it succeeded).
create function pg_temp.outcome(p_conn text) returns text language plpgsql as $$
declare v_err text;
begin
  perform 1 from dblink_get_result(p_conn, false) as t(r text);
  v_err := dblink_error_message(p_conn);
  perform count(*) from dblink_get_result(p_conn, false) as t(r text);
  return v_err;
end $$;
create function pg_temp.value_of(p_sql text) returns text language sql as $$ select v from dblink('sub_setup', p_sql) as t(v text) $$;
-- The recipients of one record's notices, by the last two characters of their id, one entry per notice.
create function pg_temp.told(p_entity text) returns text language sql as $$
  select pg_temp.value_of(format('select string_agg(right(owner_id::text, 2), '','' order by owner_id) from notifications where metadata->''entity''->>''id'' = %L', p_entity)) $$;
-- How many of the purchase's notices this person reads under row-level security.
create function pg_temp.reads_as(p_user text) returns bigint language plpgsql as $$
declare v_n bigint;
begin
  perform pg_temp.begin_as('sub_requester', p_user);
  select n into v_n from dblink('sub_requester', $q$select count(*) from notifications where metadata->'entity'->>'id' = '31420000-0000-0000-0000-0000000000d1'$q$) as t(n bigint);
  perform dblink_exec('sub_requester', 'rollback');
  return v_n;
end $$;
create temp table sub_pid as select pid from dblink('sub_requester', 'select pg_backend_pid()') as t(pid int);

-- 1. A purchase request.
select dblink_exec('sub_remover', 'begin');
select is(dblink_exec('sub_remover', $q$delete from auth.users where id = '31420000-0000-0000-0000-0000000000b4'$q$), 'DELETE 1', '1 an administrator removes an approver (transaction still open)');
select pg_temp.begin_as('sub_requester', '31420000-0000-0000-0000-0000000000b1');
select dblink_send_query('sub_requester', $q$select public.transition_procurement('31420000-0000-0000-0000-0000000000d1', 'Requested')::text$q$);
select ok(pg_temp.waits_on_lock((select pid from sub_pid)), '1 the submit of a purchase request reaches the member who is being removed and waits');
select is(dblink_exec('sub_remover', 'commit'), 'COMMIT', '1 the removal is stored');
select is(pg_temp.outcome('sub_requester'), 'OK', '1 the submit is accepted');
select dblink_exec('sub_requester', 'commit');
select is(pg_temp.value_of($q$select status::text from procurements where id = '31420000-0000-0000-0000-0000000000d1'$q$), 'Requested', '1 the submit is stored');
select is(pg_temp.told('31420000-0000-0000-0000-0000000000d1'), 'b2,b3,b5', '1 every other approver is told once, and nobody else');

-- 2. An expense claim. The second member holds the notice of the purchase, and a member with notices cannot be removed, so it goes first.
select dblink_exec('sub_setup', $q$delete from email_outbox where recipient_id = '31420000-0000-0000-0000-0000000000b5'; delete from notifications where owner_id = '31420000-0000-0000-0000-0000000000b5'$q$);
select dblink_exec('sub_remover', 'begin');
select is(dblink_exec('sub_remover', $q$delete from auth.users where id = '31420000-0000-0000-0000-0000000000b5'$q$), 'DELETE 1', '2 an administrator removes an approver (transaction still open)');
select pg_temp.begin_as('sub_requester', '31420000-0000-0000-0000-0000000000b1');
select dblink_send_query('sub_requester', $q$select public.transition_expense_claim('31420000-0000-0000-0000-0000000000d2', 'Submitted')::text$q$);
select ok(pg_temp.waits_on_lock((select pid from sub_pid)), '2 the submit of an expense claim reaches the member who is being removed and waits');
select is(dblink_exec('sub_remover', 'commit'), 'COMMIT', '2 the removal is stored');
select is(pg_temp.outcome('sub_requester'), 'OK', '2 the submit is accepted');
select dblink_exec('sub_requester', 'commit');
select is(pg_temp.value_of($q$select status::text from expense_claims where id = '31420000-0000-0000-0000-0000000000d2'$q$), 'Submitted', '2 the submit is stored');
select is(pg_temp.told('31420000-0000-0000-0000-0000000000d2'), 'b2,b3', '2 every other approver is told once, and nobody else');

-- 3. Who may read the notices. Each person reads only their own.
select is(pg_temp.reads_as('31420000-0000-0000-0000-0000000000b3'), 1::bigint, '3 an approver who was told reads one notice');
select is(pg_temp.reads_as('31420000-0000-0000-0000-0000000000b1'), 0::bigint, '3 the requester reads no approver notice');
select is(pg_temp.reads_as('31420000-0000-0000-0000-0000000000b6'), 0::bigint, '3 a member below approval rank reads none');
select is(pg_temp.reads_as('31420000-0000-0000-0000-0000000000b7'), 0::bigint, '3 an executive of another organisation reads none');
select dblink_exec('sub_setup', $q$do $do$ begin
  perform public.notify_workflow_user('31420000-0000-0000-0000-0000000000a1', '31420000-0000-0000-0000-0000000000b7', '3142 probe', '', 'info', 'procurement_case', '31420000-0000-0000-0000-0000000000d1', '3142 purchase');
end $do$$q$);
select is(pg_temp.value_of($q$select count(*)::text from notifications where owner_id = '31420000-0000-0000-0000-0000000000b7'$q$), '0', '3 a recipient of another organisation is not told');
select ok(not has_function_privilege('authenticated', 'public.notify_workflow_user(uuid,uuid,text,text,text,text,uuid,text,text)', 'EXECUTE'), '3 a signed-in person still cannot call the function');
select ok(not has_function_privilege('anon', 'public.notify_workflow_user(uuid,uuid,text,text,text,text,uuid,text,text)', 'EXECUTE'), '3 nor can a visitor');

select dblink_exec('sub_setup', $clean$
do $do$
declare r record; v_blocked int; v_pass int := 0;
begin
  loop
    v_blocked := 0;
    for r in select c.table_name from information_schema.columns c
               join pg_tables t on t.schemaname = 'public' and t.tablename = c.table_name
              where c.table_schema = 'public' and c.column_name = 'org_id' and c.table_name <> 'organizations' loop
      begin
        execute format('delete from public.%I where org_id in (%L, %L)', r.table_name, '31420000-0000-0000-0000-0000000000a1', '31420000-0000-0000-0000-0000000000a2');
      exception when foreign_key_violation then v_blocked := v_blocked + 1;
      end;
    end loop;
    v_pass := v_pass + 1;
    exit when v_blocked = 0 or v_pass > 10;
  end loop;
  delete from public.organizations where id in ('31420000-0000-0000-0000-0000000000a1', '31420000-0000-0000-0000-0000000000a2');
  delete from auth.users where id in ('31420000-0000-0000-0000-0000000000b1', '31420000-0000-0000-0000-0000000000b2', '31420000-0000-0000-0000-0000000000b3', '31420000-0000-0000-0000-0000000000b4', '31420000-0000-0000-0000-0000000000b5', '31420000-0000-0000-0000-0000000000b6', '31420000-0000-0000-0000-0000000000b7');
end $do$;
$clean$);
select dblink_disconnect('sub_requester');
select dblink_disconnect('sub_remover');
select dblink_disconnect('sub_setup');

select * from finish();
rollback;
