-- LOCAL ONLY (#3953). Times the two daily sales reads for one month on the large-org seeds (large-org-seed.sql, large-org-field-seed.sql,
-- daily-sales-seed.sql). Run as the database owner in the stack's DB container, for example:
--   docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qX -f - < scripts/perf/daily-sales-explain.sql
-- Part 1 times each call five times with nothing else running in the session: read the times from it. Part 2 prints the plan of the statements
-- INSIDE the two functions with auto_explain (buffers, no per-node timing, only statements over 150 ms), because the function is one scan.
-- Roles: an Admin (money on every project), a Project Manager (money on managed projects only) and an Engineer (no money).
\set ON_ERROR_STOP on
\timing on
set client_min_messages = log;

select id as admin_id from public.profiles where org_id = '00000000-0000-0000-0000-000000000001' and role = 'Admin' and status = 'active' order by id limit 1 \gset
select id as engineer_id from public.profiles where org_id = '00000000-0000-0000-0000-000000000001' and role = 'Engineer' and built_in_role is null and status = 'active' order by id limit 1 \gset
select p.project_manager_id as pm_id from public.projects p join public.work_orders w on w.project_id = p.id and w.wo_number like 'LF-WO-%' where p.project_manager_id is not null
  group by p.project_manager_id order by count(*) desc limit 1 \gset
select id as one_wo from public.work_orders where wo_number like 'LF-WO-%' order by wo_number limit 1 \gset

\echo '## rows and period'
select count(*) as reports_in_month, (select count(*) from public.dsr_progress_lines l join public.daily_site_reports d on d.id = l.report_id
        where d.work_date between current_date - 30 and current_date - 1) as lines_in_month
  from public.daily_site_reports where work_date between current_date - 30 and current_date - 1;

-- The filters of the cases, as text that the calls below paste in.
\set month 'jsonb_build_object(''from'', current_date - 30, ''to'', current_date - 1'
\set page50 :month ', ''limit'', 50)'
\set page1000 :month ', ''limit'', 1000)'
\set totals :month ')'
\set one_wo_page :month ', ''limit'', 50, ''work_order_id'', ' :'one_wo' '::uuid)'

\echo '########## PART 1: times, five calls each (milliseconds are the "Time:" lines)'
\echo '## ADMIN page, 50 rows, one month'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
\echo '## ADMIN page of 1000 rows, the export, one month'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page1000)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page1000)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page1000)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page1000)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page1000)::text) as answer_bytes; rollback;
\echo '## ADMIN totals, one month'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
\echo '## ADMIN page, 50 rows, one work order'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:one_wo_page)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:one_wo_page)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:one_wo_page)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:one_wo_page)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:one_wo_page)::text) as answer_bytes; rollback;
\echo '## PROJECT MANAGER page, 50 rows, one month'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
\echo '## PROJECT MANAGER totals, one month'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
\echo '## ENGINEER page, 50 rows, one month'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
\echo '## ENGINEER totals, one month'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;

\echo '########## PART 2: the plans of the statements inside the functions'
load 'auto_explain';
\if :{?min_ms}
\else
  \set min_ms 150
\endif
set auto_explain.log_min_duration = :min_ms;
set auto_explain.log_analyze = on;
set auto_explain.log_timing = off;
set auto_explain.log_buffers = on;
set auto_explain.log_nested_statements = on;
set auto_explain.log_format = text;
\echo '## ADMIN page, 50 rows, one month'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
\echo '## ADMIN page of 1000 rows, the export, one month'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page1000)::text) as answer_bytes; rollback;
\echo '## ADMIN totals, one month'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
\echo '## ADMIN page, 50 rows, one work order'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:one_wo_page)::text) as answer_bytes; rollback;
\echo '## PROJECT MANAGER page, 50 rows, one month'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
\echo '## PROJECT MANAGER totals, one month'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
\echo '## ENGINEER page, 50 rows, one month'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:page50)::text) as answer_bytes; rollback;
\echo '## ENGINEER totals, one month'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:totals)::text) as answer_bytes; rollback;
