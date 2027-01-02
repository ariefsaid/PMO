-- 3226_labour_cost_days_at_once.test.sql — changes and refreshes at the same time. Migration under test: 3226.
-- Two dblink sessions work on one small organisation of their own, which this file saves, and deletes at its end and at its start.
-- password=postgres is the Supabase LOCAL default; this file only runs under `supabase test db`.
-- A lost mark never comes back, so the last reads are right only when the mark stayed. The minute job can run between two steps: it can
-- only finish the work of a mark that is there.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3226: delete every mark of the organisation (mut:own_marks) ... 'LCD-101 ...'   3226: pg_advisory_xact_lock in mut:refresh_lock ... 'LCD-103 ...'
--   3220: pg_advisory_xact_lock in mut:lock_no_queue ............. 'LCD-111 ...'   3225: drop mut:effect_lock ........................ 'LCD-110 ...'
--   3226: drop mut:mark_lock or mut:start_lock ................... 'LCD-104 ...'   3226: drop "for share" ........................... 'LCD-105 ...'
begin;
create extension if not exists pgtap;
create extension if not exists dblink with schema extensions;
select plan(30);
create function pg_temp.k(tail text) returns uuid language sql immutable as $$ select ('32261000-0000-0000-0000-' || lpad(tail, 12, '0'))::uuid $$;
select dblink_connect(c, format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user,
  coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432))) from unnest(array['one', 'two']) c;
-- runs a statement in a session; a refusal gives its code
create function pg_temp.run(c text, q text) returns text language plpgsql as $$
begin perform dblink_exec(c, 'do $x$ begin ' || q || '; end $x$'); return 'done'; exception when lock_not_available then return sqlstate; when others then return sqlerrm; end $$;
create function pg_temp.clean() returns text language sql as $$ select pg_temp.run('one', format('declare t regclass; begin set local session_replication_role = replica;
  for t in select a.attrelid::regclass from pg_attribute a join pg_class c on c.oid = a.attrelid where a.attname = ''org_id'' and c.relkind = ''r'' and c.relnamespace = ''public''::regnamespace loop
    execute format(''delete from %%s where org_id = %%L'', t, %1$L); end loop;
  delete from auth.users where id in (%2$L, %3$L); delete from organizations where id = %1$L; end', pg_temp.k('a'), pg_temp.k('a1'), pg_temp.k('a2'))) $$;
select is(pg_temp.clean(), 'done', 'LCD-100 nothing is left of an earlier run');
select is(pg_temp.run('one', format('set local session_replication_role = replica;
  insert into organizations (id, name, default_currency, default_timezone) values (%1$L, ''Labour days at once'', ''IDR'', ''UTC'');
  insert into auth.users (id, email) values (%2$L, ''labour-days@example.invalid'');
  insert into profiles (id, org_id, full_name, email, role, status) values (%2$L, %1$L, ''Person'', ''labour-days@example.invalid'', ''Engineer'', ''active'');
  insert into projects (id, org_id, code, pmo_project_number, name, status, currency, tax_treatment) values (%3$L, %1$L, ''LDA'', ''LDA'', ''Project'', ''Ongoing Project'', ''IDR'', ''exclusive'');
  insert into labour_cost_classes (id, org_id, code, name) values (%4$L, %1$L, ''direct'', ''Direct'');
  insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from) values (%1$L, ''role'', ''Engineer'', %4$L, ''hourly'', 100, ''2026-01-01'');
  insert into timesheets (id, org_id, user_id, week_start_date, status) values (%5$L, %1$L, %2$L, ''2026-10-05'', ''Approved''), (%6$L, %1$L, %2$L, ''2026-10-12'', ''Submitted'');
  insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours) values (%7$L, %1$L, %5$L, %3$L, ''2026-10-05'', 1), (%8$L, %1$L, %6$L, %3$L, ''2026-10-12'', 1);
  insert into labour_cost_settings (org_id, enabled, count_in_project_cost, count_from) values (%1$L, true, true, ''2026-01-01'');
  insert into labour_cost_days_stale (org_id, first_date, last_date) values (%1$L, ''-infinity'', ''infinity'')',
  pg_temp.k('a'), pg_temp.k('a1'), pg_temp.k('c1'), pg_temp.k('11'), pg_temp.k('31'), pg_temp.k('32'), pg_temp.k('41'), pg_temp.k('42'))), 'done', 'LCD-100 one timesheet is approved and one waits');
select pg_temp.run('one', 'perform labour_cost_days_refresh()');

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.k('a1'), 'role', 'authenticated')::text, true);
-- the answer, and what the lines add up to now
create function pg_temp.both() returns text language sql volatile as $$
  select (select round(amount, 2) from project_labour_cost_core(array[pg_temp.k('c1')], null, null)) || ' of ' || (select round(sum(amount), 2) from labour_cost_lines()) $$;
