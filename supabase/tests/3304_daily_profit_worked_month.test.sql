-- 3304_daily_profit_worked_month.test.sql — daily profit: one month of one organisation, worked out by hand, against the whole engine.
-- Every expected number below is calculated from the rules of the specification, never copied from an answer. Every name and amount is made up.
--   1 May 2026 by hand: each project, day and group, under both fuel methods      2 the day, the page, the list and the file give one figure
--   3 the settle run records one line for one change                              4 the parts of a month add up to the month, on every project together
--   5 each record lands in one cost group                                         6 records that are cancelled, negative or of another currency
--
-- THE MONTH. May 2026 has 31 days. Its Saturdays and Sundays and Thursday 14 May (a holiday) are not working days, so it has 20 working days:
--   1, 4 to 8, 11 to 13, 15, 18 to 22, 25 to 29. The last of them is the 29th.
-- A monthly amount costs amount / 20 on each working day, rounded to the cent, and the last working day takes the remainder.
-- PEOPLE
--   Ani    1,000.01 a month, home A. 1,000.01 / 20 = 50.0005, so 50.00 a day and 50.01 on the 29th (1,000.01 - 19 x 50.00).
--          4 May: 6 hours on A and 2 on B, so 37.50 and 12.50. 5 May: 0 hours on C, which is no record. Every other day is unused at A.
--   Budi   2,000 a month = 100 a day. Home A, from 11 May home B. 13 May: 8 hours on C. Every other day is unused at the home.
--   Citra  home C, never a record. 3,000 a month until 17 May = 150 a day on 10 working days, 3,300 from 18 May = 165 a day on 10.
--   Dedi   1,400 a month = 70 a day, home B, archived at 01:00 of 9 May local time. So he costs on 1 and 4 to 8 May, six days.
--   Eko    80 a day of 8 hours, no home. 6 May: 8 hours on A = 80. 7 May: 4 on A and 4 on B = 40 and 40. Saturday 9 May: 8 on B = 80.
--   Fajar  10 an hour, no home. 6 May: 5 hours on B = 50. Holiday 14 May: 3 on C = 30. 20 May: 4 on A wait for approval = 40 that waits.
-- MACHINES
--   Excavator  owned, 2,000.10 a month, home B. 2,000.10 / 20 = 100.005, so 100.01 a day and 99.91 on the 29th (2,000.10 - 19 x 100.01).
--              12 May: 3 hours on A and 5 on C. 100.01 x 3/8 = 37.50 and the rest 62.51. Every other day is unused at B.
--   Crane      rented at 240 a day. 5 May: 8 hours on A = 240. 6 May: 2 on A and 6 on B = 60 and 180. Its bill of 600 before tax covers both
--              days and takes the place of 480: 600 x 240/480 = 300, 600 x 60/480 = 75, 600 x 180/480 = 225.
--   Pump       rented at 15 an hour. 7 May: 4 hours on B = 60. Saturday 9 May: 2 on B = 30. No bill, so both are estimates.
--   Genset     rented at 600 a month = 30 a day, home C, an estimate. 12 May: 8 hours on C. Every other day is unused at C.
-- FUEL
--   stock  8 May: an issue of fuel worth 45 to A.
--   price  6 a litre from 1 May, 7 from 6 May. 5 May: 10 litres on A = 60. 6 May: 4 litres on B = 28. Both are estimates.
-- SUBCONTRACTORS
--   Per unit  25 a metre on C. 18 May: 4 metres = 100. 19 May: 6 metres = 150. No bill, so both are estimates.
--   Lump sum  on A, no certificate and no measured work. A bill of 700 before 77 tax, paid on 21 May: 700 on that day.
-- GOODS
--   11 May: cement worth 333.33 issued from stock to B.
--   13 May: 10 pieces at 20 received for A, no bill: 200, an estimate.      15 May: 5 pieces at 30 received for C, billed at 140: 140.
--   22 May: 111 paid for B without a receipt, for a bill of 100 and 11 tax: 100.
-- EXPENSES
--   An approved claim on B: 55.55 on 20 May and 10 on Saturday 23 May. A claim on C that waits: 20 on 25 May.
--   An approved claim on A of 200 that names the goods of 13 May: nothing, because the goods carry it.
-- REVENUE
--   A  500 on 4, 5, 6, 7, 12 and 13 May. 20 May: a report that waits, 3 units at 200 = 600.
--   B  300 on 4, 6, 7, 11 May and Saturday 9 May.      C  400 on 12, 13, 15, 18 and 19 May. On every other working day no report came.
-- MUTATION NOTES (break the tagged line; the named assertion must go red; restore):
--   mut:dp_bill_one_group ... 'INV-3 the bill of a certificate is the cost of its work, also with days of a machine'
--   mut:dp_goods_cover_method 'INV-3 under stock price a subcontract bill with days of fuel counts on its payment day'
--   mut:dp_owned_before_rent  'REQ-13 a machine that is rented later keeps its monthly cost for the days before the rent'
--   mut:dpr_heads_wait, mut:dpd_heads_wait 'REQ-33 REQ-34 a day whose head count waits is not complete, and its cost lowers the expected profit'
begin;
create extension if not exists pgtap;
select plan(45);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3304-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled, equipment_working_hours) values (pg_temp.u('org'), 'DPM Org', 'IDR', 'Asia/Jakarta', true, 8);
insert into auth.users (id, email) values (pg_temp.u('boss'), 'dp3304-boss@example.com'), (pg_temp.u('mate'), 'dp3304-mate@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  (pg_temp.u('boss'), pg_temp.u('org'), 'Made-up Admin', 'dp3304-boss@example.com', 'Admin', 'active'), (pg_temp.u('mate'), pg_temp.u('org'), 'Made-up Mate', 'dp3304-mate@example.com', 'Admin', 'active');
insert into org_non_working_dates (org_id, work_date, label) values (pg_temp.u('org'), '2026-05-14', 'Made-up holiday');
insert into purchase_types (id, org_id, name, is_rental) values (pg_temp.u('rental'), pg_temp.u('org'), 'DPM rental', true);
insert into companies (id, org_id, name, type) values (pg_temp.u('unit-vendor'), pg_temp.u('org'), 'Made-up Pipe Crew', 'Vendor'), (pg_temp.u('lump-vendor'), pg_temp.u('org'), 'Made-up Painter', 'Vendor');
insert into stock_items (id, org_id, code, name, unit_id) values (pg_temp.u('diesel'), pg_temp.u('org'), 'DPM-F', 'Diesel', pg_temp.u('unit')), (pg_temp.u('cement'), pg_temp.u('org'), 'DPM-C', 'Cement', pg_temp.u('unit'));
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.u('class'), pg_temp.u('org'), 'dpm', 'Made-up class');
insert into crews (id, org_id, code, name, kind, vendor_company_id) values (pg_temp.u('vcrew'), pg_temp.u('org'), 'DPM-V', 'Vendor crew', 'vendor', pg_temp.u('unit-vendor'));

