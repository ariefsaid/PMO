-- 3118: a waiting list, a Home count and a safety detail return every row. Each used to stop at 100, 200 or 500 rows and did not say so.
-- The seeds put one row more than the old limit, or more, in each list.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into organizations (id, name, default_currency) values ('31180000-0000-0000-0000-00000000000a', '3118 org', 'USD');
insert into auth.users (id, email) values
  ('31180000-0000-0000-0000-0000000000a1', 'lw-admin@example.test'),
  ('31180000-0000-0000-0000-0000000000a2', 'lw-engineer@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31180000-0000-0000-0000-0000000000a1', '31180000-0000-0000-0000-00000000000a', 'LW Admin', 'lw-admin@example.test', 'Admin', 'active'),
  ('31180000-0000-0000-0000-0000000000a2', '31180000-0000-0000-0000-00000000000a', 'LW Engineer', 'lw-engineer@example.test', 'Engineer', 'active');
insert into projects (id, org_id, name, status, currency) values
  ('31180000-0000-0000-0000-0000000000b1', '31180000-0000-0000-0000-00000000000a', '3118 project', 'Ongoing Project', 'USD');

set local session_replication_role = replica;  -- seeds only: the write rules have their own tests
create function pg_temp.k(p text, g int) returns uuid language sql immutable as $$ select ('31180000-0000-0000-' || p || '-' || lpad(g::text, 12, '0'))::uuid $$;

-- 502 issued work orders, each with an open billing step and an open close-out item
insert into work_orders (id, org_id, project_id, title, status, currency, tax_treatment, tax_amount)
select pg_temp.k('0001', g), '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000b1', 'WO ' || g, 'Issued', 'USD', 'exclusive', 0 from generate_series(1, 502) g;
insert into work_order_billing_steps (org_id, work_order_id, project_id, position, name, assignee_id, started_on)
select '31180000-0000-0000-0000-00000000000a', pg_temp.k('0001', g), '31180000-0000-0000-0000-0000000000b1', 1, 'Step', '31180000-0000-0000-0000-0000000000a1', '2026-01-01' from generate_series(1, 201) g;
insert into work_order_closeout_items (org_id, work_order_id, project_id, position, name, required, owner_job_role)
select '31180000-0000-0000-0000-00000000000a', pg_temp.k('0001', g), '31180000-0000-0000-0000-0000000000b1', 1, 'Item', true, 'administrator' from generate_series(1, 201) g;
-- 201 claims, each with a late billing step for the Admin
insert into progress_claims (id, org_id, project_id, kind, currency, gross_amount, created_by)
select pg_temp.k('0002', g), '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000b1', 'progress', 'USD', 100, '31180000-0000-0000-0000-0000000000a1' from generate_series(1, 201) g;
insert into claim_billing_stages (org_id, claim_id, project_id, position, name, client_side, owner_role, started_on, target_days)
select '31180000-0000-0000-0000-00000000000a', pg_temp.k('0002', g), '31180000-0000-0000-0000-0000000000b1', 1, 'Late step', false, 'Admin', '2026-01-01', 1 from generate_series(1, 201) g;
-- 201 submitted claims and 201 rejected claims by the Engineer
insert into expense_claims (org_id, title, claimant_id, currency, status)
select '31180000-0000-0000-0000-00000000000a', 'c' || g, '31180000-0000-0000-0000-0000000000a2', 'USD', (array['Submitted', 'Rejected'])[1 + g % 2]::expense_claim_status from generate_series(1, 402) g;
-- 201 site-cash plans and 201 replenishments for the Admin to decide
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values
  ('31180000-0000-0000-0000-0000000000f1', '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000b1', '31180000-0000-0000-0000-0000000000a2', 1000, 'USD', '31180000-0000-0000-0000-0000000000a2');
