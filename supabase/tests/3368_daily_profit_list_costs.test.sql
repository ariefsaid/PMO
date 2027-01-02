-- 3368_daily_profit_list_costs.test.sql — the costs of a period read each row once, and only the rows of their own group.
-- Migration under test: 3368. It counts the calls and the rows that the database really reads, never seconds. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   dp_sub_one_read: dp_cost_subcontract reads the vendor lines again for its certificates ... 'WORK-1 ...'
--   dp_sub_own: "or true" in the purchases of dp_cost_subcontract .......................... 'BILL-1 ...'
--   dp_mark_buys: dp_cost_materials takes every paid purchase for a mark ................... 'BILL-3 ...'
--   dp_goods_cost asks the receipt lines for each use ...................................... 'RECEIPT-1 ...'
--   dp_claim_day: the local day of every claim near the period is asked .................... 'CLAIM-1 ...'
--   mut:dp_sub_claim in dp_placed_work ..................................................... 'SAME-2 ...'
--   the lines under two certificates are not made distinct .................................. 'SAME-3 ...'
--   dp_currency_sum is called for a day without another currency ........................... 'MONEY-1 ...'
begin;
create extension if not exists pgtap;
select plan(17);

-- ── fixture ─────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3368-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values (pg_temp.u('org'), 'DPC Org', 'IDR', 'Asia/Jakarta');
insert into companies (id, org_id, name, type) values (pg_temp.u('vendor'), pg_temp.u('org'), 'Made-up vendor', 'Vendor');
insert into daily_profit_settings (org_id, fuel_method) values (pg_temp.u('org'), 'price');
insert into crews (id, org_id, code, name, kind, vendor_company_id) values (pg_temp.u('sub'), pg_temp.u('org'), 'DPC-S', 'Vendor crew', 'vendor', pg_temp.u('vendor'));
insert into projects (id, org_id, pmo_project_number, name, status, currency) select pg_temp.u(k), pg_temp.u('org'), 'DPC-' || k, 'Project ' || k, 'Ongoing Project', 'IDR' from unnest(array['p', 'q', 'r', 's', 'goods', 'claims', 'money']) k;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency)
  select pg_temp.u('wo-' || k), pg_temp.u('org'), pg_temp.u(k), 'DPC-WO-' || k, 'Order ' || k, 'Issued', 1000, 'exclusive', 0, 'IDR' from unnest(array['p', 'q', 'r', 's']) k;
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values (pg_temp.u('pipe'), pg_temp.u('org'), pg_temp.u('p'), 'P', 'Pipe', 'm', 100, 1);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) select pg_temp.u('wl-' || k), pg_temp.u('org'), pg_temp.u('wo-' || k), pg_temp.u('pipe'), 100 from unnest(array['p', 'q', 'r', 's']) k;
insert into subcontractor_rate_lines (org_id, vendor_company_id, boq_item_id, unit, rate, currency, effective_from, version) values (pg_temp.u('org'), pg_temp.u('vendor'), pg_temp.u('pipe'), 'm', 10, 'IDR', '2026-01-01', 1);

-- a validated report of the vendor crew on one project, with p_lines lines of 5 m
create function pg_temp.report(k text, prj text, day date, p_lines int default 1) returns void language sql as $$
  insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at, foreman_person_id, validated_by, validated_at)
    values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(prj), pg_temp.u('wo-' || prj), day, 'validated', pg_temp.u('author'), now(), pg_temp.u('w' || k), pg_temp.u('boss'), now());
  insert into dsr_progress_lines (org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, crew_id, frozen_amount)
    select pg_temp.u('org'), pg_temp.u(k), n, pg_temp.u('wo-' || prj), pg_temp.u('wl-' || prj), 5, 'm', pg_temp.u('sub'), 70 from generate_series(1, p_lines) n $$;
create function pg_temp.buy(k text, prj text, sub boolean) returns void language sql as $$
  insert into procurements (id, org_id, project_id, title, status, currency, vendor_id, is_subcontract) values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(prj), k, 'Ordered', 'IDR', pg_temp.u('vendor'), sub) $$;
-- a bill without a date of its own, so its day is asked from its moment each time that somebody reads it
create function pg_temp.bill(k text, buy text, amount numeric, cert text default null) returns void language sql as $$
  insert into procurement_invoices (id, org_id, procurement_id, amount, currency, created_at, status, tax_treatment, tax_amount, certificate_id)
    values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(buy), amount, 'IDR', '2026-10-06 03:00+00', 'Received', 'exclusive', 0, pg_temp.u(cert)) $$;