-- ── how this test writes a record ───────────────────────────────────────────────────────────────────
-- a project has one work order with one measured item: 200 a unit for the client, 25 a unit for the vendor
create function pg_temp.project(k text, cur text default 'IDR') returns void language sql as $$
  insert into projects (id, org_id, pmo_project_number, name, status, currency) values (pg_temp.u(k), pg_temp.u('org'), 'DPM-' || k, 'Project ' || k, 'Ongoing Project', cur);
  insert into work_orders (id, org_id, project_id, title, status, order_value, currency, tax_treatment, tax_amount) values (pg_temp.u(k || 'wo'), pg_temp.u('org'), pg_temp.u(k), 'WO ' || k, 'Issued', 1000, cur, 'exclusive', 0);
  insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values (pg_temp.u(k || 'item'), pg_temp.u('org'), pg_temp.u(k), 'P', 'Pipe', 'm', 1000, 200);
  insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values (pg_temp.u(k || 'line'), pg_temp.u('org'), pg_temp.u(k || 'wo'), pg_temp.u(k || 'item'), 1000);
  insert into subcontractor_rate_lines (org_id, vendor_company_id, boq_item_id, unit, rate, currency, effective_from, version) values (pg_temp.u('org'), pg_temp.u('unit-vendor'), pg_temp.u(k || 'item'), 'm', 25, 'IDR', '2025-01-01', 1) $$;
-- homes: {"first day": "project"}
create function pg_temp.person(k text, basis text, amount numeric, homes jsonb default '{}', gone timestamptz default null, f date default '2025-01-01', t date default null) returns void language sql as $$
  insert into people (id, org_id, kind, code, name, archived_at) values (pg_temp.u(k), pg_temp.u('org'), 'own', 'DPM-' || k, 'Made-up ' || k, gone);
  insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from, effective_to) values (pg_temp.u('org'), 'person', pg_temp.u(k), pg_temp.u('class'), basis, amount, f, t);
  insert into people_home_projects (org_id, worker_id, project_id, starts_on) select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(h.value), h.key::date from jsonb_each_text(homes) h $$;
create function pg_temp.worked(k text, prj text, d date, h numeric, ok boolean default true) returns void language sql as $$
  insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at, approved_by)
  values (pg_temp.u('org'), pg_temp.u(k), pg_temp.u(prj || 'wo'), pg_temp.u(prj), d, 'present', h, 'roster_tick', now(), case when ok then now() end, case when ok then pg_temp.u('boss') end) $$;
-- basis null: the machine is owned and the amount is its monthly cost
create function pg_temp.machine(k text, basis text, amount numeric, homes jsonb default '{}', f date default '2025-01-01') returns void language sql as $$
  insert into equipment_assets (id, org_id, code, name, ownership) values (pg_temp.u(k), pg_temp.u('org'), 'DPM-' || k, 'Made-up ' || k, case when basis is null then 'owned' else 'rented' end);
  insert into equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency) select pg_temp.u('org'), pg_temp.u(k), f, amount, 'IDR' where basis is null;
  insert into equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from) select pg_temp.u('org'), pg_temp.u(k), pg_temp.u('unit-vendor'), amount, basis, 'IDR', f where basis is not null;
  insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(h.value), h.key::date from jsonb_each_text(homes) h $$;
create function pg_temp.used(k text, prj text, d date, h numeric, litres numeric default null, unit text default 'hours') returns void language sql as $$
  insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, fuel_litres, status, author_id, approver_id, approved_at)
  values (pg_temp.u('org'), pg_temp.u(k), pg_temp.u(prj), d, h, unit, litres, 'Approved', pg_temp.u('boss'), pg_temp.u('mate'), now()) $$;
create function pg_temp.report(prj text, d date, amount numeric, qty numeric default 1, st text default 'validated', crew text default null) returns void language sql as $$
  insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at)
  values (pg_temp.u(prj || d), pg_temp.u('org'), pg_temp.u(prj), pg_temp.u(prj || 'wo'), d, st, pg_temp.u('boss'), case st when 'validated' then pg_temp.u('mate') end, case st when 'validated' then now() end, now());
  insert into dsr_progress_lines (org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, frozen_amount, crew_id)
  values (pg_temp.u('org'), pg_temp.u(prj || d), 1, pg_temp.u(prj || 'wo'), pg_temp.u(prj || 'line'), qty, 'm', amount, pg_temp.u(crew)) $$;
-- an order of one item. kind: goods, rental, sub
create function pg_temp.buy(k text, prj text, qty numeric default null, rate numeric default null, kind text default 'goods', vendor text default 'lump-vendor', item text default null, cur text default 'IDR') returns void language sql as $$
  insert into procurements (id, org_id, project_id, title, status, currency, purchase_type_id, is_subcontract, vendor_id)
  values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(prj), k, 'Ordered', cur, case kind when 'rental' then pg_temp.u('rental') end, kind = 'sub', pg_temp.u(vendor));
  insert into procurement_items (id, org_id, procurement_id, name, quantity, rate, stock_item_id) select pg_temp.u(k || 'item'), pg_temp.u('org'), pg_temp.u(k), 'made up', qty, rate, pg_temp.u(item) where qty is not null $$;
create function pg_temp.received(buy text, d date, qty numeric) returns void language sql as $$
  insert into procurement_receipts (id, org_id, procurement_id, status, receipt_date) values (pg_temp.u(buy || d), pg_temp.u('org'), pg_temp.u(buy), 'Complete', d);
  insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) values (pg_temp.u(buy || d), pg_temp.u(buy || 'item'), pg_temp.u('org'), qty, pg_temp.u('boss')) $$;
create function pg_temp.bill(k text, buy text, d date, amount numeric, tax numeric default 0, cert text default null, cur text default 'IDR') returns void language sql as $$
  insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount, certificate_id)
  values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(buy), 'Received', d, amount, cur, 'exclusive', tax, pg_temp.u(cert)) $$;
create function pg_temp.pay(buy text, d date, amount numeric, bill text default null) returns void language sql as $$
  insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values (pg_temp.u('org'), pg_temp.u(buy), pg_temp.u(bill), 'Paid', d, amount, 'IDR') $$;
create function pg_temp.cover(bill text, grp text, asset text, f date, t date) returns void language sql as $$
  insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values (pg_temp.u('org'), pg_temp.u(bill), grp, pg_temp.u(asset), f, t) $$;
-- a value below zero is a return
create function pg_temp.issue(item text, prj text, d date, value numeric) returns void language sql as $$
  insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, occurred_on, created_by, posted_by, posted_at)
  values (pg_temp.u(item || prj || d), pg_temp.u('org'), item || prj || d, case when value < 0 then 'return' else 'issue' end, 'Posted', pg_temp.u('wh'), pg_temp.u(prj), d, pg_temp.u('boss'), pg_temp.u('boss'), now());
  insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, project_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
  values (pg_temp.u('org'), pg_temp.u(item || prj || d), pg_temp.u(item || prj || d || 'l'), pg_temp.u(item), pg_temp.u('wh'), pg_temp.u(prj), case when value < 0 then 'return' else 'issue' end, -sign(value), -value, 0, 0, d, pg_temp.u('boss')) $$;
-- lines: {"day": amount}. buy names the purchase that the lines paid
create function pg_temp.claim(k text, prj text, st text, lines jsonb, buy text default null) returns void language sql as $$
  insert into expense_claims (id, org_id, title, kind, claimant_id, project_id, currency, amount, status, approved_at)
  select pg_temp.u(k), pg_temp.u('org'), k, 'claim', pg_temp.u('boss'), pg_temp.u(prj), 'IDR', sum(value::numeric), st::expense_claim_status, '2026-05-30 03:00+00' from jsonb_each_text(lines);
  insert into expense_claim_lines (org_id, claim_id, expense_date, expense_type, description, amount, procurement_id)
  select pg_temp.u('org'), pg_temp.u(k), l.key::date, 'Other', 'made up', l.value::numeric, pg_temp.u(buy) from jsonb_each_text(lines) l $$;
