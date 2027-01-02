-- 3206_work_order_cost_masked_labour.test.sql — a masked reader's timesheet money follows the rule of class-priced labour.
-- Migration under test: 3206. Rule (1933, 2909): one row for each source, work order and discipline, with no class and no quantity;
-- timesheet hours stand in the hours-only rows for every masked reader, crew and head count hours for the project's named manager or deputy.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3206: restore the class in the masked group ........... 'MSK-001 ...', 'MSK-002 ...'
--   3206: `(v_hours or l.sheet)` -> `true`, or -> `v_hours` .. 'MSK-006 ...'
--   3206: leave timesheets out of wo_cost of the idle cost . 'MSK-008 ...'
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, default_currency) values ('32060000-0000-0000-0000-00000000000a', 'Masked Org', 'IDR');
insert into auth.users (id, email) select ('32060000-0000-0000-0000-0000000000' || k)::uuid, 'msk-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7']) k;
insert into profiles (id, org_id, full_name, email, role, status)
  select ('32060000-0000-0000-0000-0000000000' || k)::uuid, '32060000-0000-0000-0000-00000000000a', k, 'msk-' || k || '@example.com', r::user_role, 'active'
    from (values ('a1', 'Admin'), ('a2', 'Project Manager'), ('a3', 'Engineer'), ('a4', 'Engineer'), ('a5', 'Finance'), ('a6', 'Executive')) v(k, r);
insert into projects (id, org_id, name, status, currency, project_manager_id, deputy_manager_id) values
  ('32060000-0000-0000-0000-0000000000d1', '32060000-0000-0000-0000-00000000000a', 'One', 'Ongoing Project', 'IDR', '32060000-0000-0000-0000-0000000000a2', null);
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('32060000-0000-0000-0000-000000000401', '32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-0000000000d1', 'M1', 'One', 'Issued', 1, 'exclusive', 0, 'IDR');
insert into cost_disciplines (id, org_id, code, name) values ('32060000-0000-0000-0000-000000000501', '32060000-0000-0000-0000-00000000000a', 'CIV', 'Civil');
insert into crews (id, org_id, code, name, discipline_id) values ('32060000-0000-0000-0000-000000000c01', '32060000-0000-0000-0000-00000000000a', 'MA', 'A', '32060000-0000-0000-0000-000000000501');
insert into labour_cost_classes (id, org_id, code, name) values
  ('32060000-0000-0000-0000-000000000e01', '32060000-0000-0000-0000-00000000000a', 'hand', 'Helper'), ('32060000-0000-0000-0000-000000000e02', '32060000-0000-0000-0000-00000000000a', 'lead', 'Lead');
insert into labour_cost_settings (org_id, enabled) values ('32060000-0000-0000-0000-00000000000a', true);
insert into people (id, org_id, code, name) values ('32060000-0000-0000-0000-000000000f01', '32060000-0000-0000-0000-00000000000a', 'M-1', 'Site hand');
insert into labour_cost_rates (org_id, subject_kind, worker_id, person_id, role_key, class_id, basis, amount, effective_from) values
  ('32060000-0000-0000-0000-00000000000a', 'role', null, null, 'Engineer', '32060000-0000-0000-0000-000000000e01', 'hourly', 1000, '2026-01-01'),
  ('32060000-0000-0000-0000-00000000000a', 'person', null, '32060000-0000-0000-0000-0000000000a4', null, '32060000-0000-0000-0000-000000000e02', 'hourly', 3000, '2026-01-01'),
  ('32060000-0000-0000-0000-00000000000a', 'person', '32060000-0000-0000-0000-000000000f01', null, null, '32060000-0000-0000-0000-000000000e02', 'hourly', 500, '2026-01-01');
set local session_replication_role = replica;
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('32060000-0000-0000-0000-000000000701', '32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-0000000000a3', '2026-03-02', 'Approved'),
  ('32060000-0000-0000-0000-000000000702', '32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-0000000000a4', '2026-03-02', 'Approved');