create function pg_temp.pay(buy text, bill text, amount numeric) returns void language sql as $$
  insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency, created_at) values (pg_temp.u('org'), pg_temp.u(buy), pg_temp.u(bill), 'Paid', '2026-10-20', amount, 'IDR', now()) $$;
-- a certificate covers one month
create function pg_temp.cert(k text, buy text, prj text, f date) returns void language sql as $$
  insert into subcontract_certificates (id, org_id, procurement_id, po_id, project_id, work_order_id, vendor_company_id, currency, period_start, period_end, status, gross, backcharge_total, net, prepared_by, invoice_id)
    values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(buy), pg_temp.u(k || 'po'), pg_temp.u(prj), pg_temp.u('wo-' || prj), pg_temp.u('vendor'), 'IDR', f, (f + interval '1 month - 1 day')::date, 'billed', 0, 0, 0, pg_temp.u('boss'), pg_temp.u(k || 'i')) $$;

set local track_functions = 'all';
create function pg_temp.calls(p_fn text) returns bigint language sql volatile as $$
  select coalesce(sum(s.calls), 0)::bigint from pg_stat_xact_user_functions s where s.schemaname = 'public' and s.funcname = p_fn $$;
create function pg_temp.reads(p_table text) returns bigint language sql volatile as $$
  select coalesce(sum(s.seq_tup_read + coalesce(s.idx_tup_fetch, 0)), 0)::bigint from pg_stat_xact_user_tables s where s.schemaname = 'public' and s.relname = p_table $$;
-- how often the cost or revenue function p_sql of one project calls p_what, or how many rows of the table p_what it reads
create function pg_temp.asked(p_sql text, prj text, p_what text, p_rows boolean default false) returns bigint language plpgsql as $$
declare v bigint := case when p_rows then pg_temp.reads(p_what) else pg_temp.calls(p_what) end;
begin
  execute format('select count(*) from public.%I($1, $2, $3, $4)', p_sql) using pg_temp.u('org'), array[pg_temp.u(prj)], '2026-10-01'::date, '2026-10-31'::date;
  return case when p_rows then pg_temp.reads(p_what) else pg_temp.calls(p_what) end - v;
end $$;
create function pg_temp.sub(prj text) returns text language sql as $$
  select string_agg(to_char(c.work_date, 'MM-DD') || ' ' || trim_scale(c.amount) || ' est ' || trim_scale(c.estimate_amount) || ' n ' || c.record_count, ', ' order by c.work_date)
    from public.dp_cost_subcontract(pg_temp.u('org'), array[pg_temp.u(prj)], '2026-10-01', '2026-10-31') c $$;

-- ── the work of vendor crews ────────────────────────────────────────────────────────────────────────
select pg_temp.report('p1', 'p', '2026-10-05'), pg_temp.report('p2', 'p', '2026-10-06'), pg_temp.report('p3', 'p', '2026-09-28');
select pg_temp.buy('pb', 'p', true), pg_temp.cert('pc', 'pb', 'p', '2026-10-01'), pg_temp.bill('pi', 'pb', 300, 'pc'), pg_temp.cert('pd', 'pb', 'p', '2026-09-01'), pg_temp.bill('pj', 'pb', 45, 'pd'), pg_temp.pay('pb', 'pj', 45);
select is(pg_temp.asked('dp_cost_subcontract', 'p', 'dp_vendor_lines'), 1::bigint, 'WORK-1 the work of the period and the work of its certificates are read in one pass');
select is(pg_temp.sub('p'), '10-05 150 est 0 n 1, 10-06 150 est 0 n 1', 'SAME-1 the bill of October is split over its days, and the bill of September, paid in October, stays on the day of its work');