create function pg_temp.hours(p_id text, p_hours numeric) returns text language sql as $$ select format('update timesheet_entries set hours = %s where id = %L', p_hours, pg_temp.k(p_id)) $$;
create function pg_temp.status(p_id text, p_status text) returns text language sql as $$ select format('update timesheets set status = %L where id = %L', p_status, pg_temp.k(p_id)) $$;
create function pg_temp.counting(p_from date) returns text language sql as
  $$ select format('update labour_cost_settings set count_in_project_cost = %2$L, count_from = %3$L where org_id = %1$L', pg_temp.k('a'), p_from is not null, p_from) $$;
select is(pg_temp.both(), '100.00 of 100.00', 'LCD-100 the first refresh');
select dblink_exec(c, 'set lock_timeout = ''300ms''') from unnest(array['one', 'two']) c;

-- A change commits while a refresh runs. Session two holds the day row, so the refresh has read the marks and the hours, and waits to write.
select is(pg_temp.run('one', pg_temp.hours('41', 2)), 'done', 'LCD-101 a change is marked before the refresh');
select dblink_exec('two', 'begin');
select is(pg_temp.run('two', format('perform 1 from labour_cost_days where project_id = %L for update; ', pg_temp.k('c1')) || pg_temp.hours('41', 3)), 'done', 'LCD-101 another change of the same day is not saved yet');
select dblink_exec('one', 'set lock_timeout = 0');
select dblink_send_query('one', 'select labour_cost_days_refresh()::text');
select pg_sleep(0.3);
select is(dblink_is_busy('one'), 1, 'LCD-101 the refresh runs');
select dblink_exec('two', 'commit');
select is((select count(*) from dblink_get_result('one') as t(x text)), 1::bigint, 'LCD-101 the refresh ends after the change is saved');
select count(*) from dblink_get_result('one') as t(x text);
select is(pg_temp.both(), '300.00 of 300.00', 'LCD-101 the change that came in while the refresh ran is still marked');
select pg_temp.run('one', 'perform labour_cost_days_refresh()');
select is(pg_temp.both(), '300.00 of 300.00', 'LCD-101 and the next refresh takes it in');

-- A change that is not saved yet when the refresh ends.
select dblink_exec('two', 'begin');
select pg_temp.run('two', pg_temp.hours('41', 4));
select is(pg_temp.run('one', 'perform labour_cost_days_refresh()'), 'done', 'LCD-102 a refresh does not wait for a change');
select dblink_exec('two', 'commit');
select is(pg_temp.both(), '400.00 of 400.00', 'LCD-102 and the change is marked when it is saved');

-- Two refreshes at once. Session one has not ended its transaction.
select dblink_exec('one', 'set lock_timeout = ''300ms''');
select dblink_exec('one', 'begin');
select pg_temp.run('one', 'perform labour_cost_days_refresh()');
select is(pg_temp.run('two', pg_temp.hours('41', 5) || '; perform labour_cost_days_refresh()'), 'done', 'LCD-103 a second refresh does not wait for the first');
select dblink_exec('one', 'commit');
select is(pg_temp.both(), '500.00 of 500.00', 'LCD-103 and the answer is right');

-- Counting starts while a change is not saved. The change saw counting off and marked nothing, so the start waits for it.
select pg_temp.run('one', pg_temp.counting(null));
select dblink_exec('two', 'begin');
select pg_temp.run('two', pg_temp.hours('41', 6));
select is(pg_temp.run('one', pg_temp.counting('2026-01-01')), '55P03', 'LCD-104 the start of counting waits for a change that is not saved');
select dblink_exec('two', 'commit');
select pg_temp.run('one', pg_temp.counting('2026-01-01'));
select pg_temp.run('one', 'perform labour_cost_days_refresh()');
select is(pg_temp.both(), '600.00 of 600.00', 'LCD-104 and then holds it');

-- A transaction with one snapshot, from before counting starts.
select pg_temp.run('one', pg_temp.counting(null));
select dblink_exec('two', 'begin isolation level repeatable read');
select pg_temp.run('two', 'perform 1 from labour_cost_settings');
select pg_temp.run('one', pg_temp.counting('2026-01-01') || '; perform labour_cost_days_refresh()');
select pg_temp.run('two', pg_temp.hours('41', 7));
select dblink_exec('two', 'commit');
select is(pg_temp.both(), '700.00 of 700.00', 'LCD-107 its change is marked, although it saw counting off');
select pg_temp.run('one', pg_temp.hours('41', 6) || '; perform labour_cost_days_refresh()');

-- An approval while the hours of that timesheet change.
select dblink_exec('two', 'begin');
select pg_temp.run('two', pg_temp.hours('42', 2));
select is(pg_temp.run('one', pg_temp.status('32', 'Approved')), '55P03', 'LCD-105 the approval waits for hours that are not saved');
select dblink_exec('two', 'commit');
select pg_temp.run('one', pg_temp.status('32', 'Approved') || '; perform labour_cost_days_refresh()');
select is(pg_temp.both(), '800.00 of 800.00', 'LCD-105 and then holds them');