create function pg_temp.fuel(method text) returns void language sql as $$
  insert into daily_profit_settings (org_id, fuel_method, fuel_item_ids) values (pg_temp.u('org'), method, array[pg_temp.u('diesel')]) on conflict (org_id) do update set fuel_method = excluded.fuel_method $$;

-- ── the records of May ──────────────────────────────────────────────────────────────────────────────
select pg_temp.project('A'), pg_temp.project('B'), pg_temp.project('C');
select pg_temp.person('Ani', 'monthly', 1000.01, '{"2026-01-01":"A"}'), pg_temp.person('Budi', 'monthly', 2000, '{"2026-01-01":"A","2026-05-11":"B"}'),
       pg_temp.person('Citra', 'monthly', 3000, '{"2026-01-01":"C"}', t => '2026-05-17'), pg_temp.person('Dedi', 'monthly', 1400, '{"2026-01-01":"B"}', gone => '2026-05-08 18:00+00'),
       pg_temp.person('Eko', 'daily', 80), pg_temp.person('Fajar', 'hourly', 10);
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from) values (pg_temp.u('org'), 'person', pg_temp.u('Citra'), pg_temp.u('class'), 'monthly', 3300, '2026-05-18');
select pg_temp.worked('Ani', 'A', '2026-05-04', 6), pg_temp.worked('Ani', 'B', '2026-05-04', 2), pg_temp.worked('Ani', 'C', '2026-05-05', 0), pg_temp.worked('Budi', 'C', '2026-05-13', 8),
       pg_temp.worked('Eko', 'A', '2026-05-06', 8), pg_temp.worked('Eko', 'A', '2026-05-07', 4), pg_temp.worked('Eko', 'B', '2026-05-07', 4), pg_temp.worked('Eko', 'B', '2026-05-09', 8),
       pg_temp.worked('Fajar', 'B', '2026-05-06', 5), pg_temp.worked('Fajar', 'C', '2026-05-14', 3), pg_temp.worked('Fajar', 'A', '2026-05-20', 4, false);
select pg_temp.machine('Excavator', null, 2000.10, '{"2026-01-01":"B"}'), pg_temp.machine('Crane', 'day', 240), pg_temp.machine('Pump', 'hour', 15), pg_temp.machine('Genset', 'month', 600, '{"2026-01-01":"C"}');
select pg_temp.used('Excavator', 'A', '2026-05-12', 3), pg_temp.used('Excavator', 'C', '2026-05-12', 5), pg_temp.used('Crane', 'A', '2026-05-05', 8, 10), pg_temp.used('Crane', 'A', '2026-05-06', 2), pg_temp.used('Crane', 'B', '2026-05-06', 6, 4),
       pg_temp.used('Pump', 'B', '2026-05-07', 4), pg_temp.used('Pump', 'B', '2026-05-09', 2), pg_temp.used('Genset', 'C', '2026-05-12', 8);
select pg_temp.buy('crane-rent', 'A', kind => 'rental'), pg_temp.bill('crane-bill', 'crane-rent', '2026-05-20', 600, 66), pg_temp.cover('crane-bill', 'machines_day_hour', 'Crane', '2026-05-05', '2026-05-06');
insert into fuel_prices (org_id, starts_on, price_per_litre, currency) values (pg_temp.u('org'), '2026-05-01', 6, 'IDR'), (pg_temp.u('org'), '2026-05-06', 7, 'IDR');
select pg_temp.issue('diesel', 'A', '2026-05-08', 45), pg_temp.issue('cement', 'B', '2026-05-11', 333.33);
select pg_temp.buy('lump', 'A', kind => 'sub'), pg_temp.bill('lump-bill', 'lump', '2026-05-18', 700, 77), pg_temp.pay('lump', '2026-05-21', 777, 'lump-bill');
select pg_temp.buy('goods-a', 'A', 10, 20), pg_temp.received('goods-a', '2026-05-13', 10), pg_temp.buy('goods-c', 'C', 5, 30), pg_temp.received('goods-c', '2026-05-15', 5), pg_temp.bill('goods-c-bill', 'goods-c', '2026-05-28', 140),
       pg_temp.buy('goods-b', 'B'), pg_temp.bill('goods-b-bill', 'goods-b', '2026-05-16', 100, 11), pg_temp.pay('goods-b', '2026-05-22', 111, 'goods-b-bill');
select pg_temp.claim('claim-b', 'B', 'Approved', '{"2026-05-20":55.55,"2026-05-23":10}'), pg_temp.claim('claim-c', 'C', 'Submitted', '{"2026-05-25":20}'), pg_temp.claim('claim-a', 'A', 'Approved', '{"2026-05-12":200}', 'goods-a');
select pg_temp.report('A', d::date, 500) from unnest(array['2026-05-04', '2026-05-05', '2026-05-06', '2026-05-07', '2026-05-12', '2026-05-13']) d;
select pg_temp.report('B', d::date, 300) from unnest(array['2026-05-04', '2026-05-06', '2026-05-07', '2026-05-09', '2026-05-11']) d;
select pg_temp.report('C', d::date, 400) from unnest(array['2026-05-12', '2026-05-13', '2026-05-15']) d;
select pg_temp.report('C', '2026-05-18', 400, 4, crew => 'vcrew'), pg_temp.report('C', '2026-05-19', 400, 6, crew => 'vcrew'), pg_temp.report('A', '2026-05-20', null, 3, 'waiting_check');

-- ── the month by hand ───────────────────────────────────────────────────────────────────────────────
create temp table workday as select ('2026-05-' || d)::date as day from unnest(array['01','04','05','06','07','08','11','12','13','15','18','19','20','21','22','25','26','27','28','29']) d;
-- one row for a run of working days, or for one day of any kind. method null: under both fuel methods
create temp table hand (prj text, f text, t text, grp text, amount numeric, unused numeric default 0, estimate numeric default 0, waits numeric default 0, method text, why text);
insert into hand (prj, f, t, grp, amount, unused, why) values
  ('A', '01', '01', 'people_monthly', 50, 50, 'Ani'), ('A', '04', '04', 'people_monthly', 37.50, 0, 'Ani, 6 of 8 hours'), ('B', '04', '04', 'people_monthly', 12.50, 0, 'Ani, 2 of 8 hours'),
  ('A', '05', '28', 'people_monthly', 50, 50, 'Ani'), ('A', '29', '29', 'people_monthly', 50.01, 50.01, 'Ani, with the remainder'),
  ('A', '01', '08', 'people_monthly', 100, 100, 'Budi before the move'), ('B', '11', '12', 'people_monthly', 100, 100, 'Budi after the move'), ('C', '13', '13', 'people_monthly', 100, 0, 'Budi, on a record'), ('B', '15', '29', 'people_monthly', 100, 100, 'Budi after the move'),
  ('C', '01', '15', 'people_monthly', 150, 150, 'Citra at the first rate'), ('C', '18', '29', 'people_monthly', 165, 165, 'Citra at the second rate'), ('B', '01', '08', 'people_monthly', 70, 70, 'Dedi until he left'),
  ('A', '06', '06', 'people_day_hour', 80, 0, 'Eko'), ('A', '07', '07', 'people_day_hour', 40, 0, 'Eko'), ('B', '07', '07', 'people_day_hour', 40, 0, 'Eko'), ('B', '09', '09', 'people_day_hour', 80, 0, 'Eko on a Saturday'),
  ('B', '06', '06', 'people_day_hour', 50, 0, 'Fajar'), ('C', '14', '14', 'people_day_hour', 30, 0, 'Fajar on the holiday'),
  ('B', '01', '11', 'machines_monthly', 100.01, 100.01, 'Excavator'), ('A', '12', '12', 'machines_monthly', 37.50, 0, 'Excavator, 3 of 8 hours'), ('C', '12', '12', 'machines_monthly', 62.51, 0, 'Excavator, 5 of 8 hours'),
  ('B', '13', '28', 'machines_monthly', 100.01, 100.01, 'Excavator'), ('B', '29', '29', 'machines_monthly', 99.91, 99.91, 'Excavator, with the remainder'),
  ('A', '05', '05', 'machines_day_hour', 300, 0, 'Crane, billed'), ('A', '06', '06', 'machines_day_hour', 75, 0, 'Crane, billed'), ('B', '06', '06', 'machines_day_hour', 225, 0, 'Crane, billed'),
  ('A', '21', '21', 'subcontractors', 700, 0, 'the lump sum on its payment day'), ('B', '11', '11', 'materials', 333.33, 0, 'cement from stock'), ('C', '15', '15', 'materials', 140, 0, 'the bill of the goods'), ('B', '22', '22', 'materials', 100, 0, 'goods without a receipt'),
  ('B', '20', '20', 'expenses', 55.55, 0, 'claim'), ('B', '23', '23', 'expenses', 10, 0, 'claim on a Saturday');