-- a3: 5 h at 1000 and 2 h at 1000 (discipline). a4: 3 h at 3000. a3 has 4 h before any rate. Site hand: 6 h at 500.
insert into timesheet_entries (id, org_id, timesheet_id, project_id, work_order_id, discipline_id, entry_date, hours) values
  ('32060000-0000-0000-0000-000000000121', '32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-000000000701', '32060000-0000-0000-0000-0000000000d1', '32060000-0000-0000-0000-000000000401', null, '2026-03-02', 5),
  ('32060000-0000-0000-0000-000000000122', '32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-000000000701', '32060000-0000-0000-0000-0000000000d1', '32060000-0000-0000-0000-000000000401', '32060000-0000-0000-0000-000000000501', '2026-03-03', 2),
  ('32060000-0000-0000-0000-000000000123', '32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-000000000702', '32060000-0000-0000-0000-0000000000d1', '32060000-0000-0000-0000-000000000401', null, '2026-03-02', 3),
  ('32060000-0000-0000-0000-000000000124', '32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-000000000701', '32060000-0000-0000-0000-0000000000d1', '32060000-0000-0000-0000-000000000401', null, '2025-12-30', 4);
insert into attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, source, approved_at) values
  ('32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-000000000f01', '32060000-0000-0000-0000-000000000401', '32060000-0000-0000-0000-0000000000d1', '32060000-0000-0000-0000-000000000c01', '2026-03-02', 'present', 6, 'roster_tick', now());
set local session_replication_role = origin;

create function pg_temp.act_as(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '32060000-0000-0000-0000-0000000000' || p_k, 'role', 'authenticated')::text, true) $$;
-- The labour rows of a reader, one text for each row.
create function pg_temp.rows_of(p_k text) returns setof text language plpgsql as $$
begin
  perform pg_temp.act_as(p_k);
  return query select concat_ws(' ', c.source, c.reason, coalesce(c.amount, '-'), coalesce(c.quantity::numeric(8,2)::text, '-'), coalesce(right(c.discipline_id::text, 3), '-'),
      coalesce(right(c.labour_class_id::text, 3), '-'), case when num_nonnulls(c.record_id, c.occurred_on, c.person_id) > 0 then 'named' else 'sum' end)
    from public.work_order_cost_amounts('32060000-0000-0000-0000-0000000000d1') c where c.source in ('timesheet_entry', 'attendance_day', 'headcount_day') and c.reason <> 'no-rate';
end $$;

select bag_eq($$select pg_temp.rows_of('a2')$$, $$values
  ('timesheet_entry counted 14000.00 - - - sum'), ('timesheet_entry counted 2000.00 - 501 - sum'), ('attendance_day counted 3000.00 - 501 - sum'),
  ('timesheet_entry hours-only - 10.00 - - sum'), ('attendance_day hours-only - 6.00 - - sum')$$,
  'MSK-001 the named Project Manager: 5x1000 + 3x3000 in one row without class or hours, 2x1000 for the discipline, and the hours of each source apart');
select is((select count(*)::int from pg_temp.rows_of('a2') r where r like '%counted%' and r !~ ' - (-|501) - sum$'), 0, 'MSK-002 no counted labour row carries hours, class, record, date or person');
select bag_eq($$select pg_temp.rows_of('a1')$$, $$values
  ('timesheet_entry counted 5000.00 5.00 - e01 named'), ('timesheet_entry counted 2000.00 2.00 501 e01 named'), ('timesheet_entry counted 9000.00 3.00 - e02 named'),
  ('attendance_day counted 3000.00 6.00 501 e02 named')$$, 'MSK-003 Admin keeps one row for each line, with hours and class');