-- ── the bills of each group ─────────────────────────────────────────────────────────────────────────
create temp table seen as select pg_temp.asked('dp_cost_subcontract', 'p', 'org_date') as sub_bills;
select pg_temp.buy('pg' || n, 'p', false), pg_temp.bill('pgi' || n, 'pg' || n, 50), pg_temp.pay('pg' || n, 'pgi' || n, 50) from generate_series(1, 20) n;
select ok((select sub_bills > 0 from seen), 'BILL-0 the bill of the subcontract is read');
select is(pg_temp.asked('dp_cost_subcontract', 'p', 'org_date'), (select sub_bills from seen), 'BILL-1 twenty more paid bills of goods: the cost of subcontractors reads none of them');
select pg_temp.buy('g' || n, 'goods', false), pg_temp.bill('gi' || n, 'g' || n, 50), pg_temp.pay('g' || n, 'gi' || n, 50) from generate_series(1, 22) n;
select ok(pg_temp.asked('dp_direct_goods', 'goods', 'org_date') >= 22, 'BILL-2 the rule of goods reads the twenty-two paid bills of goods');
select is(pg_temp.asked('dp_cost_materials', 'goods', 'org_date'), pg_temp.asked('dp_direct_goods', 'goods', 'org_date'), 'BILL-3 and the cost of materials reads none of them a second time for its marks');
select is((select trim_scale(sum(c.amount)) from public.dp_cost_materials(pg_temp.u('org'), array[pg_temp.u('goods')], '2026-10-01', '2026-10-31') c), 1100::numeric, 'BILL-4 and they are the cost');

-- ── the receipts of goods ───────────────────────────────────────────────────────────────────────────
set local enable_seqscan = off; set local enable_bitmapscan = off; set local enable_hashjoin = off; set local enable_mergejoin = off; set local enable_indexonlyscan = off;
create function pg_temp.receive(p_from int, p_to int) returns void language sql as $$
  insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) select pg_temp.u('gl' || n), pg_temp.u('org'), pg_temp.u('g' || n), 'Cement', 5, 10 from generate_series(p_from, p_to) n;
  insert into procurement_receipts (id, org_id, procurement_id, status, receipt_date, created_at) select pg_temp.u('gr' || n), pg_temp.u('org'), pg_temp.u('g' || n), 'Complete', '2026-10-10', now() from generate_series(p_from, p_to) n;
  insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) select pg_temp.u('gr' || n), pg_temp.u('gl' || n), pg_temp.u('org'), 5, pg_temp.u('boss') from generate_series(p_from, p_to) n $$;
select pg_temp.receive(1, 2);
alter table seen add receipt_lines bigint; update seen set receipt_lines = pg_temp.asked('dp_cost_materials', 'goods', 'procurement_receipt_lines', true);
select pg_temp.receive(3, 22);
select is(pg_temp.asked('dp_cost_materials', 'goods', 'procurement_receipt_lines', true) - (select receipt_lines from seen), 20::bigint, 'RECEIPT-1 twenty more receipts with one line: each line is read once');

reset enable_seqscan; reset enable_bitmapscan; reset enable_hashjoin; reset enable_mergejoin; reset enable_indexonlyscan;

-- ── claims ──────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.claim(p_from int, p_to int, p_line numeric) returns void language sql as $$
  insert into expense_claims (id, org_id, title, kind, claimant_id, project_id, currency, amount, status, approved_at)
    select pg_temp.u('c' || n), pg_temp.u('org'), 'Claim ' || n, 'claim', pg_temp.u('author'), pg_temp.u('claims'), 'IDR', 500, 'Approved', '2026-10-07 03:00+00' from generate_series(p_from, p_to) n;
  insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount) select pg_temp.u('cl' || n), pg_temp.u('org'), pg_temp.u('c' || n), '2026-10-06', 'Other', 'Made up', p_line from generate_series(p_from, p_to) n $$;
select pg_temp.claim(1, 2, 400);
alter table seen add claims bigint; update seen set claims = pg_temp.asked('dp_cost_expenses', 'claims', 'org_date');
select pg_temp.claim(3, 22, 500);
select is(pg_temp.asked('dp_cost_expenses', 'claims', 'org_date'), (select claims from seen), 'CLAIM-1 twenty more claims of the month whose lines add up: their local day is not asked');
select is((select string_agg(to_char(c.work_date, 'MM-DD') || ' ' || trim_scale(c.amount) || ' missing ' || c.missing_count, ', ' order by c.work_date)
             from public.dp_cost_expenses(pg_temp.u('org'), array[pg_temp.u('claims')], '2026-10-01', '2026-10-31') c), '10-06 10800 missing 0, 10-07 0 missing 2', 'CLAIM-2 the two claims that do not add up are marked on the day of their approval');