insert into hand (prj, f, t, grp, amount, unused, estimate, why) values
  ('B', '07', '07', 'machines_day_hour', 60, 0, 60, 'Pump'), ('B', '09', '09', 'machines_day_hour', 30, 0, 30, 'Pump on a Saturday'),
  ('C', '01', '11', 'machines_monthly', 30, 30, 30, 'Genset'), ('C', '12', '12', 'machines_monthly', 30, 0, 30, 'Genset, on a record'), ('C', '13', '29', 'machines_monthly', 30, 30, 30, 'Genset'),
  ('C', '18', '18', 'subcontractors', 100, 0, 100, '4 metres'), ('C', '19', '19', 'subcontractors', 150, 0, 150, '6 metres'), ('A', '13', '13', 'materials', 200, 0, 200, 'goods without a bill');
insert into hand (prj, f, t, grp, amount, waits, why) values ('A', '20', '20', 'people_day_hour', 0, 40, 'Fajar waits'), ('C', '25', '25', 'expenses', 0, 20, 'a claim that waits');
insert into hand (prj, f, t, grp, amount, estimate, method, why) values ('A', '08', '08', 'fuel', 45, 0, 'stock', 'fuel from stock'), ('A', '05', '05', 'fuel', 60, 60, 'price', '10 litres at 6'), ('B', '06', '06', 'fuel', 28, 28, 'price', '4 litres at 7');
-- revenue and state by hand. The holiday and the weekend are not working, a working day without a report has no report
create temp table hand_day as
  select p.prj, g.d::date as day, case when p.prj = 'A' and g.d = '2026-05-20' then 'not_complete' when v.day is not null then 'complete' when w.day is null then 'non_working' else 'no_report' end as state,
         v.amount as revenue, case when p.prj = 'A' and g.d = '2026-05-20' then 600 end as waiting
    from (values ('A'), ('B'), ('C')) p(prj) cross join generate_series(timestamp '2026-05-01', '2026-05-31', interval '1 day') g(d)
    left join workday w on w.day = g.d
    left join (values ('A', 500, array[4, 5, 6, 7, 12, 13]), ('B', 300, array[4, 6, 7, 9, 11]), ('C', 400, array[12, 13, 15, 18, 19])) r(prj, amount, days) on r.prj = p.prj
    left join lateral (select g.d as day, r.amount where extract(day from g.d)::integer = any (r.days)) v on true;
create function pg_temp.by_hand(m text) returns table (prj text, day date, grp text, amount numeric, unused numeric, estimate numeric, waits numeric) language sql as $$
  select h.prj, d.day, h.grp, sum(h.amount), sum(h.unused), sum(h.estimate), sum(h.waits)
    from hand h join hand_day d on d.prj = h.prj and d.day between ('2026-05-' || h.f)::date and ('2026-05-' || h.t)::date and (h.f = h.t or d.day in (select w.day from workday w))
   where h.method is null or h.method = m group by 1, 2, 3 $$;
create function pg_temp.engine() returns table (prj text, day date, grp text, amount numeric, unused numeric, estimate numeric, waits numeric) language sql as $$
  select p.k, c.work_date, c.group_key, sum(c.amount), sum(c.unused_amount), sum(c.estimate_amount), sum(c.pending_amount)
    from unnest(array['A', 'B', 'C']) p(k) join dp_cost_core(pg_temp.u('org'), array[pg_temp.u('A'), pg_temp.u('B'), pg_temp.u('C')], '2026-05-01', '2026-05-31') c on c.project_id = pg_temp.u(p.k)
   group by 1, 2, 3 having sum(c.amount) <> 0 or sum(c.unused_amount) <> 0 or sum(c.estimate_amount) <> 0 or sum(c.pending_amount) <> 0 or sum(c.missing_count) <> 0 or sum(c.foreign_count) <> 0 or bool_or(c.failed) $$;
-- both directions: a row that only one side has
create function pg_temp.differs(m text) returns table (side text, prj text, day date, grp text, amount numeric, unused numeric, estimate numeric, waits numeric) language sql as $$
  (select 'by hand', h.* from pg_temp.by_hand(m) h except all select 'by hand', e.* from pg_temp.engine() e) union all (select 'engine', e.* from pg_temp.engine() e except all select 'engine', h.* from pg_temp.by_hand(m) h) $$;
-- totals of the month by hand. A: Ani 37.50 + 17 x 50 + 50.01 + 50 and Budi 600. B: 12.50 + 1,300 + 420, and the Excavator 2,000.10 - 100.01. C: 100 + 3,150, and 62.51 + 600
create function pg_temp.totals(t text) returns text language sql as $$
  select string_agg(x.line, '; ' order by x.prj) from (select q.prj, q.prj || ' fixed ' || trim_scale(sum(q.amount) filter (where q.grp like '%monthly')) || ' variable ' || trim_scale(sum(q.amount) filter (where q.grp not like '%monthly')) || ' unused ' || trim_scale(sum(q.unused)) as line
    from (select * from pg_temp.by_hand(t) where t is not null union all select * from pg_temp.engine() where t is null) q group by 1) x $$;

