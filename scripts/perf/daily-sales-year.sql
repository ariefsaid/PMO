-- LOCAL ONLY (#3953). Times the two daily sales reads over one YEAR on the large-org seeds, with and without the no_rate filter, as an Admin, a Project Manager and an Engineer.
-- Run through scripts/perf/daily-sales-explain.sh with DS_SQL=scripts/perf/daily-sales-year.sql. Read the "Time:" lines. Three calls each.
\set ON_ERROR_STOP on
\timing on
select id as admin_id from public.profiles where org_id = '00000000-0000-0000-0000-000000000001' and role = 'Admin' and status = 'active' order by id limit 1 \gset
select id as engineer_id from public.profiles where org_id = '00000000-0000-0000-0000-000000000001' and role = 'Engineer' and built_in_role is null and status = 'active' order by id limit 1 \gset
select p.project_manager_id as pm_id from public.projects p join public.work_orders w on w.project_id = p.id and w.wo_number like 'LF-WO-%' where p.project_manager_id is not null group by p.project_manager_id order by count(*) desc limit 1 \gset
\echo '## rows in the year'
select count(*) as reports_in_year, min(work_date) as first_day, max(work_date) as last_day from public.daily_site_reports where work_date between current_date - 365 and current_date - 1;
\set year 'jsonb_build_object(''from'', current_date - 365, ''to'', current_date - 1'
\echo '## ADMIN, page, 50 rows, one year'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
\set arg :year  ', ''limit'', 50)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## ADMIN, page, 1000 rows, one year'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
\set arg :year  ', ''limit'', 1000)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## ADMIN, totals, one year'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
\set arg :year  ')'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
\echo '## ADMIN, page, 50 rows, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
\set arg :year ', ''no_rate'', true' ', ''limit'', 50)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## ADMIN, page, 1000 rows, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
\set arg :year ', ''no_rate'', true' ', ''limit'', 1000)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## ADMIN, totals, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'admin_id') as claims \gset
\set arg :year ', ''no_rate'', true' ')'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
\echo '## PM, page, 50 rows, one year'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
\set arg :year  ', ''limit'', 50)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## PM, page, 1000 rows, one year'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
\set arg :year  ', ''limit'', 1000)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## PM, totals, one year'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
\set arg :year  ')'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
\echo '## PM, page, 50 rows, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
\set arg :year ', ''no_rate'', true' ', ''limit'', 50)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## PM, page, 1000 rows, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
\set arg :year ', ''no_rate'', true' ', ''limit'', 1000)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## PM, totals, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'pm_id') as claims \gset
\set arg :year ', ''no_rate'', true' ')'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
\echo '## ENGINEER, page, 50 rows, one year'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
\set arg :year  ', ''limit'', 50)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## ENGINEER, page, 1000 rows, one year'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
\set arg :year  ', ''limit'', 1000)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## ENGINEER, totals, one year'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
\set arg :year  ')'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
\echo '## ENGINEER, page, 50 rows, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
\set arg :year ', ''no_rate'', true' ', ''limit'', 50)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## ENGINEER, page, 1000 rows, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
\set arg :year ', ''no_rate'', true' ', ''limit'', 1000)'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_page(:arg)::text) as answer_bytes; rollback;
\echo '## ENGINEER, totals, no_rate, one year'
select format('{"sub":"%s","role":"authenticated"}', :'engineer_id') as claims \gset
\set arg :year ', ''no_rate'', true' ')'
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
begin; select set_config('request.jwt.claims', :'claims', true); set local role authenticated;
select length(public.daily_sales_totals(:arg)::text) as answer_bytes; rollback;