insert into imprest_plans (org_id, float_id, month, status, author_id, submitted_at)
select '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000f1', ('2000-01-01'::date + (g || ' months')::interval)::date, 'Submitted', '31180000-0000-0000-0000-0000000000a2', now() from generate_series(1, 201) g;
insert into imprest_replenishments (org_id, float_id, kind, number, status, amount, requested_by, requested_at)
select '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000f1', 'replenishment', 'R-' || g, 'Requested', 1, '31180000-0000-0000-0000-0000000000a2', now() from generate_series(1, 201) g;
-- the Engineer's own Home: 201 tasks and 501 reports
insert into tasks (org_id, project_id, name, assignee_id)
select '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000b1', 't' || g, '31180000-0000-0000-0000-0000000000a2' from generate_series(1, 201) g;
insert into incident_reports (org_id, project_id, incident_date, type, severity, reported_by, lost_time)
select '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000b1', '2026-03-01', 'Other', 'Low', '31180000-0000-0000-0000-0000000000a2', true from generate_series(1, 501) g;
-- 201 clock-ins that wait, and 501 submitted daily reports
insert into people (id, org_id, code, name) values ('31180000-0000-0000-0000-0000000000d1', '31180000-0000-0000-0000-00000000000a', 'W1', 'Worker');
insert into phone_check_ins (org_id, work_order_id, worker_id, requester_id, work_date, hours, outcome, status)
select '31180000-0000-0000-0000-00000000000a', pg_temp.k('0001', g), '31180000-0000-0000-0000-0000000000d1', '31180000-0000-0000-0000-0000000000a2', '2026-03-01', 8, 'outside', 'pending' from generate_series(1, 201) g;
insert into daily_site_reports (org_id, project_id, work_order_id, work_date, author_id, status, submitted_at)
select '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000b1', pg_temp.k('0001', g), '2026-03-01', '31180000-0000-0000-0000-0000000000a2', 'submitted', now() from generate_series(1, 501) g;
-- 501 site days with people and no safety record
insert into attendance_days (org_id, project_id, work_order_id, worker_id, work_date, status, hours, source, recorded_by)
select '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000b1', pg_temp.k('0001', g), '31180000-0000-0000-0000-0000000000d1', '2026-03-01', 'present', 8, 'roster_tick', '31180000-0000-0000-0000-0000000000a1' from generate_series(1, 501) g;
-- 501 locked safety days, each with one talk and one officer entry that reports a near miss
insert into safety_days (id, org_id, project_id, work_order_id, work_date, status, submitted_at, author_id)
select pg_temp.k('0003', g), '31180000-0000-0000-0000-00000000000a', '31180000-0000-0000-0000-0000000000b1', pg_temp.k('0001', g), '2026-04-01', 'locked', now(), '31180000-0000-0000-0000-0000000000a2' from generate_series(1, 501) g;
insert into safety_toolbox_talks (org_id, day_id, topic, presenter, held_at)
select '31180000-0000-0000-0000-00000000000a', pg_temp.k('0003', g), 'Topic', 'Presenter', now() from generate_series(1, 501) g;
insert into safety_officer_entries (org_id, day_id, body, near_misses, author_id)
select '31180000-0000-0000-0000-00000000000a', pg_temp.k('0003', g), 'Entry', 1, '31180000-0000-0000-0000-0000000000a2' from generate_series(1, 501) g;
set local session_replication_role = origin;

set local role authenticated;
set local request.jwt.claims = '{"sub":"31180000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*)::int from my_waiting_billing_steps()), 201, 'every billing step that waits for the caller is listed');
select is((select count(*)::int from overdue_billing_steps_by_claim('31180000-0000-0000-0000-0000000000b1')), 201, 'every late claim of the project is marked');
select is((select count(*)::int from my_waiting_work_order_steps()), 201, 'every work order step that waits for the caller is listed');
select is((select count(*)::int from my_waiting_closeout_items()), 201, 'every close-out item that waits for the caller is listed');
select is((select count(*)::int from phone_check_in_requests()), 201, 'every waiting clock-in is listed');
select is((select count(*)::int from dsr_validation_queue()), 501, 'every submitted daily report is listed');
select is(my_waiting_for_you_count()::int, 201 * 3 + 501 + 201, 'the badge counts every claim, plan, replenishment, daily report and clock-in');
create temp table home as select my_home_needs() as j;
select is((select (j->'counts'->>'expense')::int from home), 201, 'Home counts every expense claim');
select is((select (j->'counts'->>'imprest')::int from home), 402, 'Home counts every site-cash request');
select is((select jsonb_array_length(j->'sources'->'billingSteps') from home), 201, 'Home lists every billing step');
create temp table inbox as select approvals_inbox() as j;
select results_eq($$select k, jsonb_array_length(j->k) from inbox, unnest(array['expenses', 'imprestPlans', 'imprestReplenishments']) k$$,
  $$values ('expenses', 200), ('imprestPlans', 200), ('imprestReplenishments', 200)$$, 'Approvals sends 200 rows of a longer list, and 200 tells the page to read that list in full');