-- ── certificates that share work ────────────────────────────────────────────────────────────────────
-- Two certificates of one month. The live one claims one day. The other one covers the rest, and its bill is voided
select pg_temp.report('q1', 'q', '2026-10-05'), pg_temp.report('q2', 'q', '2026-10-20');
select pg_temp.buy('qb', 'q', true), pg_temp.cert('qa', 'qb', 'q', '2026-10-01'), pg_temp.cert('qc', 'qb', 'q', '2026-10-01'), pg_temp.bill('qi', 'qb', 80, 'qa'), pg_temp.bill('qv', 'qb', 900, 'qc');
insert into subcontract_certificate_claims (org_id, certificate_id, work_order_id, work_date, work_order_line_id, crew_id, boq_item_id, quantity)
  values (pg_temp.u('org'), pg_temp.u('qa'), pg_temp.u('wo-q'), '2026-10-05', pg_temp.u('wl-q'), pg_temp.u('sub'), pg_temp.u('pipe'), 5);
update procurement_invoices set voided_at = '2026-10-21', voided_by = pg_temp.u('boss'), void_reason = 'made up', erp_cancelled_at = '2026-10-21' where id = pg_temp.u('qv');
select is(pg_temp.sub('q'), '10-05 80 est 0 n 1, 10-20 50 est 50 n 1', 'SAME-2 a live bill takes only the days that its certificate claims, and a voided bill takes no estimate away');
-- Two certificates of one month without claims, both with a bill in another currency than the order. No bill replaces the work, and the line under both counts once
select pg_temp.report('r1', 'r', '2026-10-12');
select pg_temp.buy('rb', 'r', true), pg_temp.cert('ra', 'rb', 'r', '2026-10-01'), pg_temp.cert('rc', 'rb', 'r', '2026-10-01'), pg_temp.bill('ri', 'rb', 7, 'ra'), pg_temp.bill('rj', 'rb', 9, 'rc');
update procurement_invoices set currency = 'USD' where procurement_id = pg_temp.u('rb');
select is((select string_agg(to_char(c.work_date, 'MM-DD') || ' ' || trim_scale(c.amount) || ' est ' || trim_scale(c.estimate_amount) || ' ' || c.foreign_count || ' ' || c.foreign_amounts, ', ')
             from public.dp_cost_subcontract(pg_temp.u('org'), array[pg_temp.u('r')], '2026-10-01', '2026-10-31') c), '10-12 50 est 50 2 {"USD": 16.00}', 'SAME-3 a line under two certificates is one record');
-- The same two certificates, one with a live bill: it takes the estimate of the line away
update procurement_invoices set currency = 'IDR' where id = pg_temp.u('rj');
select is((select trim_scale(c.amount) || ' est ' || trim_scale(c.estimate_amount) from public.dp_cost_subcontract(pg_temp.u('org'), array[pg_temp.u('r')], '2026-10-01', '2026-10-31') c), '9 est 0', 'SAME-4 a live bill on one of them replaces the estimate');

-- ── other currencies ────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.asked('dp_cost_subcontract', 'p', 'dp_currency_sum') + pg_temp.asked('dp_cost_fuel', 'p', 'dp_currency_sum') + pg_temp.asked('dp_cost_machines', 'p', 'dp_currency_sum'), 0::bigint,
  'MONEY-1 a period without another currency adds up no currencies');
select is(public.dp_currency_sum(array['{"USD": 1.25}', '{"EUR": 3, "USD": 2.50}', '{}']::jsonb[]) || public.dp_currency_sum(null), '{"EUR": 3, "USD": 3.75}'::jsonb, 'MONEY-2 each currency has its own sum');
select is(array[public.dp_currency_sum(array['{"USD": null}']::jsonb[]), public.dp_currency_sum(array['{"USD": 1}', '{"USD": -1}']::jsonb[]), public.dp_currency_sum('{}')],
  array['{"USD": null}', '{"USD": 0}', '{}']::jsonb[], 'MONEY-3 an unknown amount stays unknown, a sum of zero stays, and no amount gives no currency');

-- ── rights ──────────────────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r cross join unnest(array['public.dp_currency_sum(jsonb[])', 'public.dp_placed_work(uuid, uuid[], date, date, uuid[])']) f
            where has_function_privilege(r, f, 'execute')), 0, 'RIGHT-1 no client role may call the two new functions');
select * from finish();
rollback;
