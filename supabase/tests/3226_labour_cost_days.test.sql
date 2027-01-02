-- 3226_labour_cost_days.test.sql — the day rows never change an answer. Migration under test: 3226.
-- Each case makes one change, with the real function or a direct statement, and reads project_labour_cost_core before and after a refresh.
-- "right" means: for each project the same amount, hours, unpriced hours and last day as the lines of labour_cost_lines.
-- "changed" means that the case moved the answer, so a missing mark makes it "wrong". Every case is taken back.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3226: drop one trigger labour_cost_days_mark_* ... the 'LCD-01x' of its table and event (every one of them was dropped once)
--   3226: drop mut:stale_out or mut:stale_in ......... 'LCD-010 ...'       3226: drop mut:mark_counting ......... 'LCD-030 ...'
\set pfx 3226
begin;
create extension if not exists pgtap;
select plan(102);
\ir fixtures/322x_labour_seed.inc
-- More rows. Login a4 has two people records with an own rate: the live one (fa) wins, and the archived one (fb) starts later, so an archive
-- of fa changes the rate. fc has attendance and no rate, and no login yet. 38 is a draft of a6. 5d is a head count without approval.
set local session_replication_role = replica;
update profiles set manager_id = pg_temp.lid('a4') where id in (pg_temp.lid('a6'), pg_temp.lid('a7'));
insert into people (id, org_id, kind, code, name, profile_id, archived_at)
  select pg_temp.lid(p), pg_temp.lid('a'), 'own', p, 'Worker ' || p, pg_temp.lid(u), gone::timestamptz from (values ('fa','a4',null), ('fb','a4','2026-06-01'), ('fc',null,null)) v(p, u, gone);
insert into labour_cost_rates (id, org_id, subject_kind, worker_id, class_id, basis, amount, effective_from)
  select pg_temp.lid(r), pg_temp.lid('a'), 'person', pg_temp.lid(f), pg_temp.lid('11'), 'hourly', n, d::date from (values ('1a','fa',1000.11,'2026-01-01'), ('1b','fb',2000.22,'2026-02-01')) v(r, f, n, d);
insert into timesheets (id, org_id, user_id, week_start_date, status) values (pg_temp.lid('38'), pg_temp.lid('a'), pg_temp.lid('a6'), '2026-11-16', 'Draft');
insert into timesheet_entries (id, org_id, timesheet_id, project_id, work_order_id, entry_date, hours) values (pg_temp.lid('4c'), pg_temp.lid('a'), pg_temp.lid('38'), pg_temp.lid('c2'), pg_temp.lid('e5'), '2026-11-17', 6);
insert into attendance_days (id, org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, approved_by, approved_at)
  values (pg_temp.lid('5e'), pg_temp.lid('a'), pg_temp.lid('fc'), pg_temp.lid('e1'), pg_temp.lid('c1'), pg_temp.lid('d2'), '2026-10-02', 'present', 8, 'roster_tick', pg_temp.lid('a1'), '2026-10-09');
insert into headcount_days (id, org_id, work_order_id, crew_id, class_id, work_date, head_count, recorded_by_ids) values (pg_temp.lid('5d'), pg_temp.lid('a'), pg_temp.lid('e1'), pg_temp.lid('d2'), pg_temp.lid('12'), '2026-10-08', 2, array[pg_temp.lid('a7')]);
set local session_replication_role = origin;
-- The guards of other rules, about who may change a record and when, are not under test. The direct statements go past them.
do $$ declare t record; begin
  for t in select tgrelid::regclass as tab, tgname from pg_trigger where not tgisinternal and tgname not like 'labour_cost_days_mark%' and tgtype & 2 = 2
              and tgrelid in ('timesheets'::regclass, 'timesheet_entries'::regclass, 'attendance_days'::regclass, 'people'::regclass, 'crews'::regclass, 'work_orders'::regclass, 'profiles'::regclass) loop
    execute format('alter table %s disable trigger %I', t.tab, t.tgname); end loop; end $$;