select pg_temp.fuel('stock');
select is((select count(*)::integer from workday), 20, 'May 2026 has 20 working days by hand');
select is(pg_temp.totals('stock'), 'A fixed 1625.01 variable 1440 unused 1550.01; B fixed 3632.59 variable 983.88 unused 3620.09; C fixed 3912.51 variable 420 unused 3720', 'the rows by hand add up to the totals by hand');
select is_empty($$ select * from pg_temp.differs('stock') $$, 'REQ-10 to REQ-26 fuel from stock: each project, day and group of May is the one worked out by hand');
select is(pg_temp.totals(null), pg_temp.totals('stock'), 'fuel from stock: the totals of May are the ones worked out by hand');
select pg_temp.fuel('price');
select is_empty($$ select * from pg_temp.differs('price') $$, 'REQ-24 fuel at a price per litre: each project, day and group of May is the one worked out by hand');
select is(pg_temp.totals(null), 'A fixed 1625.01 variable 1455 unused 1550.01; B fixed 3632.59 variable 1011.88 unused 3620.09; C fixed 3912.51 variable 420 unused 3720', 'fuel at a price per litre: the totals of May');
select is((select string_agg(k || ' ' || trim_scale(a), ', ' order by k) from (select split_part(h.why, ',', 1) as k, sum(h.amount * case when h.f = h.t then 1 else (select count(*) from workday w where w.day between ('2026-05-' || h.f)::date and ('2026-05-' || h.t)::date) end) as a
    from hand h where h.why ~ '^(Ani|Budi|Citra|Excavator|Genset)' group by 1) x),
  'Ani 1000.01, Budi 100, Budi after the move 1300, Budi before the move 600, Citra at the first rate 1500, Citra at the second rate 1650, Excavator 2000.1, Genset 600',
  'by hand the parts of each monthly amount add up to that amount');