-- One snapshot, from before counting starts: an emptied table is marked, and the refresh is refused. The table is a stand-in with the same
-- trigger, because this file's own reads keep the real tables locked.
select pg_temp.run('one', pg_temp.counting(null));
select dblink_exec('two', 'begin isolation level repeatable read');
select pg_temp.run('two', 'perform 1 from labour_cost_settings');
select pg_temp.run('one', pg_temp.counting('2026-01-01') || '; perform labour_cost_days_refresh()');
select is(pg_temp.run('two', format('create temp table emptied (); create trigger t after truncate on emptied for each statement execute function public.labour_cost_days_mark(); truncate emptied; if not exists (select 1 from labour_cost_days_stale where org_id = %L) then raise exception ''no mark''; end if', pg_temp.k('a'))), 'done', 'LCD-108 an emptied table is marked, although counting was off');
select is(pg_temp.run('two', 'perform labour_cost_days_refresh()'), 'the refresh of labour cost needs read committed', 'LCD-109 the refresh is refused with one snapshot');
select dblink_exec('two', 'rollback');

-- A saved rate or class, and a preview, wait for the lock of a confirm before they hold the row of the setting, so the confirm goes on.
select is(pg_temp.run('one', format('set local session_replication_role = replica; insert into auth.users (id, email) values (%1$L, ''labour-days-2@example.invalid'');
  insert into profiles (id, org_id, full_name, email, role, status) values (%1$L, %2$L, ''Finance person'', ''labour-days-2@example.invalid'', ''Finance'', ''active'')', pg_temp.k('a2'), pg_temp.k('a'))), 'done', 'LCD-110 a Finance person');
create function pg_temp.beside(q text) returns text language plpgsql as $$
declare v_waits int; v_confirm text; v_end text;
begin
  perform dblink_exec('one', 'begin');
  perform pg_temp.run('one', format('perform labour_count_lock(%L)', pg_temp.k('a')));
  perform dblink_exec('two', 'set lock_timeout = 0');
  perform dblink_exec('two', 'begin');
  perform dblink_exec('two', format('set local request.jwt.claims = %L', json_build_object('sub', pg_temp.k('a2'), 'role', 'authenticated')));
  perform dblink_send_query('two', format('select (%s is not null)::text', q));
  perform pg_sleep(0.5);
  v_waits := dblink_is_busy('two');
  v_confirm := pg_temp.run('one', pg_temp.counting('2026-02-01'));
  perform dblink_exec('one', 'rollback');
  select x into v_end from dblink_get_result('two', false) as t(x text);
  perform * from dblink_get_result('two') as t(x text);
  perform dblink_exec('two', 'rollback');
  return format('waits %s, confirm %s, then %s', v_waits, v_confirm, v_end);
end $$;
select is(pg_temp.beside(q), 'waits 1, confirm done, then true', 'LCD-110 beside a confirm: ' || q) from (values
  ('labour_conditional_interval_gate()'), ('labour_class_conditional_gate()'), ('labour_count_effect(''move'', ''2026-03-01'', false)')) v(q);

-- A confirm that waits for a change does not stand in front of other changes. They would wait for it, and it for the first change.
select dblink_exec('two', 'begin');
select pg_temp.run('two', pg_temp.hours('41', 7));
select dblink_exec('one', 'set lock_timeout = 0');
select dblink_send_query('one', format('select labour_count_lock(%L)::text', pg_temp.k('a')));
select pg_sleep(0.5);
select is(dblink_is_busy('one'), 1, 'LCD-111 a confirm waits for a change that is not saved');
select is(pg_try_advisory_lock_shared(hashtextextended('labour_count:' || pg_temp.k('a'), 0)), true, 'LCD-111 and another change goes on');
select pg_advisory_unlock_shared(hashtextextended('labour_count:' || pg_temp.k('a'), 0));
select dblink_exec('two', 'rollback');
select is((select count(*) from dblink_get_result('one') as t(x text)), 1::bigint, 'LCD-111 and then the confirm goes on');
select * from dblink_get_result('one') as t(x text);

-- A preview that waited for a change of hours shows figures from after it, not one from before and one from after.
select dblink_exec('two', 'begin');
select pg_temp.run('two', pg_temp.hours('41', 8));
select dblink_exec('one', format('set request.jwt.claims = %L', json_build_object('sub', pg_temp.k('a2'), 'role', 'authenticated')));
select dblink_send_query('one', $$select string_agg(concat_ws(' ', p->>'cost_now', p->>'labour', p->>'cost_after'), ', ') from jsonb_array_elements(labour_count_effect('move', '2026-02-01', false)->'projects') p$$);
select pg_sleep(0.5);
select is(dblink_is_busy('one'), 1, 'LCD-112 a preview waits for a change that is not saved');
select dblink_exec('two', 'commit');
select is((select x from dblink_get_result('one') as t(x text)), '1000.00 0.00 1000.00', 'LCD-112 and then shows one state');
select * from dblink_get_result('one') as t(x text);

select is(pg_temp.clean(), 'done', 'LCD-106 nothing is left');
select dblink_disconnect(c) from unnest(array['one', 'two']) c;
select * from finish();
rollback;