-- the core, and the sum of the lines by project, as text
create function pg_temp.core(p_from date default null, p_to date default null) returns text language sql volatile as $$
  select string_agg(concat_ws(' ', pg_temp.tail(k.project_id), coalesce(round(k.amount, 2)::text, 'unknown'), round(k.hours, 2), round(k.unpriced_hours, 2), (k.as_of at time zone 'UTC')::date), ', ' order by k.project_id)
    from project_labour_cost_core(array(select id from projects where org_id = pg_temp.lid('a')), p_from, p_to) k $$;
create function pg_temp.lines(p_from date default null, p_to date default null) returns text language sql volatile as $$
  select string_agg(concat_ws(' ', pg_temp.tail(p.id), case when p.currency = 'IDR' or l.d is null then round(coalesce(l.a, 0), 2)::text else 'unknown' end, round(coalesce(l.h, 0), 2), round(coalesce(l.u, 0), 2), l.d), ', ' order by p.id)
    from projects p left join (
      select x.project_id, sum(x.amount) as a, sum(coalesce(x.hours, h.head_count * 8)) as h, sum(coalesce(x.hours, h.head_count * 8)) filter (where x.amount is null) as u, max(x.work_date) as d
        from labour_cost_lines(p_from => greatest(p_from, (select count_from from labour_cost_settings where org_id = pg_temp.lid('a'))), p_to => p_to) x
        left join headcount_days h on h.id = x.record_id group by x.project_id) l on l.project_id = p.id
   where p.org_id = pg_temp.lid('a') $$;
create function pg_temp.marks() returns bigint language sql volatile as $$ select count(*) from labour_cost_days_stale where org_id = pg_temp.lid('a') $$;
-- Makes the change, and says what the core answers before and after the refresh. Then the change is taken back. The answer is read for all
-- dates and up to 3 October, so that a move to another date is seen.
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
declare v_before text; v_after text; v_result text;
begin
  perform pg_temp.act_as('a1');
  v_before := pg_temp.core() || pg_temp.core(null, '2026-10-03');
  begin
    execute p_sql;
    perform pg_temp.act_as('a1');
    v_after := pg_temp.core() || pg_temp.core(null, '2026-10-03');
    v_result := case when v_after = v_before then 'same' else 'changed' end || ' ' || case when v_after = pg_temp.lines() || pg_temp.lines(null, '2026-10-03') then 'right' else 'wrong' end;
    perform labour_cost_days_refresh();
    v_result := v_result || ', refreshed ' || case when pg_temp.core() || pg_temp.core(null, '2026-10-03') = pg_temp.lines() || pg_temp.lines(null, '2026-10-03') then 'right' else 'wrong' end || ' ' || pg_temp.marks();
    raise exception using errcode = 'LCD00', message = 'take the change back';
  exception when sqlstate 'LCD00' then null; when others then v_result := sqlstate || ' ' || sqlerrm; end;
  return v_result;
end $$;
-- a direct change of one row
create function pg_temp.set_row(p_table text, p_id text, p_set text) returns text language sql as $$ select format('update %I set %s where id = %L', p_table, p_set, pg_temp.lid(p_id)) $$;

-- counting starts: the whole range is stale, and the first refresh fills the day rows
select pg_temp.act_as('a1');
select is(pg_temp.marks(), 0::bigint, 'LCD-001 nothing is marked while labour is not counted');
select pg_temp.count_from('2026-09-30');
select is((select string_agg(first_date || ' ' || last_date, ', ') from labour_cost_days_stale where org_id = pg_temp.lid('a')), '-infinity infinity', 'LCD-001 the start of counting marks the whole range (labour_cost_settings update)');
select is(pg_temp.core(), pg_temp.lines(), 'LCD-001 before the first refresh the answer is right');
select is((select count(*) from labour_cost_days where org_id = pg_temp.lid('a')), 0::bigint, 'LCD-001 without a day row');
select lives_ok('select labour_cost_days_refresh()', 'LCD-002 the first refresh');
select is(pg_temp.marks(), 0::bigint, 'LCD-002 takes the mark away');
select is((select count(*) from labour_cost_days where org_id = pg_temp.lid('a')), (select count(distinct (project_id, work_date)) from labour_cost_lines()), 'LCD-002 one row for each project and date with a line, also before the start date');
select is(pg_temp.core(), pg_temp.lines(), 'LCD-002 and the answer is the same');
select cmp_ok((select count(*) from labour_cost_days where org_id = pg_temp.lid('a') and work_date < '2026-09-30'), '>', 0::bigint, 'LCD-002 a date before the start date has its row');
select pg_temp.count_from('2026-10-02');
select is(pg_temp.marks(), 0::bigint, 'LCD-003 a move of the start date marks nothing');
select is(pg_temp.core(), pg_temp.lines(), 'LCD-003 and the answer starts at the new date');
select pg_temp.count_from('2026-01-01');
select is(pg_temp.core(f, t), pg_temp.lines(f, t), 'LCD-004 the window ' || concat_ws(' to ', coalesce(f::text, 'start'), coalesce(t::text, 'end')))
  from (values (null::date, date '2026-10-01'), ('2026-10-02', null), ('2026-10-01', '2026-10-05'), ('2030-01-01', null)) v(f, t);