-- ── the day, the page, the list and the file ────────────────────────────────────────────────────────
select pg_temp.fuel('stock');
set local session_replication_role = origin;
create temp table said (what text, j jsonb); grant all on said to authenticated;
create temp table asked as select pg_temp.u(k) as id, k from unnest(array['A', 'B', 'C']) k; grant select on asked to authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u('boss'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into said select 'page ' || a.k, daily_profit_page(jsonb_build_object('project_id', a.id, 'from', '2026-05-01', 'to', '2026-05-31')) from asked a;
insert into said select 'day ' || a.k || ' ' || d::date, daily_profit_day(jsonb_build_object('project_id', a.id, 'date', d::date)) from asked a, generate_series(timestamp '2026-05-01', '2026-05-31', interval '1 day') d;
insert into said select 'list', daily_profit_projects('{"from":"2026-05-01","to":"2026-05-31"}');
insert into said select 'file', daily_profit_projects('{"from":"2026-05-01","to":"2026-05-31","days":true}');
reset role;
create temp table shown as select a.k as prj, (d ->> 'date')::date as day, d as j from asked a join said s on s.what = 'page ' || a.k cross join lateral jsonb_array_elements(s.j -> 'days') d;
-- every figure of a day, calculated from the hand table: profit with a validated report, expected profit only while the day is not complete
create temp table due as
  select d.prj, d.day, d.state, d.revenue, d.waiting, x.fixed, x.variable, x.unused, x.estimate, case when d.revenue is not null then d.revenue - x.fixed - x.variable end as profit,
         case when d.state = 'not_complete' then coalesce(d.revenue, 0) + d.waiting - x.fixed - x.variable - x.waits end as expected
    from hand_day d cross join lateral (select coalesce(sum(h.amount) filter (where h.grp like '%monthly'), 0) as fixed, coalesce(sum(h.amount) filter (where h.grp not like '%monthly'), 0) as variable,
           coalesce(sum(h.unused), 0) as unused, coalesce(sum(h.estimate), 0) as estimate, coalesce(sum(h.waits), 0) as waits from pg_temp.by_hand('stock') h where h.prj = d.prj and h.day = d.day) x;
select is((select string_agg(prj || to_char(day, 'DD') || ' ' || state || ' ' || coalesce(trim_scale(profit)::text, '-') || ' ' || coalesce(trim_scale(expected)::text, '-'), '; ' order by prj, day) from due
            where (prj, to_char(day, 'DD')) in (('A', '04'), ('A', '06'), ('A', '20'), ('B', '09'), ('B', '10'), ('C', '12'), ('C', '14'), ('C', '20'))),
  'A04 complete 362.5 -; A06 complete 195 -; A20 not_complete - 510; B09 complete 190 -; B10 non_working - -; C12 complete 157.49 -; C14 non_working - -; C20 no_report - -',
  'eight days by hand: 500 - 137.50, 500 - 150 - 155, 600 - 50 - 40, 300 - 110, 400 - 242.51');
select is_empty($$
  (select prj, day, state, revenue::numeric, waiting::numeric, fixed, variable, unused, estimate, profit, expected, state = 'complete' from due
   except all
   select prj, day, j ->> 'state', (j ->> 'revenueValidated')::numeric, (j ->> 'revenueWaiting')::numeric, (j ->> 'fixed')::numeric, (j ->> 'variable')::numeric, (j ->> 'unused')::numeric, (j ->> 'estimate')::numeric,
          (j ->> 'profit')::numeric, (j ->> 'expectedProfit')::numeric, (j ->> 'counted')::boolean from shown) $$,
  'REQ-30 to REQ-34 the page: state, revenue, both columns, unused, estimate, profit and expected profit of each day are the ones by hand');
select is((select count(*)::integer from shown), 93, 'the page has each day of May once for each project');
select is_empty($$ select s.prj, s.day from shown s join said d on d.what = 'day ' || s.prj || ' ' || s.day where d.j -> 'cells' is distinct from s.j $$, 'the opened day gives the same figures as the page');
select is_empty($$ select s.prj, s.day, g.key, g.value ->> 'amount', r.total from shown s join said d on d.what = 'day ' || s.prj || ' ' || s.day cross join lateral jsonb_each(s.j -> 'byGroup') g
  cross join lateral (select coalesce(sum((x ->> 'amount')::numeric), 0) as total from jsonb_array_elements(d.j -> 'records') x where x ->> 'groupKey' = g.key) r where r.total <> (g.value ->> 'amount')::numeric $$,
  'REQ-37 the records of each opened day add up to the amount of their group');
select is_empty($$ select a.k from asked a join said f on f.what = 'file' cross join lateral jsonb_array_elements(f.j -> 'rows') r join said p on p.what = 'page ' || a.k
  where r ->> 'projectId' = a.id::text and r -> 'days' is distinct from p.j -> 'days' $$, 'the file gives the same days as the page');
select is((select count(*)::integer from said s cross join lateral jsonb_array_elements(s.j -> 'rows') r where s.what in ('list', 'file') and r ->> 'projectId' in (select id::text from asked)), 6, 'the list and the file hold the three projects');
select is_empty($$ select a.k from asked a join said l on l.what in ('list', 'file') cross join lateral jsonb_array_elements(l.j -> 'rows') r join said p on p.what = 'page ' || a.k
  where r ->> 'projectId' = a.id::text and (r -> 'profit', r -> 'revenue', r -> 'margin', r -> 'lossDays', r -> 'notCompleteDays') is distinct from
        (p.j -> 'summary' -> 'profit', p.j -> 'summary' -> 'revenue', p.j -> 'summary' -> 'margin', p.j -> 'summary' -> 'lossDays', p.j -> 'summary' -> 'notCompleteDays') $$, 'the list and the file give the period of the page');
-- 3,000 - 1,625.01 - 1,440. 1,500 - 3,632.59 - 983.88. 2,000 - 3,912.51 - 420
select is((select string_agg(a.k || ' ' || concat_ws(' ', x ->> 'revenue', x ->> 'fixed', x ->> 'variable', x ->> 'profit', x ->> 'unused'), '; ' order by a.k) from asked a join said s on s.what = 'page ' || a.k cross join lateral (select s.j -> 'summary') y(x)),
  'A 3000.00 1625.01 1440.00 -65.01 1550.01; B 1500.00 3632.59 983.88 -3116.47 3620.09; C 2000.00 3912.51 420.00 -2332.51 3720.00', 'REQ-35 the period totals hold every day, with and without a report');
select is((select (j -> 'total' ->> 'profit')::numeric from said where what = 'list'), -5513.99, 'REQ-41 the list adds up the three projects');
-- A: 362.50, 50, 195, 310, 412.50 and 250 on its six complete days = 1,580 / 6. The best is the 12th: 500 - 50 - 37.50
select is((select j -> 'summary' -> 'averageProfit' || (j -> 'summary' -> 'best') || (j -> 'summary' -> 'worst') || (j -> 'summary' -> 'countedDays') from said where what = 'page A'),
  '[263.33, {"date": "2026-05-12", "profit": 412.50}, {"date": "2026-05-05", "profit": 50.00}, 6]'::jsonb, 'REQ-32 average, best and worst of the complete days by hand');
select is((select j -> 'summary' -> 'noReportDays' || (j -> 'summary' -> 'notCompleteDays') || (j -> 'leftOut') from said where what = 'page A'), '[13, 1, {"people": 0, "machines": 0}]'::jsonb, 'of the 20 working days of A, 6 are complete, 1 waits and 13 have no report');
-- ── one change, one line ────────────────────────────────────────────────────────────────────────────
-- The goods of 13 May cost 200 as an estimate. Their bill says 190, so the profit of A goes from 250 to 260. Nothing else of May moves.
-- Then Fajar worked 6 hours and not 5 on 6 May: 10 more on B, where the profit was 300 - 170.01 - 275 = -145.01.
set local session_replication_role = replica;
create function pg_temp.settle() returns integer language sql as $$ select daily_profit_settle(pg_temp.u('org'), '2026-05-01', '2026-05-31') $$;
create function pg_temp.log() returns text language sql as $$
  select string_agg(a.k || to_char(c.work_date, 'DD') || ' ' || c.old_profit || ' to ' || c.new_profit || ' ' || c.causes::text, '; ' order by c.settled_at, a.k, c.work_date, c.new_profit)
    from daily_profit_changes c join asked a on a.id = c.project_id $$;
select is(pg_temp.settle() || ' ' || pg_temp.settle() || ' ' || coalesce(pg_temp.log(), 'no line'), '0 0 no line', 'REQ-27 the first run seals the days and the second finds no change');
select is((select count(*)::integer from daily_profit_seals s join asked a on a.id = s.project_id join due d on d.prj = a.k and d.day = s.work_date where s.profit is not distinct from d.profit and s.fixed = d.fixed and s.variable = d.variable),
  (select count(*)::integer from daily_profit_seals where org_id = pg_temp.u('org')), 'each seal holds the figures by hand');
select pg_temp.bill('goods-a-bill', 'goods-a', '2026-05-28', 190);
select is(pg_temp.settle() || ' ' || pg_temp.settle() || ' ' || pg_temp.log(), '1 0 A13 250.00 to 260.00 {bill}', 'REQ-27 a bill writes one line for its day, with the earlier and the new profit, and the next run writes none');
update attendance_days set hours = 6 where worker_id = pg_temp.u('Fajar') and work_date = '2026-05-06';
select pg_temp.claim('late', 'A', 'Approved', '{"2026-05-22":5}');
select is(pg_temp.settle(), 1, 'REQ-27 a changed record writes one line, and a cost on a day that had shown no profit writes none');
select is((select old_profit || ' to ' || new_profit || ' ' || causes::text || ' ' || groups::text from daily_profit_changes where project_id = pg_temp.u('B')),
  '-145.01 to -155.01 {record} [{"key": "people_day_hour", "new": 60.00, "old": 50.00}]', 'the line holds the group, its earlier and its new amount');
update attendance_days set hours = 5 where worker_id = pg_temp.u('Fajar') and work_date = '2026-05-06';
select is(pg_temp.settle() || ' ' || pg_temp.settle(), '1 0', 'the change back is one more line');

-- ── the parts of a month add up to the month ────────────────────────────────────────────────────────
-- December 2025 (31 days, 23 working days), January 2026 (31 days, 22), February 2026 (28 days, 20).
--   Mover     1,000.01 a month. Home P, from 1 January Q, from Wednesday 11 February R. Never a record.
--   Splitter  777.77 a month, home P. Records on three projects, also on the last working day of two months, with hours that do not divide.
--   Shovel    owned, 2,000.10 a month, the same three homes, and a record on two projects on the last working day of February.
--   Lamp      rented at 100 a month, home P. 100 / 23 = 4.35, so 4.35 x 22 = 95.70 and 4.30 on the last working day.
-- So each month costs 1,000.01 + 777.77 = 1,777.78 of people and 2,000.10 + 100 = 2,100.10 of machines.
--   Riser     1,000 a month until Sunday 15 February and 1,100 from the 16th: 10 x 50 + 10 x 55 = 1,050. No remainder, because no amount covers the month.
--   Leaver    1,000.01 a month, archived at 06:00 of 11 February local time: 2 to 6, 9 and 10 February, 7 x 50.00 = 350.00.
select pg_temp.project(k) from unnest(array['P', 'Q', 'R', 'S', 'T']) k;
select pg_temp.person('Mover', 'monthly', 1000.01, '{"2025-01-01":"P","2026-01-01":"Q","2026-02-11":"R"}'), pg_temp.person('Splitter', 'monthly', 777.77, '{"2025-01-01":"P"}'),
       pg_temp.machine('Shovel', null, 2000.10, '{"2025-01-01":"P","2026-01-01":"Q","2026-02-11":"R"}'), pg_temp.machine('Lamp', 'month', 100, '{"2025-01-01":"P"}'),
       pg_temp.person('Riser', 'monthly', 1000, '{"2025-01-01":"S"}', t => '2026-02-15'), pg_temp.person('Leaver', 'monthly', 1000.01, '{"2025-01-01":"T"}', gone => '2026-02-10 23:00+00');
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from) values (pg_temp.u('org'), 'person', pg_temp.u('Riser'), pg_temp.u('class'), 'monthly', 1100, '2026-02-16');
select pg_temp.worked('Splitter', p, d::date, h) from (values ('P', 1), ('Q', 1), ('R', 1)) v(p, h), unnest(array['2025-12-31', '2026-01-07', '2026-02-10']) d;
select pg_temp.worked('Splitter', p, '2026-02-27', h) from (values ('P', 7), ('Q', 3), ('R', 5.5)) v(p, h);
select pg_temp.used('Shovel', 'P', '2026-02-27', 1), pg_temp.used('Shovel', 'R', '2026-02-27', 0.25, unit => 'days'), pg_temp.worked('Splitter', 'Q', '2026-02-14', 8), pg_temp.used('Shovel', 'Q', '2026-02-14', 8);
create function pg_temp.spent(prjs text[], f date, t date) returns table (prj uuid, day date, grp text, amount numeric, unused numeric) language sql as $$
  select c.project_id, c.work_date, c.group_key, c.amount, c.unused_amount from (select array(select pg_temp.u(k) from unnest(prjs) k) as ids) x
   cross join lateral (select * from dp_cost_people(pg_temp.u('org'), x.ids, f, t) union all select * from dp_cost_machines(pg_temp.u('org'), x.ids, f, t)) c where c.amount <> 0 $$;
