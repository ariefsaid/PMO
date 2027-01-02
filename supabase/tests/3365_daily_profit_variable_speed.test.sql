-- 3365_daily_profit_variable_speed.test.sql — the variable costs of a period do not look up bills, claims and report lines that have no part in it.
-- Migration under test: 3365. It counts the calls and the rows that the database really reads, never seconds. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   dp_fuel_bills: dp_cost_fuel reads the live bills of every purchase ...................... 'FUEL-1 ...'
--   dp_cost_expenses asks the local day of every claim ...................................... 'CLAIM-1 ...'
--   dp_vendor_lines joins every line with its crew, and then drops the own crews ............ 'CREW-1 ...'
--   dp_sub_report_crew: the lines without a crew are left out ............................... 'CREW-2 ...'
begin;
create extension if not exists pgtap;
select plan(7);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3365-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values (pg_temp.u('org'), 'DPV Org', 'IDR', 'Asia/Jakarta');
insert into companies (id, org_id, name, type) values (pg_temp.u('vendor'), pg_temp.u('org'), 'Made-up vendor', 'Vendor');
insert into projects (id, org_id, pmo_project_number, name, status, currency) values (pg_temp.u('p'), pg_temp.u('org'), 'DPV-1', 'Project 1', 'Ongoing Project', 'IDR');
insert into daily_profit_settings (org_id, fuel_method) values (pg_temp.u('org'), 'price');
insert into crews (id, org_id, code, name, kind, vendor_company_id) values
  (pg_temp.u('own'), pg_temp.u('org'), 'DPV-O', 'Own crew', 'own', null), (pg_temp.u('sub'), pg_temp.u('org'), 'DPV-S', 'Vendor crew', 'vendor', pg_temp.u('vendor'));
-- Bills without a date of their own, so the day of each bill that is read is asked from its moment
create function pg_temp.bill(p_from int, p_to int) returns void language sql as $$
  insert into procurements (id, org_id, project_id, title, status, currency, vendor_id, is_subcontract) select pg_temp.u('b' || n), pg_temp.u('org'), pg_temp.u('p'), 'Goods ' || n, 'Ordered', 'IDR', pg_temp.u('vendor'), false from generate_series(p_from, p_to) n;
  insert into procurement_invoices (id, org_id, procurement_id, amount, currency, created_at, status, tax_treatment, tax_amount) select pg_temp.u('i' || n), pg_temp.u('org'), pg_temp.u('b' || n), 3000, 'IDR', '2026-10-06 03:00+00', 'Received', 'exclusive', 0 from generate_series(p_from, p_to) n $$;
-- Claims with a total that their lines do not hold, approved on the day given
create function pg_temp.claim(p_from int, p_to int, p_day date) returns void language sql as $$
  insert into expense_claims (id, org_id, title, kind, claimant_id, project_id, currency, amount, status, approved_at)
    select pg_temp.u('c' || n), pg_temp.u('org'), 'Claim ' || n, 'claim', pg_temp.u('author'), pg_temp.u('p'), 'IDR', 500, 'Approved', p_day + time '03:00' from generate_series(p_from, p_to) n $$;
create function pg_temp.report(p_from int, p_to int, p_report_crew text, p_line_crew text) returns void language sql as $$
  insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at, foreman_person_id, crew_id)
    select pg_temp.u('r' || n), pg_temp.u('org'), pg_temp.u('p'), pg_temp.u('wo'), '2026-10-07', 'submitted', pg_temp.u('author'), now(), pg_temp.u('w' || n), pg_temp.u(p_report_crew) from generate_series(p_from, p_to) n;
  insert into dsr_progress_lines (org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, crew_id)
    select pg_temp.u('org'), pg_temp.u('r' || n), 1, pg_temp.u('wo'), pg_temp.u('l'), 5, 'm', case when p_line_crew is not null then pg_temp.u(p_line_crew) end from generate_series(p_from, p_to) n $$;

set local track_functions = 'all';
create function pg_temp.day_calls(p_sql text) returns bigint language plpgsql as $$
declare v bigint := coalesce((select s.calls from pg_stat_xact_user_functions s where s.schemaname = 'public' and s.funcname = 'org_date'), 0);
begin
  execute format('select count(*) from public.%I($1, $2, $3, $4)', p_sql) using pg_temp.u('org'), array[pg_temp.u('p')], '2026-10-01'::date, '2026-10-31'::date;
  return coalesce((select s.calls from pg_stat_xact_user_functions s where s.schemaname = 'public' and s.funcname = 'org_date'), 0) - v;
end $$;
create function pg_temp.crew_reads() returns bigint language plpgsql as $$
declare v bigint; q text := $q$select sum(s.seq_tup_read + coalesce(s.idx_tup_fetch, 0)) from pg_stat_xact_user_tables s where s.schemaname = 'public' and s.relname = 'crews'$q$; w bigint;
begin
  execute q into v;
  perform count(*) from public.dp_vendor_lines(pg_temp.u('org'), array[pg_temp.u('p')], '2026-10-01', '2026-10-31');
  execute q into w;
  return w - v;
end $$;

-- ── fuel ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.bill(1, 1);
insert into dp_bill_covers (org_id, invoice_id, group_key, cover_from, cover_to) values (pg_temp.u('org'), pg_temp.u('i1'), 'fuel', '2026-10-01', '2026-10-03');
create temp table seen as select pg_temp.day_calls('dp_cost_fuel') as fuel;
select pg_temp.bill(2, 21);
select ok((select fuel > 0 from seen), 'FUEL-0 the bill that covers days of fuel is read');
select is(pg_temp.day_calls('dp_cost_fuel'), (select fuel from seen), 'FUEL-1 twenty more bills without days of fuel: no more bills are read');

-- ── expenses ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.claim(1, 2, '2026-10-07');
alter table seen add claims bigint; update seen set claims = pg_temp.day_calls('dp_cost_expenses');
select pg_temp.claim(3, 22, '2026-03-04');
select is(pg_temp.day_calls('dp_cost_expenses'), (select claims from seen), 'CLAIM-1 twenty more claims of an earlier month: their local day is not asked');
select is((select sum(c.missing_count)::integer from public.dp_cost_expenses(pg_temp.u('org'), array[pg_temp.u('p')], '2026-10-01', '2026-10-31') c), 2, 'CLAIM-2 the two claims of the month are counted as incomplete');

-- ── vendor crews ────────────────────────────────────────────────────────────────────────────────────
set local enable_seqscan = off; set local enable_bitmapscan = off; set local enable_hashjoin = off; set local enable_mergejoin = off; set local join_collapse_limit = 1;
select pg_temp.report(1, 2, 'sub', null);
select pg_temp.report(3, 4, 'own', 'sub');
select pg_temp.report(5, 5, 'sub', 'own');
alter table seen add crews bigint; update seen set crews = pg_temp.crew_reads();
select pg_temp.report(6, 45, 'own', null);
select ok((select crews > 0 from seen), 'CREW-0 the vendor crews are looked up');
select is(pg_temp.crew_reads(), (select crews from seen), 'CREW-1 forty more lines of the own crews: no crew is looked up for them');
select is((select count(*)::integer from public.dp_vendor_lines(pg_temp.u('org'), array[pg_temp.u('p')], '2026-10-01', '2026-10-31')), 4, 'CREW-2 a line belongs to its own crew, else to the crew of its report');
select * from finish();
rollback;