-- a stale range inside, over the edge of, and outside the window
insert into labour_cost_days_stale (org_id, first_date, last_date) values (pg_temp.lid('a'), '2026-10-02', '2026-10-02'), (pg_temp.lid('a'), '2026-10-05', '2026-11-06');
select is(pg_temp.core(f, t), pg_temp.lines(f, t), 'LCD-010 stale from 2 October to 6 November, the window ' || concat_ws(' to ', coalesce(f::text, 'start'), coalesce(t::text, 'end')))
  from (values (null::date, null::date), (null, '2026-10-04'), ('2026-10-04', null), ('2026-10-03', '2026-10-04'), ('2026-11-07', null), (null, '2026-10-01')) v(f, t);
select is((select count(*) from project_labour_cost_core(array[pg_temp.lid('c1')], null, null)), 1::bigint, 'LCD-010 one project gives its own row');
select is((select amount from project_labour_cost_core(array[pg_temp.lid('c1')], null, null)), (select sum(amount) from labour_cost_lines(p_projects => array[pg_temp.lid('c1')])), 'LCD-010 with the sum of its lines');
select labour_cost_days_refresh();

-- ── each source ──────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.try(s), 'changed right, refreshed right 0', 'LCD-011 ' || n) from (values
  ('timesheets update: approval by the manager', format($$select set_config('request.jwt.claims', '{"sub":"%s","role":"authenticated"}', true); select transition_timesheet(%L, 'Approved')$$, pg_temp.lid('a4'), pg_temp.lid('34'))),
  ('timesheets update: the approval is taken back', format($$select transition_timesheet(%L, 'Draft', 'again')$$, pg_temp.lid('31'))),
  ('timesheets update: another person', pg_temp.set_row('timesheets', '32', format('user_id = %L', pg_temp.lid('a8')))),
  ('timesheets update: the approval is taken back, with an entry outside its week', pg_temp.set_row('timesheet_entries', '41', 'entry_date = ''2026-12-20''') || format($$; select labour_cost_days_refresh(); select transition_timesheet(%L, 'Draft', 'again')$$, pg_temp.lid('31'))),
  ('one statement takes the approval back and moves an entry from outside its week', pg_temp.set_row('timesheet_entries', '41', 'entry_date = ''2026-12-20''') || format('; select labour_cost_days_refresh(); with x as (update timesheets set status = ''Draft'' where id = %L returning id) update timesheet_entries set entry_date = ''2026-09-29'' where id = %L', pg_temp.lid('31'), pg_temp.lid('41'))),
  ('timesheets delete: with an entry outside its week', pg_temp.set_row('timesheet_entries', '4a', 'entry_date = ''2027-06-20''') || format('; select labour_cost_days_refresh(); delete from timesheets where id = %L', pg_temp.lid('37'))),
  ('timesheets delete: with its entries', format('delete from timesheets where id = %L', pg_temp.lid('37'))),
  ('timesheet_entries insert: on an approved timesheet', format($$insert into timesheet_entries (org_id, timesheet_id, project_id, work_order_id, entry_date, hours) values (%L, %L, %L, %L, '2026-11-11', 5)$$, pg_temp.lid('a'), pg_temp.lid('36'), pg_temp.lid('c2'), pg_temp.lid('e5'))),
  ('timesheet_entries update: hours', pg_temp.set_row('timesheet_entries', '43', 'hours = 11')),
  ('timesheet_entries update: date', pg_temp.set_row('timesheet_entries', '43', 'entry_date = ''2026-10-04''')),
  ('timesheet_entries update: project', pg_temp.set_row('timesheet_entries', '43', format('project_id = %L', pg_temp.lid('c2')))),
  ('timesheet_entries update: another timesheet', pg_temp.set_row('timesheet_entries', '48', format('timesheet_id = %L, entry_date = ''2026-11-10''', pg_temp.lid('36')))),
  ('timesheet_entries delete', format('delete from timesheet_entries where id = %L', pg_temp.lid('41')))) v(n, s);