create temp table months as select m::date as f, (m + interval '1 month - 1 day')::date as t from unnest(array[timestamp '2025-12-01', '2026-01-01', '2026-02-01']) m;
create temp table year_end as select m.f, c.* from months m cross join lateral pg_temp.spent(array['P', 'Q', 'R'], '2025-12-01', '2026-02-28') c where c.day between m.f and m.t;
select is((select string_agg(x.line, '; ' order by x.f) from (select y.f, to_char(y.f, 'YYYY-MM') || ' ' || sum(y.amount) filter (where y.grp = 'people_monthly') || ' ' || sum(y.amount) filter (where y.grp = 'machines_monthly') || ' ' || count(distinct y.day) as line from year_end y group by 1) x),
  '2025-12 1777.78 2100.10 23; 2026-01 1777.78 2100.10 22; 2026-02 1777.78 2100.10 20', 'REQ-17 over all projects each month adds up to its amounts, on its working days only, across a move and a year end');
select is((select count(*)::integer from year_end where amount < 0 or unused > amount), 0, 'no part is below zero and no unused part is above its cost');
select is_empty($$ select * from year_end y where not exists (select 1 from pg_temp.spent(array['P', 'Q', 'R'], y.day, y.day) o where (o.prj, o.grp, o.amount, o.unused) = (y.prj, y.grp, y.amount, y.unused))
  and y.day in ('2025-12-31', '2026-01-01', '2026-01-30', '2026-02-10', '2026-02-11', '2026-02-27') $$, 'a day alone gives the same parts as its quarter, also on the last working day of a month');
select is_empty($$ (select prj, day, grp, amount, unused from year_end) except all (select o.* from unnest(array['P', 'Q', 'R']) k cross join lateral pg_temp.spent(array[k], '2025-12-01', '2026-02-28') o) $$, 'a project alone gives the same parts as the three together');
select is((select array_agg(a.k || ' ' || x.total || ' ' || x.days order by a.k) from unnest(array['S', 'T']) a(k) cross join lateral (select sum(c.amount) as total, count(*) as days from pg_temp.spent(array[a.k], '2026-02-01', '2026-02-28') c) x),
  array['S 1050.00 20', 'T 350.00 7'], 'REQ-13 a change of rate and an archive date: each day costs the rate of that day, and none costs more');

-- Barge: owned at 2,200 a month, home U, rented from 16 April to 29 May at 440 a month. April 2026 has 22 working days, 11 before the 16th:
-- 11 x 100 = 1,100 as an owner, then 11 x 20 = 220 of rent as an estimate. March keeps its 2,200. In June the rent is over, and the earlier cost does not return.
select pg_temp.project('U'), pg_temp.machine('Barge', null, 2200, '{"2025-01-01":"U"}');
insert into equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from, rented_to) values (pg_temp.u('org'), pg_temp.u('Barge'), pg_temp.u('unit-vendor'), 440, 'month', 'IDR', '2026-04-16', '2026-05-29');
update equipment_assets set ownership = 'rented' where id = pg_temp.u('Barge');
select is((select string_agg(m || ' ' || coalesce((select sum(c.amount) || ' est ' || sum(c.estimate_amount) from dp_cost_machines(pg_temp.u('org'), array[pg_temp.u('U')], m::date, (m::date + interval '1 month - 1 day')::date) c), 'nothing'), '; ' order by m)
  from unnest(array['2026-03-01', '2026-04-01', '2026-06-01']) m), '2026-03-01 2200.00 est 0; 2026-04-01 1320.00 est 220.00; 2026-06-01 0 est 0', 'REQ-13 a machine that is rented later keeps its monthly cost for the days before the rent');

-- ── one record, one cost group ──────────────────────────────────────────────────────────────────────
-- Each project below holds one record and the whole of April 2026, so its answer is every group that the record reaches.
create function pg_temp.groups(prj text) returns text language sql as $$
  select string_agg(x.line, ', ' order by x.line) from (select c.group_key || ' ' || trim_scale(sum(c.amount)) || case when sum(c.estimate_amount) <> 0 then ' est ' || trim_scale(sum(c.estimate_amount)) else '' end || case when sum(c.missing_count) <> 0 then ' missing ' || sum(c.missing_count) else '' end as line
    from dp_cost_core(pg_temp.u('org'), array[pg_temp.u(prj)], '2026-04-01', '2026-04-30') c where c.project_id = pg_temp.u(prj) group by c.group_key having sum(c.amount) <> 0 or sum(c.missing_count) <> 0) x $$;
create function pg_temp.cert(k text, buy text, prj text) returns void language sql as $$
  insert into subcontract_certificates (id, org_id, procurement_id, po_id, project_id, work_order_id, vendor_company_id, currency, period_start, period_end, status, gross, backcharge_total, net, prepared_by, invoice_id)
  values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(buy), pg_temp.u(k || 'po'), pg_temp.u(prj), pg_temp.u(prj || 'wo'), pg_temp.u('unit-vendor'), 'IDR', '2026-04-01', '2026-04-30', 'billed', 0, 0, 0, pg_temp.u('boss'), pg_temp.u(k || '-bill')) $$;
select pg_temp.project('n' || n) from generate_series(1, 12) n;
select pg_temp.machine('Lift', 'day', 240, f => '2026-04-01'), pg_temp.used('Lift', 'n1', '2026-04-08', 8);
-- n1 to n3: a certificate names the work, 40 metres at 25 = 1,000, and its bill says 950. Somebody also stated days for that bill
select pg_temp.report(k, '2026-04-09', 0, 40, crew => 'vcrew'), pg_temp.buy(k || 'b', k, kind => 'sub', vendor => 'unit-vendor'), pg_temp.cert(k || 'c', k || 'b', k), pg_temp.bill(k || 'c-bill', k || 'b', '2026-04-28', 950, cert => k || 'c') from unnest(array['n1', 'n2', 'n3']) k;
select pg_temp.cover('n1c-bill', 'machines_day_hour', 'Lift', '2026-04-08', '2026-04-08'), pg_temp.cover('n2c-bill', 'fuel', null, '2026-04-08', '2026-04-08');
insert into hourly_rental_checks (org_id, asset_id, period_from, period_to, result, created_by, invoice_id) values (pg_temp.u('org'), pg_temp.u('Lift'), '2026-04-08', '2026-04-08', '{}', pg_temp.u('boss'), pg_temp.u('n3c-bill'));
-- n4: a subcontract bill without a certificate, paid, with days of fuel. n5: a goods bill with days of a machine and of fuel
select pg_temp.buy('n4b', 'n4', kind => 'sub'), pg_temp.bill('n4i', 'n4b', '2026-04-10', 700), pg_temp.pay('n4b', '2026-04-20', 700), pg_temp.cover('n4i', 'fuel', null, '2026-04-08', '2026-04-08');
select pg_temp.machine('Saw', 'day', 100, f => '2026-04-01'), pg_temp.used('Saw', 'n5', '2026-04-13', 8), pg_temp.buy('n5b', 'n5'), pg_temp.bill('n5i', 'n5b', '2026-04-10', 500), pg_temp.pay('n5b', '2026-04-20', 500),
       pg_temp.cover('n5i', 'machines_day_hour', 'Saw', '2026-04-13', '2026-04-13'), pg_temp.cover('n5i', 'fuel', null, '2026-04-13', '2026-04-13');