select is(jsonb_array_length(get_safety_summary_detail('lost_time_incidents', null, '2026-03-01')), 501, 'the safety detail lists every lost time incident');
select is(jsonb_array_length(get_safety_summary_detail('days_without_record', null, '2026-03-01')), 501, 'the safety detail lists every day without a record');
select is(jsonb_array_length(get_safety_summary_detail('toolbox_talks', null, '2026-04-01')), 501, 'the safety detail lists every toolbox talk');
select is(jsonb_array_length(get_safety_summary_detail('near_misses', null, '2026-04-01')), 501, 'the safety detail lists every near miss entry');
select is(jsonb_array_length((select sources->'billing'->'data' from project_plan_actual_sources(array['31180000-0000-0000-0000-0000000000b1']::uuid[]))), 502, 'plan against actual reads the billing of every work order');

set local request.jwt.claims = '{"sub":"31180000-0000-0000-0000-0000000000a2","role":"authenticated"}';
create temp table mine as select my_home() as j;
select is((select jsonb_array_length(j->'tasks') from mine), 201, 'the phone home lists every task of the caller');
select is((select jsonb_array_length(j->'issues') from mine), 501, 'the phone home lists every report of the caller');
select is(jsonb_array_length(my_home_needs()->'sources'->'expenseClaims'->'rows'), 201, 'Home reads every rejected claim of the caller');
reset role;

-- 3118 changes rows only: the caller rights, search path and grants of each function stay as they were.
select results_eq(
  $$select p.proname::text collate "default", p.prosecdef, p.provolatile::text collate "default", array_to_string(p.proconfig, ',') collate "default" from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
      'my_waiting_billing_steps', 'overdue_billing_steps_by_claim', 'my_waiting_work_order_steps', 'my_waiting_closeout_items', 'my_waiting_for_you_count', 'my_home_needs',
      'my_home', 'phone_check_in_requests', 'dsr_validation_queue', 'get_safety_summary_detail', 'project_plan_actual_sources']) order by p.proname collate "C"$$,
  $$values ('dsr_validation_queue', true, 's', 'search_path=public, pg_temp'),
      ('get_safety_summary_detail', true, 's', 'search_path=public, pg_temp'), ('my_home', true, 's', 'search_path=public, pg_temp'),
      ('my_home_needs', false, 's', 'search_path=public, pg_temp'), ('my_waiting_billing_steps', true, 's', 'search_path=public, pg_temp'),
      ('my_waiting_closeout_items', false, 's', 'search_path=public'), ('my_waiting_for_you_count', false, 's', 'search_path=public, pg_temp'),
      ('my_waiting_work_order_steps', false, 's', 'search_path=public'), ('overdue_billing_steps_by_claim', true, 's', 'search_path=public, pg_temp'),
      ('phone_check_in_requests', true, 's', 'search_path=public, pg_temp'), ('project_plan_actual_sources', false, 's', 'search_path=public, pg_temp')$$,
  'each function keeps its caller rights and search path');
select is_empty(
  $$select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
      'my_waiting_billing_steps', 'overdue_billing_steps_by_claim', 'my_waiting_work_order_steps', 'my_waiting_closeout_items', 'my_waiting_for_you_count', 'my_home_needs',
      'my_home', 'phone_check_in_requests', 'dsr_validation_queue', 'get_safety_summary_detail', 'project_plan_actual_sources'])
      and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))$$,
  'only signed-in people may call them');
select * from finish();
rollback;
