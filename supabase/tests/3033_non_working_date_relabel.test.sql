begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name) values
  ('26728000-0000-0000-0000-00000000000a', 'WDT Org'),
  ('26728000-0000-0000-0000-00000000000b', 'WDT Other Org');
-- this feature is on by default now (with a settings row); this file proves the off state, so setup clears it as an explicit step
delete from org_revenue_plan_settings where org_id in ('26728000-0000-0000-0000-00000000000a', '26728000-0000-0000-0000-00000000000b');
insert into auth.users (id, email) values
  ('26728000-0000-0000-0000-0000000000a1', 'wdt-admin@example.com'),
  ('26728000-0000-0000-0000-0000000000a2', 'wdt-fin@example.com'),
  ('26728000-0000-0000-0000-0000000000a4', 'wdt-eng@example.com'),
  ('26728000-0000-0000-0000-0000000000b1', 'wdt-xorg@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('26728000-0000-0000-0000-0000000000a1', '26728000-0000-0000-0000-00000000000a', 'WDT Admin', 'wdt-admin@example.com', 'Admin', 'active'),
  ('26728000-0000-0000-0000-0000000000a2', '26728000-0000-0000-0000-00000000000a', 'WDT Fin',   'wdt-fin@example.com',   'Finance', 'active'),
  ('26728000-0000-0000-0000-0000000000a4', '26728000-0000-0000-0000-00000000000a', 'WDT Eng',   'wdt-eng@example.com',   'Engineer', 'active'),
  ('26728000-0000-0000-0000-0000000000b1', '26728000-0000-0000-0000-00000000000b', 'WDT XOrg',  'wdt-xorg@example.com',  'Admin', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('26728000-0000-0000-0000-0000000000d1', '26728000-0000-0000-0000-00000000000a', 'WDT Site', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('26728000-0000-0000-0000-000000000401', '26728000-0000-0000-0000-00000000000a', '26728000-0000-0000-0000-0000000000d1', 'WO-A', 'WDT WO A', 'Issued', 10000, 'exclusive', 0, 'IDR');

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;
select pg_temp.act_as('26728000-0000-0000-0000-0000000000a1');
select throws_ok($$ select public.non_working_date_relabel('2026-12-25', 'Old', now(), 'New') $$, '40001', 'WDT_STALE: the non-working date changed; reload and try again', 'with the plan off, a missing date is the only refusal');
select throws_ok($$ select public.non_working_date_remove_if_unchanged('2026-12-25', 'Old', now()) $$, '40001', 'WDT_STALE: the non-working date changed; reload and try again', 'and the same for the conditional removal');
select public.set_revenue_plan_settings(true, '{1,2,3,4,5}');
select public.non_working_date_add('2026-12-25', 'Old');
select pg_temp.act_as('26728000-0000-0000-0000-0000000000a2');
select throws_ok($$ select public.non_working_date_relabel('2026-12-25', 'Old', now(), 'New') $$, '42501', 'WDT_ROLE: only an Admin edits the non-working dates', 'Finance cannot relabel');
select pg_temp.act_as('26728000-0000-0000-0000-0000000000a1');
select throws_ok($$ select public.non_working_date_relabel('2026-12-25', 'Old', (select created_at from public.org_non_working_dates where work_date = '2026-12-25'), repeat('x', 81)) $$, '23514', 'WDT_LABEL: a label is at most 80 characters', 'invalid replacement fails');
select is((select label from public.org_non_working_dates where work_date = '2026-12-25'), 'Old', 'failure leaves the original date');
select lives_ok($$ select public.non_working_date_relabel('2026-12-25', 'Old', (select created_at from public.org_non_working_dates where work_date = '2026-12-25'), 'New') $$, 'Admin relabels');
select is((select label from public.org_non_working_dates where work_date = '2026-12-25'), 'New', 'replacement is present');
select is((select count(*) from public.audit_events where action = 'non_working_date.relabel'), 1::bigint, 'relabel is audited');
select throws_ok($$ select public.non_working_date_relabel('2026-12-25', 'Old', (select created_at from public.org_non_working_dates where work_date = '2026-12-25'), 'Other') $$, '40001', 'WDT_STALE: the non-working date changed; reload and try again', 'old label is rejected');
select throws_ok($$ select public.non_working_date_relabel('2026-12-25', 'New', now() - interval '1 second', 'Other') $$, '40001', 'WDT_STALE: the non-working date changed; reload and try again', 'old row identity is rejected');
select pg_temp.act_as('26728000-0000-0000-0000-0000000000b1');
select public.set_revenue_plan_settings(true, '{1,2,3,4,5}');
select throws_ok($$ select public.non_working_date_relabel('2026-12-25', 'New', now(), 'Other') $$, '40001', 'WDT_STALE: the non-working date changed; reload and try again', 'another organisation cannot relabel the row');
reset role;
select is((select label from public.org_non_working_dates where org_id = '26728000-0000-0000-0000-00000000000a' and work_date = '2026-12-25'), 'New', 'other organisation did not change the row');
select is(public.org_is_working_day('26728000-0000-0000-0000-00000000000a', '2026-12-25'), false, 'relabel leaves the date non-working');
select is(has_function_privilege('anon', 'public.non_working_date_relabel(date,text,timestamptz,text)', 'execute'), false, 'anonymous execution is denied');
select is(has_function_privilege('authenticated', 'public.non_working_date_relabel(date,text,timestamptz,text)', 'execute'), true, 'authenticated callers reach the role gate');
select is((select count(*) from public.work_order_revenue_plan where work_order_id = '26728000-0000-0000-0000-000000000401'), 0::bigint, 'relabel creates no plan rows');
set local role authenticated;
select pg_temp.act_as('26728000-0000-0000-0000-0000000000a2');
select throws_ok($$ select public.non_working_date_remove_if_unchanged('2026-12-25', 'New', now()) $$, '42501', 'WDT_ROLE: only an Admin edits the non-working dates', 'Finance cannot remove conditionally');
select pg_temp.act_as('26728000-0000-0000-0000-0000000000b1');
select throws_ok($$ select public.non_working_date_remove_if_unchanged('2026-12-25', 'New', now()) $$, '40001', 'WDT_STALE: the non-working date changed; reload and try again', 'conditional removal is scoped to the organisation');
select pg_temp.act_as('26728000-0000-0000-0000-0000000000a1');
select throws_ok($$ select public.non_working_date_remove_if_unchanged('2026-12-25', 'Old', (select created_at from public.org_non_working_dates where work_date = '2026-12-25')) $$, '40001', 'WDT_STALE: the non-working date changed; reload and try again', 'relabel after staging prevents removal');
select throws_ok($$ select public.non_working_date_remove_if_unchanged('2026-12-25', 'New', (select created_at - interval '1 second' from public.org_non_working_dates where work_date = '2026-12-25')) $$, '40001', 'WDT_STALE: the non-working date changed; reload and try again', 'replacement row identity prevents removal');
select is((select label from public.org_non_working_dates where work_date = '2026-12-25'), 'New', 'stale removals preserve the row');
select lives_ok($$ select public.non_working_date_remove_if_unchanged('2026-12-25', 'New', (select created_at from public.org_non_working_dates where work_date = '2026-12-25')) $$, 'matching preimage removes the row');
select is((select count(*) from public.audit_events where action = 'non_working_date.remove'), 1::bigint, 'conditional removal is audited');
reset role;
select is(has_function_privilege('anon', 'public.non_working_date_remove_if_unchanged(date,text,timestamptz)', 'execute'), false, 'anonymous conditional removal is denied');
select is(has_function_privilege('authenticated', 'public.non_working_date_remove_if_unchanged(date,text,timestamptz)', 'execute'), true, 'authenticated conditional removal reaches the role gate');
select * from finish();
rollback;