select is(pg_temp.try(s), 'changed right, refreshed right 0', 'LCD-012 ' || n) from (values
  ('attendance_days insert', format($$insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, approved_by, approved_at) values (%L, %L, %L, %L, %L, '2026-10-20', 'present', 8, 'roster_tick', %L, now())$$,
     pg_temp.lid('a'), pg_temp.lid('f2'), pg_temp.lid('e1'), pg_temp.lid('c1'), pg_temp.lid('d2'), pg_temp.lid('a4'))),
  ('attendance_days update: approval', pg_temp.set_row('attendance_days', '58', format('approved_at = now(), approved_by = %L', pg_temp.lid('a4')))),
  ('attendance_days update: the approval is taken back', pg_temp.set_row('attendance_days', '52', 'approved_at = null, approved_by = null')),
  ('attendance_days update: hours', pg_temp.set_row('attendance_days', '52', 'hours = 6')),
  ('attendance_days update: overtime', pg_temp.set_row('attendance_days', '52', 'overtime_hours = null')),
  ('attendance_days update: date', pg_temp.set_row('attendance_days', '52', 'work_date = ''2026-10-21''')),
  ('attendance_days update: project', pg_temp.set_row('attendance_days', '52', format('project_id = %L', pg_temp.lid('c2')))),
  ('attendance_days update: person', pg_temp.set_row('attendance_days', '52', format('worker_id = %L', pg_temp.lid('f3')))),
  ('attendance_days update: absent', pg_temp.set_row('attendance_days', '52', 'status = ''absent'', hours = null, overtime_hours = null')),
  ('attendance_days update: a timesheet entry holds the hours', pg_temp.set_row('attendance_days', '52', format('timesheet_entry_id = %L', pg_temp.lid('44')))),
  ('attendance_days delete', format('delete from attendance_days where id = %L', pg_temp.lid('53')))) v(n, s);

select is(pg_temp.try(s), 'changed right, refreshed right 0', 'LCD-013 ' || n) from (values
  ('headcount_days insert: without a rate', format($$insert into headcount_days (org_id, work_order_id, crew_id, class_id, work_date, head_count, approved_by, approved_at) values (%L, %L, %L, %L, '2026-10-22', 3, %L, now())$$,
     pg_temp.lid('a'), pg_temp.lid('e1'), pg_temp.lid('d2'), pg_temp.lid('13'), pg_temp.lid('a4'))),
  ('headcount_days update: approval', format('select approve_headcount_day(%L)', pg_temp.lid('5d'))),
  ('headcount_days update: people', pg_temp.set_row('headcount_days', '5b', 'head_count = 9')),
  ('headcount_days update: class', pg_temp.set_row('headcount_days', '5b', format('class_id = %L', pg_temp.lid('11')))),
  ('headcount_days update: crew', pg_temp.set_row('headcount_days', '5a', format('crew_id = %L, work_date = ''2026-10-09''', pg_temp.lid('d3')))),
  ('headcount_days update: work order', pg_temp.set_row('headcount_days', '5a', format('work_order_id = %L', pg_temp.lid('e5')))),
  ('headcount_days update: date', pg_temp.set_row('headcount_days', '5b', 'work_date = ''2027-05-01''')),
  ('headcount_days delete', format('delete from headcount_days where id = %L', pg_temp.lid('5b')))) v(n, s);