select pg_temp.fuel('price');
select is(pg_temp.groups('n1'), 'machines_day_hour 240 est 240, subcontractors 950', 'INV-3 the bill of a certificate is the cost of its work, also with days of a machine');
select is(pg_temp.groups('n2'), 'subcontractors 950', 'INV-3 and also with days of fuel');
select is(pg_temp.groups('n3'), 'subcontractors 950', 'INV-3 and also when an hourly check names it');
select is(pg_temp.groups('n4'), 'fuel 700', 'INV-3 under a price per litre a subcontract bill with days of fuel is fuel');
select is(pg_temp.groups('n5'), 'machines_day_hour 500', 'INV-3 a bill with days of a machine and of fuel is the cost of the machine');
select is((select string_agg(x ->> 'kind' || ' ' || (x ->> 'amount') || ' ' || (x ->> 'isEstimate'), ', ') from jsonb_array_elements(daily_profit_day(jsonb_build_object('project_id', pg_temp.u('n1'), 'date', '2026-04-08')) -> 'records') x),
  'rent 240.00 true', 'the opened day marks the rent as an estimate while no bill of the machine came');
select pg_temp.fuel('stock');
select is(pg_temp.groups('n2'), 'subcontractors 950', 'INV-3 under stock price the bill of a certificate with days of fuel is the cost of its work');
select is(pg_temp.groups('n4'), 'subcontractors 700', 'INV-3 under stock price a subcontract bill with days of fuel counts on its payment day');
select is(pg_temp.groups('n5'), 'machines_day_hour 500', 'INV-3 under stock price a bill with days of a machine and of fuel is the cost of the machine');

-- ── credit notes, bills of zero and returns ─────────────────────────────────────────────────────────
-- n6: 10 pieces at 20 received, a bill of 200 and a credit note of 30: 170. n7: 10 at 20 received and a bill of zero: nothing, and no estimate.
-- n8: 40 metres at 25, a bill of 950 and a credit note of 50 on the same certificate: 900. n9: a day of rent at 240, a bill of 300 and a credit note of 60: 240.
-- n10: 100 issued from stock and 40 returned: 60. n11: a rejected report, a returned one and a draft: nothing but what waits. n12: a payment of 555 of which the bill says 55 is tax: 500.
select pg_temp.buy('n6b', 'n6', 10, 20), pg_temp.received('n6b', '2026-04-08', 10), pg_temp.bill('n6i', 'n6b', '2026-04-20', 200), pg_temp.bill('n6c', 'n6b', '2026-04-22', -30),
       pg_temp.buy('n7b', 'n7', 10, 20), pg_temp.received('n7b', '2026-04-08', 10), pg_temp.bill('n7i', 'n7b', '2026-04-20', 0),
       pg_temp.report('n8', '2026-04-09', 0, 40, crew => 'vcrew'), pg_temp.buy('n8b', 'n8', kind => 'sub', vendor => 'unit-vendor'), pg_temp.cert('n8c', 'n8b', 'n8'), pg_temp.bill('n8c-bill', 'n8b', '2026-04-28', 950, cert => 'n8c'), pg_temp.bill('n8n', 'n8b', '2026-04-29', -50, cert => 'n8c'),
       pg_temp.machine('Drill', 'day', 240, f => '2026-04-01'), pg_temp.used('Drill', 'n9', '2026-04-08', 8), pg_temp.buy('n9b', 'n9', kind => 'rental'), pg_temp.bill('n9i', 'n9b', '2026-04-20', 300), pg_temp.bill('n9n', 'n9b', '2026-04-21', -60),
       pg_temp.cover('n9i', 'machines_day_hour', 'Drill', '2026-04-08', '2026-04-08'), pg_temp.cover('n9n', 'machines_day_hour', 'Drill', '2026-04-08', '2026-04-08'),
       pg_temp.issue('cement', 'n10', '2026-04-08', 100), pg_temp.issue('cement', 'n10', '2026-04-10', -40),
       pg_temp.buy('n12b', 'n12'), pg_temp.bill('n12i', 'n12b', '2026-04-10', 500, 55), pg_temp.pay('n12b', '2026-04-20', 555);
select is(pg_temp.groups('n6') || ' | ' || coalesce(pg_temp.groups('n7'), 'nothing') || ' | ' || pg_temp.groups('n8') || ' | ' || pg_temp.groups('n9') || ' | ' || pg_temp.groups('n10') || ' | ' || pg_temp.groups('n12'),
  'materials 170 | nothing | subcontractors 900 | machines_day_hour 240 | materials 60 | materials 500', 'REQ-26 a credit note lowers the bill that it corrects, a bill of zero ends the estimate, and a return gives its stock cost back');
-- Head counts. Three of an own crew at 80 a day = 240, on a day that earned 500. While the count waits the day is not complete: 500 so far, 240 waits,
-- so 260 is expected. After the approval the day is complete with a profit of 260. A count of a vendor crew costs nothing, so nothing waits for it.
select pg_temp.project('H'), pg_temp.project('V'), pg_temp.report('H', '2026-04-08', 500), pg_temp.report('V', '2026-04-08', 500);
insert into crews (id, org_id, code, name, kind) values (pg_temp.u('ocrew'), pg_temp.u('org'), 'DPM-O', 'Own crew', 'own');
insert into labour_cost_rates (org_id, subject_kind, class_id, basis, amount, effective_from) values (pg_temp.u('org'), 'class', pg_temp.u('class'), 'daily', 80, '2026-01-01');
insert into headcount_days (id, org_id, work_order_id, crew_id, class_id, work_date, head_count) values
  (pg_temp.u('heads'), pg_temp.u('org'), pg_temp.u('Hwo'), pg_temp.u('ocrew'), pg_temp.u('class'), '2026-04-08', 3), (pg_temp.u('vheads'), pg_temp.u('org'), pg_temp.u('Vwo'), pg_temp.u('vcrew'), pg_temp.u('class'), '2026-04-08', 4);
create function pg_temp.state(prj text) returns text language sql as $$
  select f.state || ' ' || coalesce(f.profit, 0) || ' waits ' || f.pending || ' expected ' || coalesce(f.expected_profit::text, '-') from dp_day_figures(pg_temp.u('org'), array[pg_temp.u(prj)], '2026-04-08', '2026-04-08') f $$;
select is(pg_temp.state('H') || ' | ' || pg_temp.state('V'), 'not_complete 500.00 waits 240.00 expected 260.00 | complete 500.00 waits 0 expected -', 'REQ-33 REQ-34 a day whose head count waits is not complete, and its cost lowers the expected profit');
update headcount_days set approved_at = now(), approved_by = pg_temp.u('mate') where id = pg_temp.u('heads');
select is(pg_temp.state('H'), 'complete 260.00 waits 0 expected -', 'REQ-33 after the approval the day is complete and the head count costs its rate');

update expense_claims set status = 'Rejected' where id = pg_temp.u('claim-b');
update daily_site_reports set archived_at = now() where id = pg_temp.u('C2026-05-18');
update equipment_usage_entries set status = 'Rejected', approved_at = null where asset_id = pg_temp.u('Pump');
select is((select string_agg(k || ' ' || coalesce((select string_agg(distinct e.grp, ' ') from pg_temp.engine() e where e.prj = v.p and e.day = v.d::date), 'nothing'), ', ' order by k)
  from (values ('claim', 'B', '2026-05-23'), ('rental', 'B', '2026-05-09')) v(k, p, d)), 'claim nothing, rental people_day_hour', 'a rejected claim and a rejected field record cost nothing');
select is((select e.amount from pg_temp.engine() e where e.prj = 'C' and e.day = '2026-05-18' and e.grp = 'subcontractors'), null, 'an archived report costs nothing');

select * from finish();
rollback;