select bag_eq($$select pg_temp.rows_of('a5')$$, $$select pg_temp.rows_of('a1')$$, 'MSK-003 and so does Finance');
select bag_eq($$select pg_temp.rows_of('a6')$$, $$select pg_temp.rows_of('a1')$$, 'MSK-003 and so does Executive');
select pg_temp.act_as('a2');
select is((select sum(amount::numeric) from public.work_order_cost_amounts('32060000-0000-0000-0000-0000000000d1') where reason = 'counted'), 19000.00, 'MSK-004 the total of the Project Manager is the total of the lines: 5000 + 2000 + 9000 + 3000');
select is((select count(*)::int from public.work_order_cost_amounts('32060000-0000-0000-0000-0000000000d1') where source = 'timesheet_entry' and reason = 'no-rate' and quantity = 4), 1, 'MSK-005 the 4 h without a rate stay listed as before');

-- The readers of the hours stay the same.
insert into auth.users (id, email) values ('32060000-0000-0000-0000-0000000000a8', 'msk-a8@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('32060000-0000-0000-0000-0000000000a7', '32060000-0000-0000-0000-00000000000a', 'Construction', 'msk-a7@example.com', 'Project Manager', 'active', 'construction_manager'),
  ('32060000-0000-0000-0000-0000000000a8', '32060000-0000-0000-0000-00000000000a', 'Engineer key', 'msk-a8@example.com', 'Engineer', 'active', 'engineer');
update work_orders set responsible_person_id = '32060000-0000-0000-0000-0000000000a8' where id = '32060000-0000-0000-0000-000000000401';
create temp table masked as select r from unnest(array['timesheet_entry counted 14000.00 - - - sum', 'timesheet_entry counted 2000.00 - 501 - sum', 'attendance_day counted 3000.00 - 501 - sum', 'timesheet_entry hours-only - 10.00 - - sum']) r;
select bag_eq($$select pg_temp.rows_of('a7')$$, $$select r from masked$$, 'MSK-006 a manager-level reader not named on the project reads the same money and the timesheet hours, and no crew hours');
select bag_eq($$select pg_temp.rows_of('a8')$$, $$select r from masked$$, 'MSK-006 and so does the engineer of the work order');
update projects set project_manager_id = null, deputy_manager_id = '32060000-0000-0000-0000-0000000000a2' where id = '32060000-0000-0000-0000-0000000000d1';
select is((select count(*)::int from pg_temp.rows_of('a2') r where r like '%hours-only%'), 2, 'MSK-007 the deputy reads the hours of both sources');

-- The idle cost: 60 minutes at the average of the priced labour, 19000 / 16 h = 1187.50.
insert into idle_cost_settings (org_id, enabled) values ('32060000-0000-0000-0000-00000000000a', true) on conflict (org_id) do update set enabled = excluded.enabled;
insert into dsr_idle_reasons (id, org_id, label) values ('32060000-0000-0000-0000-000000000b01', '32060000-0000-0000-0000-00000000000a', 'Waiting');
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at) values
  ('32060000-0000-0000-0000-000000000c11', '32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-0000000000d1', '32060000-0000-0000-0000-000000000401', '2026-03-02', 'validated', '32060000-0000-0000-0000-0000000000a2', '32060000-0000-0000-0000-0000000000a1', now(), now());
insert into dsr_idle_periods (org_id, report_id, position, minutes, reason_id) values
  ('32060000-0000-0000-0000-00000000000a', '32060000-0000-0000-0000-000000000c11', 1, 60, '32060000-0000-0000-0000-000000000b01');
create function pg_temp.idle_of(p_k text) returns text[] language plpgsql as $$
begin
  perform pg_temp.act_as(p_k);
  return array[(select i.amount from public.work_order_idle_cost('32060000-0000-0000-0000-0000000000d1') i),
               (select i.amount from public.work_order_idle_cost_from_input('32060000-0000-0000-0000-0000000000d1', '[]', null) i)];
end $$;
select is(pg_temp.idle_of('a1'), array['1187.50', '1187.50'], 'MSK-008 idle cost of 60 minutes as Admin, from both reads');
select is(pg_temp.idle_of('a2'), array['1187.50', '1187.50'], 'MSK-008 and the same amount for the Project Manager');
select * from finish();
rollback;