-- The real functions refuse a rate that changes settled hours, so some rates here start after the last of them, or price hours without one.
create function pg_temp.rate(p_kind text, p_set text) returns text language sql as $$ select format('update labour_cost_rates set %s where org_id = %L and %s', p_set, pg_temp.lid('a'), p_kind) $$;
select is(pg_temp.try(s), 'changed right, refreshed right 0', 'LCD-014 ' || n) from (values
  ('labour_cost_rates insert: a rate of a person is saved', format($$select save_labour_person_rate('{"worker_id":"%s","basis":"hourly","amount":"777.77","class_id":"%s","effective_from":"2026-01-01"}', labour_own_rates_version(%L, labour_person_keys(%L, %L, null)))$$,
     pg_temp.lid('fc'), pg_temp.lid('11'), pg_temp.lid('a'), pg_temp.lid('a'), pg_temp.lid('fc'))),
  ('labour_cost_rates insert: a rate is imported', format($$select labour_rate_import('[{"n":1,"code":"fc","basis":"hourly","amount":"888.88","start":"2026-01-01","class":"direct","overtime":null,"day_hours":null,"month_hours":null}]', true)$$)),
  ('labour_cost_rates insert: a rate of a class', format($$select save_labour_cost_rate('{"subject_kind":"class","class_id":"%s","basis":"daily","amount":"5000","effective_from":"2026-01-01"}')$$, pg_temp.lid('13'))),
  ('labour_cost_rates insert: a rate of a role', format($$insert into labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from) values (%L, 'role', 'Engineer', %L, 'hourly', 40000, '2026-10-01')$$, pg_temp.lid('a'), pg_temp.lid('11'))),
  ('labour_cost_rates update: a rate ends', pg_temp.rate('role_key = ''Engineer''', 'effective_to = ''2026-10-31''')),
  ('labour_cost_rates update: a rate is archived', pg_temp.rate('worker_id = ' || quote_literal(pg_temp.lid('f3')), 'archived_at = now()')),
  ('labour_cost_rates update: amount', pg_temp.rate('person_id is not null', 'amount = 1')),
  ('labour_cost_rates update: basis', pg_temp.rate('person_id is not null', 'basis = ''daily''')),
  ('labour_cost_rates update: overtime', pg_temp.rate('person_id is not null', 'overtime_multiplier = 3')),
  ('labour_cost_rates update: hours of a day', pg_temp.rate('role_key = ''Engineer''', 'day_hours = 4')),
  ('labour_cost_rates update: hours of a month', pg_temp.rate('person_id is not null', 'month_hours = 160')),
  ('labour_cost_rates update: a later start', pg_temp.rate('role_key = ''Engineer''', 'effective_from = ''2026-10-15''')),
  ('labour_cost_rates update: role', pg_temp.rate('role_key = ''Engineer''', 'role_key = ''Executive''')),
  ('labour_cost_rates update: class', pg_temp.rate('subject_kind = ''class'' and class_id = ' || quote_literal(pg_temp.lid('12')), format('class_id = %L', pg_temp.lid('13')))),
  ('labour_cost_rates update: person', pg_temp.rate('worker_id = ' || quote_literal(pg_temp.lid('f3')), format('worker_id = %L', pg_temp.lid('fc')))),
  ('labour_cost_rates delete', format('delete from labour_cost_rates where org_id = %L and role_key = ''Engineer''', pg_temp.lid('a'))),
  ('labour_class_assignments insert', format($$insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) values (%L, %L, %L, '2026-01-01')$$, pg_temp.lid('a'), pg_temp.lid('f4'), pg_temp.lid('11'))),
  ('labour_class_assignments update: class', format('update labour_class_assignments set class_id = %L where worker_id = %L', pg_temp.lid('12'), pg_temp.lid('f2'))),
  ('labour_class_assignments update: end', format('update labour_class_assignments set effective_to = ''2026-09-30'' where worker_id = %L', pg_temp.lid('f2'))),
  ('labour_class_assignments update: archived', format('update labour_class_assignments set archived_at = now() where worker_id = %L', pg_temp.lid('f2'))),
  ('labour_class_assignments delete', format('delete from labour_class_assignments where worker_id = %L', pg_temp.lid('f2')))) v(n, s);

