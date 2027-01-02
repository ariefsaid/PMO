-- 3366_daily_profit_revenue_speed.test.sql — the revenue of a day stores only the report lines that wait for their validation.
-- Migration under test: 3366. It counts the rows that the statement really reads from a stored set, never seconds. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   "lines" is materialized, so every validated line is stored and read again ............... 'STORED-1 ...'
--   dpr_validated_apart: "where x.is_validated" is left out ................................. 'SAME-1 ...'
begin;
create extension if not exists pgtap;
select plan(4);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3366-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values (pg_temp.u('org'), 'DPR Org', 'IDR', 'Asia/Jakarta');
insert into projects (id, org_id, pmo_project_number, name, status, currency) values (pg_temp.u('p'), pg_temp.u('org'), 'DPR-1', 'Project 1', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values (pg_temp.u('wo'), pg_temp.u('org'), pg_temp.u('p'), 'DPR-WO-1', 'Order 1', 'Issued', 1000, 'exclusive', 0, 'IDR');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values (pg_temp.u('q'), pg_temp.u('org'), pg_temp.u('p'), 'D1', 'Weld pipe', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values (pg_temp.u('l'), pg_temp.u('org'), pg_temp.u('wo'), pg_temp.u('q'), 1000);
-- one report with one line of 5 m for each number. A validated line has its amount of 70
create function pg_temp.report(p_from int, p_to int, p_status text) returns void language sql as $$
  insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at, foreman_person_id, validated_by, validated_at)
    select pg_temp.u('r' || n), pg_temp.u('org'), pg_temp.u('p'), pg_temp.u('wo'), '2026-10-07', p_status, pg_temp.u('author'), now(), pg_temp.u('w' || n),
           case when p_status = 'validated' then pg_temp.u('boss') end, case when p_status = 'validated' then now() end from generate_series(p_from, p_to) n;
  insert into dsr_progress_lines (org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, frozen_amount)
    select pg_temp.u('org'), pg_temp.u('r' || n), 1, pg_temp.u('wo'), pg_temp.u('l'), 5, 'm', case when p_status = 'validated' then 70 end from generate_series(p_from, p_to) n $$;
create function pg_temp.stored_reads() returns numeric language plpgsql as $$
declare v json;
begin
  execute 'explain (analyze, timing off, costs off, format json) ' || (select split_part(p.prosrc, '$q$', 2) from pg_proc p where p.oid = 'public.dp_revenue_days(uuid,uuid[],date,date)'::regprocedure)
    into v using pg_temp.u('org'), array[pg_temp.u('p')], '2026-10-01'::date, '2026-10-31'::date;
  return (select round(sum((n ->> 'Actual Rows')::numeric * (n ->> 'Actual Loops')::numeric + coalesce((n ->> 'Rows Removed by Filter')::numeric, 0) * (n ->> 'Actual Loops')::numeric))
            from jsonb_path_query(v::jsonb, 'strict $.** ? (@."Node Type" == "CTE Scan" && (@."CTE Name" == "lines" || @."CTE Name" == "waiting"))') n);
end $$;
create function pg_temp.revenue() returns text language sql as $$
  select string_agg(trim_scale(r.validated) || ' ' || trim_scale(r.waiting) || ' ' || r.foreign_revenue_count || ' ' || r.no_rate_count, ', ') from public.dp_revenue_days(pg_temp.u('org'), array[pg_temp.u('p')], '2026-10-01', '2026-10-31') r $$;

select pg_temp.report(1, 3, 'submitted');
select pg_temp.report(4, 13, 'validated');
create temp table seen as select pg_temp.stored_reads() as few;
select pg_temp.report(14, 53, 'validated');
select cmp_ok((select few from seen), '>=', 3::numeric, 'STORED-0 the three lines that wait are stored, because their rate is looked up once');
select is(pg_temp.stored_reads(), (select few from seen), 'STORED-1 five times as many validated lines: the statement reads no more rows from a stored set');
select is(pg_temp.revenue(), '3500 150 0 0', 'SAME-1 fifty validated lines have their own amount, and three lines that wait have the rate of the order');
update dsr_progress_lines set frozen_amount = null where report_id = pg_temp.u('r4');
select is(pg_temp.revenue(), '3430 150 0 1', 'SAME-2 a validated line without an amount is counted as a line without a rate');
select * from finish();
rollback;
