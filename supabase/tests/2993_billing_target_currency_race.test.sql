-- 2993_billing_target_currency_race.test.sql — migration 2993: the billing target currency rule holds between concurrent writers (#3563 under #3551).
-- set_billing_plan_settings and set_billing_plan_month_target take one org-scoped advisory transaction lock before they read. Without it two calls
-- both read the old state and both win, and a month target can be created while the default is cleared or relabelled.
-- Real sessions over dblink, because the race exists only between committed transactions. Sessions: setup (autocommit fixtures and reads),
-- a and b (two Finance users of one organisation) and c (a Finance user of another organisation).
--   1 two first writers with different currencies: b waits on a; after a commits, exactly one currency (a's) is stored and b is refused;
--   2 a month target is created while the default target is cleared: b waits, then keeps the currency for the month target (no orphan);
--   3 a relabel is refused while a month amount remains;
--   4 a month target is cleared while a relabel is requested: b waits, then the relabel is accepted because nothing remains;
--   5 another organisation is not blocked by a's open transaction.
-- Committed fixtures use the 29933000- id prefix; the pre-clean at the top and the cleanup at the end remove them (a mid-run failure heals on the next run).
-- Run (coordinator, under the DB lock): scripts/with-db-lock.sh supabase test db supabase/tests/2993_billing_target_currency_race.test.sql
-- MUTATION (2993): delete the pg_advisory_xact_lock line from set_billing_plan_settings or set_billing_plan_month_target -> 'waits' assertions go red.
begin;
select plan(14);
create extension if not exists dblink with schema extensions;

select dblink_connect('btr_setup', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('btr_a', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('btr_b', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_connect('btr_c', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));

-- Pre-clean, then fixtures committed through the setup session.
select dblink_exec('btr_setup', $clean$
delete from billing_plan_month_targets where org_id in ('29933000-0000-0000-0000-0000000000a1', '29933000-0000-0000-0000-0000000000a2');
delete from org_billing_plan_settings where org_id in ('29933000-0000-0000-0000-0000000000a1', '29933000-0000-0000-0000-0000000000a2');
delete from profiles where id in ('29933000-0000-0000-0000-0000000000b1', '29933000-0000-0000-0000-0000000000b2', '29933000-0000-0000-0000-0000000000b3');
delete from auth.users where id in ('29933000-0000-0000-0000-0000000000b1', '29933000-0000-0000-0000-0000000000b2', '29933000-0000-0000-0000-0000000000b3');
delete from organizations where id in ('29933000-0000-0000-0000-0000000000a1', '29933000-0000-0000-0000-0000000000a2');
$clean$);
select dblink_exec('btr_setup', $fix$
insert into organizations (id, name, default_currency, default_timezone) values
  ('29933000-0000-0000-0000-0000000000a1', 'BTR Org A', 'IDR', 'UTC'), ('29933000-0000-0000-0000-0000000000a2', 'BTR Org B', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('29933000-0000-0000-0000-0000000000b1', 'btr-a1@example.invalid'), ('29933000-0000-0000-0000-0000000000b2', 'btr-a2@example.invalid'), ('29933000-0000-0000-0000-0000000000b3', 'btr-b1@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29933000-0000-0000-0000-0000000000b1', '29933000-0000-0000-0000-0000000000a1', 'BTR Finance A1', 'btr-a1@example.invalid', 'Finance', 'active'),
  ('29933000-0000-0000-0000-0000000000b2', '29933000-0000-0000-0000-0000000000a1', 'BTR Finance A2', 'btr-a2@example.invalid', 'Finance', 'active'),
  ('29933000-0000-0000-0000-0000000000b3', '29933000-0000-0000-0000-0000000000a2', 'BTR Finance B1', 'btr-b1@example.invalid', 'Finance', 'active');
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
-- Open a transaction on a remote session as a signed-in user.
create function pg_temp.begin_as(p_conn text, p_user text) returns void language plpgsql as $$
begin
  perform dblink_exec(p_conn, 'begin; set local role authenticated; set local request.jwt.claims = ''{"sub":"29933000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}''');
end $$;
-- True once the backend is waiting on an advisory lock.
create function pg_temp.waits_on_advisory(p_pid int) returns boolean language plpgsql as $$
declare i int := 0;
begin
  while i < 200 loop
    if exists (select 1 from pg_stat_activity where pid = p_pid and wait_event_type = 'Lock' and wait_event = 'advisory') then return true; end if;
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
create function pg_temp.stored(p_org text) returns text language plpgsql as $$
begin
  return (select coalesce(t.cur, '-') || ' ' || coalesce(t.amt, '-') || ' months=' || t.months from dblink('btr_setup', format($q$
    select (select target_currency from org_billing_plan_settings where org_id = %L),
           (select monthly_target::text from org_billing_plan_settings where org_id = %L),
           (select count(*) from billing_plan_month_targets where org_id = %L)$q$, p_org, p_org, p_org)) as t(cur text, amt text, months bigint));
end $$;

create temp table btr_pid as
  select (select pid from dblink('btr_a', 'select pg_backend_pid()') as t(pid int)) as a,
         (select pid from dblink('btr_b', 'select pg_backend_pid()') as t(pid int)) as b;

-- 1. Two first writers, two currencies.
select pg_temp.begin_as('btr_a', 'b1');
select is(pg_temp.remote('btr_a', $q$select (public.set_billing_plan_settings(1000, 'IDR', false)).monthly_target::text$q$), 'OK', 'a: the first writer sets 1000 IDR and keeps its transaction open');
select pg_temp.begin_as('btr_b', 'b2');
select dblink_send_query('btr_b', $q$select (public.set_billing_plan_settings(1000, 'USD', false)).monthly_target::text$q$);
select ok(pg_temp.waits_on_advisory((select b from btr_pid)), '1 the second writer of the same organisation waits on the organisation lock');
select dblink_exec('btr_a', 'commit');
select matches(pg_temp.result_of('btr_b'), 'currency of an existing target cannot be changed', '1 the second writer is refused: one currency won');
select dblink_exec('btr_b', 'rollback');
select is(pg_temp.stored('29933000-0000-0000-0000-0000000000a1'), 'IDR 1000.00 months=0', '1 exactly the first writer''s currency and amount are stored');

-- 2. A month target is created while the default target is cleared.
select pg_temp.begin_as('btr_a', 'b1');
select is(pg_temp.remote('btr_a', $q$select public.set_billing_plan_month_target(date '2026-12-01', 500)::text$q$), 'OK', 'a: a month target is created and the transaction stays open');
select pg_temp.begin_as('btr_b', 'b2');
select dblink_send_query('btr_b', $q$select (public.set_billing_plan_settings(null, null, false)).target_currency$q$);
select ok(pg_temp.waits_on_advisory((select b from btr_pid)), '2 clearing the default target waits for the month target writer');
select dblink_exec('btr_a', 'commit');
select is(pg_temp.result_of('btr_b'), 'IDR|OK', '2 the clear then sees the month target and keeps the currency for it');
select dblink_exec('btr_b', 'commit');
select is(pg_temp.stored('29933000-0000-0000-0000-0000000000a1'), 'IDR - months=1', '2 the month target is not orphaned: currency kept, default amount cleared');

-- 3. A relabel is refused while a month amount remains.
select pg_temp.begin_as('btr_a', 'b1');
select matches(pg_temp.remote('btr_a', $q$select (public.set_billing_plan_settings(100, 'USD', false)).monthly_target::text$q$), 'currency of an existing target cannot be changed', '3 a relabel is refused while a month amount remains');
select dblink_exec('btr_a', 'rollback');

-- 4. A month target is cleared while a relabel is requested.
select pg_temp.begin_as('btr_a', 'b1');
select is(pg_temp.remote('btr_a', $q$select public.set_billing_plan_month_target(date '2026-12-01', null)::text$q$), 'OK', 'a: the last month target is cleared and the transaction stays open');
select pg_temp.begin_as('btr_b', 'b2');
select dblink_send_query('btr_b', $q$select (public.set_billing_plan_settings(100, 'USD', false)).target_currency$q$);
select ok(pg_temp.waits_on_advisory((select b from btr_pid)), '4 the relabel waits for the month target writer');
select dblink_exec('btr_a', 'commit');
select is(pg_temp.result_of('btr_b'), 'USD|OK', '4 once nothing remains the relabel is accepted: serial order, one winner');
select dblink_exec('btr_b', 'commit');

-- 5. Another organisation is independent of an open transaction in this one.
select pg_temp.begin_as('btr_a', 'b1');
select pg_temp.remote('btr_a', $q$select (public.set_billing_plan_settings(200, 'USD', false)).monthly_target::text$q$);
select pg_temp.begin_as('btr_c', 'b3');
select dblink_exec('btr_c', 'set local statement_timeout = ''5s''');
select is(pg_temp.remote('btr_c', $q$select (public.set_billing_plan_settings(5, 'EUR', false)).target_currency$q$), 'OK', '5 a writer in another organisation is not blocked by the open transaction');
select dblink_exec('btr_c', 'commit');
select is(pg_temp.stored('29933000-0000-0000-0000-0000000000a2'), 'EUR 5.00 months=0', '5 the other organisation keeps its own currency');
select dblink_exec('btr_a', 'rollback');

-- Cleanup of every committed fixture.
select dblink_exec('btr_setup', $clean$
delete from billing_plan_month_targets where org_id in ('29933000-0000-0000-0000-0000000000a1', '29933000-0000-0000-0000-0000000000a2');
delete from org_billing_plan_settings where org_id in ('29933000-0000-0000-0000-0000000000a1', '29933000-0000-0000-0000-0000000000a2');
delete from profiles where id in ('29933000-0000-0000-0000-0000000000b1', '29933000-0000-0000-0000-0000000000b2', '29933000-0000-0000-0000-0000000000b3');
delete from auth.users where id in ('29933000-0000-0000-0000-0000000000b1', '29933000-0000-0000-0000-0000000000b2', '29933000-0000-0000-0000-0000000000b3');
delete from organizations where id in ('29933000-0000-0000-0000-0000000000a1', '29933000-0000-0000-0000-0000000000a2');
$clean$);
select dblink_disconnect('btr_a');
select dblink_disconnect('btr_b');
select dblink_disconnect('btr_c');
select dblink_disconnect('btr_setup');

select * from finish();
rollback;