select is(pg_temp.try(s), 'changed right, refreshed right 0', 'LCD-015 ' || n) from (values
  ('people update: a person is linked to a login', pg_temp.set_row('people', 'f3', format('profile_id = %L', pg_temp.lid('a8'))) || format('; insert into timesheets (id, org_id, user_id, week_start_date, status) values (%L, %L, %L, ''2026-11-16'', ''Approved'')', pg_temp.lid('3a'), pg_temp.lid('a'), pg_temp.lid('a8')) ||
     format('; insert into timesheet_entries (org_id, timesheet_id, project_id, work_order_id, entry_date, hours) values (%L, %L, %L, %L, ''2026-11-18'', 4)', pg_temp.lid('a'), pg_temp.lid('3a'), pg_temp.lid('c2'), pg_temp.lid('e5'))),
  ('people update: a person loses the login, and the attendance counts again', pg_temp.set_row('people', 'f1', 'profile_id = null')),
  ('people update: a person gets the login of a timesheet, and the attendance counts no longer', pg_temp.set_row('people', 'fc', format('profile_id = %L', pg_temp.lid('a7')))),
  ('people update: vendor', pg_temp.set_row('people', 'f2', 'kind = ''vendor''')),
  ('people update: archived', pg_temp.set_row('people', 'fa', 'archived_at = now()')),
  ('profiles update: role', pg_temp.set_row('profiles', 'a6', 'role = ''Executive''')),
  ('crews update: vendor', pg_temp.set_row('crews', 'd2', format('kind = ''vendor'', vendor_company_id = %L', pg_temp.lid('c9')))),
  ('work_orders update: project', pg_temp.set_row('work_orders', 'e1', format('project_id = %L', pg_temp.lid('c2'))))) v(n, s);

select is(pg_temp.try('truncate labour_class_assignments'), 'changed right, refreshed right 0', 'LCD-016 a table that is emptied');
-- An hour on a project of another organisation is no cost of that organisation.
insert into projects (id, org_id, code, pmo_project_number, name, status, currency, tax_treatment)
  values (pg_temp.lid('c8'), pg_temp.lid('b'), '3226c8', '3226c8', 'Project c8', 'Ongoing Project', 'IDR', 'exclusive');
insert into labour_cost_days (org_id, project_id, work_date, amount, hours, unpriced_hours) values (pg_temp.lid('b'), pg_temp.lid('c8'), '2026-10-02', 5, 1, 0);
create function pg_temp.foreign_day() returns text language plpgsql as $$
declare v text; begin
  begin
    set local session_replication_role = replica;
    update timesheet_entries set project_id = pg_temp.lid('c8') where id = pg_temp.lid('43');
    set local session_replication_role = origin;
    insert into labour_cost_days_stale (org_id, first_date, last_date) values (pg_temp.lid('a'), '-infinity', 'infinity');
    perform labour_cost_days_refresh();
    v := (select string_agg(pg_temp.tail(org_id) || ' ' || round(amount, 2), ', ') from labour_cost_days where project_id = pg_temp.lid('c8'));
    raise exception using errcode = 'LCD00'; exception when sqlstate 'LCD00' then null; end;
  return v; end $$;
select is(pg_temp.foreign_day(), 'b 5.00', 'LCD-017 the refresh writes only projects of its own organisation');

-- ── what marks nothing ─────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.marked(p_sql text) returns bigint language plpgsql as $$
declare n bigint; begin
  begin execute p_sql; n := pg_temp.marks(); raise exception using errcode = 'LCD00'; exception when sqlstate 'LCD00' then null; end;
  return n; end $$;
