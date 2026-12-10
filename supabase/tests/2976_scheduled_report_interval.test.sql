begin;
create extension if not exists pgtap;
select plan(15);

select is(public.scheduled_report_interval_slot('2026-12-10 07:59'::timestamp, '08:00'::time, '17:00'::time, 2), null::timestamp, 'before the window no slot is due');
select is(public.scheduled_report_interval_slot('2026-12-10 08:00'::timestamp, '08:00'::time, '17:00'::time, 2), '2026-12-10 08:00'::timestamp, 'the first slot starts at the chosen time');
select is(public.scheduled_report_interval_slot('2026-12-10 09:59'::timestamp, '08:00'::time, '17:00'::time, 2), '2026-12-10 08:00'::timestamp, 'ticks between slots retain the current slot');
select is(public.scheduled_report_interval_slot('2026-12-10 10:05'::timestamp, '08:00'::time, '17:00'::time, 2), '2026-12-10 10:00'::timestamp, 'the next slot is two hours after the start');
select is(public.scheduled_report_interval_slot('2026-12-10 16:59'::timestamp, '08:00'::time, '17:00'::time, 2), '2026-12-10 16:00'::timestamp, 'the last slot is inside the window');
select is(public.scheduled_report_interval_slot('2026-12-10 17:00'::timestamp, '08:00'::time, '17:00'::time, 2), null::timestamp, 'the end of the window is excluded');
select is(public.scheduled_report_interval_slot('2026-12-10 18:00'::timestamp, '08:00'::time, '17:00'::time, 2), null::timestamp, 'after the window no slot is due');
select is(public.scheduled_report_interval_slot('2026-12-10 10:36'::timestamp, '08:30'::time, '17:00'::time, 2), '2026-12-10 10:30'::timestamp, 'slots preserve the chosen start minute');

insert into organizations (id, name, default_currency, default_timezone)
values ('30960000-0000-0000-0000-000000000001', 'Interval test', 'IDR', 'UTC');
insert into auth.users (id, email) values ('30960000-0000-0000-0000-000000000002', 'interval-test@example.com');
insert into profiles (id, org_id, full_name, email, role, status)
values ('30960000-0000-0000-0000-000000000002', '30960000-0000-0000-0000-000000000001', 'Recipient', 'interval-test@example.com', 'Engineer', 'active');
insert into scheduled_reports (id, org_id, name, kind, frequency, send_time, interval_end_time, interval_hours, recipient_user_ids, created_at)
values ('30960000-0000-0000-0000-000000000003', '30960000-0000-0000-0000-000000000001', 'Interval', 'overdue_tasks', 'hourly',
  '00:00', '24:00', 2, array['30960000-0000-0000-0000-000000000002']::uuid[], now() - interval '2 days');
select scheduled_report_tick();
select is((select count(*)::int from scheduled_report_runs where report_id = '30960000-0000-0000-0000-000000000003'), 1, 'the tick records the current interval');
select is((select count(*)::int from email_outbox where report_id = '30960000-0000-0000-0000-000000000003'), 1, 'the tick queues the existing report to its existing recipient');
select scheduled_report_tick();
select is((select count(*)::int from scheduled_report_runs where report_id = '30960000-0000-0000-0000-000000000003'), 1, 'repeated ticks do not repeat the interval');
select is((select count(*)::int from email_outbox where report_id = '30960000-0000-0000-0000-000000000003'), 1, 'repeated ticks do not repeat the email');

insert into auth.users (id, email) values ('30960000-0000-0000-0000-000000000004', 'interval-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status)
values ('30960000-0000-0000-0000-000000000004', '30960000-0000-0000-0000-000000000001', 'Admin', 'interval-admin@example.com', 'Admin', 'active');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"30960000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select lives_ok($$select public.save_scheduled_report_interval(null, 'Saved interval', 'daily_progress', '08:00', '{}', '{Engineer}', true, 2, '17:00')$$, 'an authorized manager can save an interval');
select throws_ok($$select public.save_scheduled_report_interval(null, 'Invalid interval', 'daily_progress', '08:00', '{}', '{Engineer}', true, 2, '08:00')$$, '22023', 'invalid interval or working hours', 'an empty window is refused');
reset role;
select is((select interval_hours from scheduled_reports where name = 'Saved interval' and org_id = '30960000-0000-0000-0000-000000000001'), 2, 'the interval is stored');
select * from finish();
rollback;