select is(pg_temp.marked(s), 0::bigint, 'LCD-020 no mark: ' || n) from (values
  ('a note on an approved timesheet entry', pg_temp.set_row('timesheet_entries', '41', 'notes = ''x''')),
  ('the hours of a draft', pg_temp.set_row('timesheet_entries', '4c', 'hours = 7')),
  ('a name, a job of a person', pg_temp.set_row('people', 'f2', 'name = ''x''') || '; ' || pg_temp.set_row('profiles', 'a6', 'full_name = ''x''') || '; ' || pg_temp.set_row('crews', 'd2', 'name = ''x''') || '; ' || pg_temp.set_row('work_orders', 'e1', 'title = ''x''')),
  ('attendance that waits for approval', pg_temp.set_row('attendance_days', '58', 'hours = 7'))) v(n, s);
select is((select string_agg(first_date || ' ' || last_date, ', ') from labour_cost_days_stale where org_id = pg_temp.lid('b')), null, 'LCD-021 another organisation is not marked');
select is(pg_temp.try(format('update labour_cost_settings set count_in_project_cost = false, count_from = null where org_id = %1$L; %2$s; update labour_cost_settings set count_in_project_cost = true, count_from = ''2026-01-01'' where org_id = %1$L', pg_temp.lid('a'), pg_temp.set_row('timesheet_entries', '43', 'hours = 11'))),
  'changed right, refreshed right 0', 'LCD-022 a change while counting is off is in the answer when it is on again');
select is(pg_temp.try(format('delete from labour_cost_settings where org_id = %1$L; %2$s; insert into labour_cost_settings (org_id, enabled, count_in_project_cost, count_from) values (%1$L, true, true, ''2026-01-01'')', pg_temp.lid('a'), pg_temp.set_row('timesheet_entries', '43', 'hours = 11'))),
  'changed right, refreshed right 0', 'LCD-022 labour_cost_settings insert: the setting is made again with counting on');

-- counting off: no mark, whatever changes
select pg_temp.count_from(null);
select is(pg_temp.marked(pg_temp.set_row('timesheet_entries', '43', 'hours = 11') || '; ' || pg_temp.set_row('attendance_days', '52', 'hours = 6') || '; ' || pg_temp.set_row('people', 'f2', 'kind = ''vendor''') || '; ' || pg_temp.rate('true', 'amount = 2')), 0::bigint, 'LCD-030 counting off: no mark is written');

-- a mark from before stays until the next refresh
insert into labour_cost_days_stale (org_id, first_date, last_date) values (pg_temp.lid('a'), '-infinity', 'infinity');
select labour_cost_days_refresh();
select is(pg_temp.marks(), 0::bigint, 'LCD-031 counting off: the refresh takes an old mark away');
select is((select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('labour_class_conditional_gate', 'labour_conditional_interval_gate') and strpos(prosrc, 'pg_advisory_xact_lock_shared') between 1 and strpos(prosrc, 'for share')), 2::bigint, 'LCD-032 both gates of a saved rate or class take the lock before the row');

-- rights
select is((select string_agg(concat_ws(' ', r, t, p), ', ') from unnest(array['anon', 'authenticated']) r, unnest(array['labour_cost_days', 'labour_cost_days_stale']) t, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p where has_table_privilege(r, t, p)), null, 'LCD-040 no client role has a right on the two tables');
select is((select count(*) from pg_class where oid in ('labour_cost_days'::regclass, 'labour_cost_days_stale'::regclass) and relrowsecurity and relforcerowsecurity), 2::bigint, 'LCD-040 and row level security is on');
select is((select string_agg(r || ' ' || f, ', ') from unnest(array['anon', 'authenticated']) r, unnest(array['labour_cost_days_refresh()', 'labour_cost_days_mark()', 'labour_cost_day_lines(uuid,uuid[],date,date)']) f where has_function_privilege(r, f, 'execute')), null, 'LCD-041 no client role can call the refresh or its parts');
select is(has_function_privilege('service_role', 'labour_cost_days_refresh()', 'execute'), false, 'LCD-041 nor can the server role');
select is((select string_agg(proname, ', ' order by proname) from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ '\mlabour_cost_days\M'), 'labour_cost_days_refresh, project_labour_cost_core', 'LCD-042 only the refresh and the core read the day rows');
select is((select schedule || ' ' || command from cron.job where jobname = 'labour-cost-days-refresh'), '* * * * * select public.labour_cost_days_refresh()', 'LCD-043 the refresh runs every minute');
select * from finish();
rollback;
