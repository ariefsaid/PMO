-- LOCAL ONLY. Never run by seed.sql or CI; never against a cloud database.
-- The cost side of the large field organisation, so that the daily profit reads (3292 to 3296) can be timed at its size. Invented data only.
-- On the 30 field projects, for the 90 days before today:
--   people     an own rate for about 3,200 people (60% by the month, 25% by the day, 10% by the hour, 5% none) and a home project for 97% of them;
--   machines   240 machines: 150 owned with monthly costs, 90 rented by the month, the day and the hour, each with a home project, and
--              about 18,000 usage entries with litres. The entries of the last five days wait for approval;
--   purchases  4,500 purchases of goods with three items, their receipts, bills and payments in every mix that the cost rules tell apart, 90
--              rental purchases and 90 fuel purchases with a monthly bill and the days that it covers;
--   subcontract one vendor crew on each project for contract item 5, a rate card, and certificates with bills for two months;
--   stock      7,000 issues of 50 materials and two fuels, and the stock they come from;
--   the rest   3,000 expense claims, 300 advances, a price per litre for each month and the daily profit settings.
-- The organisation gets IDR as its currency, because every large-org project is in IDR and a project in another currency has no profit.
-- Run after large-org-seed.sql, large-org-field-seed.sql and daily-sales-seed.sql (it gives the contract items and the revenue), inside the
-- stack's DB lock:
--   psql "$LOCAL_DB_URL" -f scripts/perf/daily-profit-seed.sql
-- Not re-runnable: UNDO is `supabase db reset`. Settled history, so triggers are off, as in large-org-field-seed.sql.
\set ON_ERROR_STOP on
begin;
set local session_replication_role = replica;
-- every insert names the organisation through this function
create function pg_temp.org() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.id(k text) returns uuid language sql immutable as $$ select md5('dp-' || k)::uuid $$;
-- an account of large-org-field-seed.sql
create function pg_temp.acc(role_key text, n int) returns uuid language sql immutable as $$ select md5('lf-user-' || role_key || '-' || n)::uuid $$;

update public.organizations set default_currency = 'IDR' where id = pg_temp.org();
create temp table lp on commit drop as
select substr(w.code, 5)::int as i, w.project_id as id, w.id as wh from public.stock_warehouses w where w.code like 'LFW-%';
create unique index on lp (i);
analyze lp;
-- the three months whose bills are here, the newest one first. The month of today is not complete.
create temp table mon on commit drop as
select k, (date_trunc('month', current_date) - make_interval(months => k))::date as first_day, (date_trunc('month', current_date) - make_interval(months => k - 1))::date - 1 as last_day
  from generate_series(1, 3) k;

-- ── people ──────────────────────────────────────────────────────────────────────────────────────────
insert into public.labour_cost_classes (id, org_id, code, name) values (pg_temp.id('class'), pg_temp.org(), 'perf_field', 'Perf field labour');
create temp table who on commit drop as
select pe.id, abs(hashtext(pe.code)) % 100 as h, 1 + (case when pe.code like 'LFP-%' then (substr(pe.code, 5)::int - 1) / 10
         else (split_part(pe.code, '-', 3)::int - 1) % 300 end) / 10 as i
  from public.people pe where pe.code ~ '^LF[PA]-';
-- one person in five got a new amount at the start of last month
insert into public.labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, overtime_multiplier, effective_from, effective_to)
select pg_temp.org(), 'person', w.id, pg_temp.id('class'), b.basis, b.amount * v.factor, 1.5, v.from_day, v.to_day
  from who w cross join mon
  cross join lateral (select case when w.h < 65 then 'monthly' when w.h < 90 then 'daily' else 'hourly' end as basis,
                             case when w.h < 65 then 4000000 + w.h * 50000 when w.h < 90 then 180000 + w.h * 1000 else 25000 + w.h * 100 end as amount) b
  cross join lateral (values (1.0, current_date - 400, case when w.h % 5 = 0 then mon.first_day - 1 end), (1.1, mon.first_day, null::date)) v(factor, from_day, to_day)
 where mon.k = 1 and w.h >= 5 and (v.factor = 1.0 or w.h % 5 = 0);
-- the office people of large-org-seed.sql write timesheets and have no people row, so their role gives the rate
insert into public.labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, effective_from)
select pg_temp.org(), 'role', r, pg_temp.id('class'), 'hourly', 90000, current_date - 400 from unnest(array['Engineer', 'Project Manager', 'Executive']) r;
-- three in a hundred have no home project, and one in twenty moved to the next project 45 days ago
insert into public.people_home_projects (org_id, worker_id, project_id, starts_on, created_by)
select pg_temp.org(), w.id, lp.id, v.day, pg_temp.acc('administrator', 1)
  from who w cross join lateral (values (w.i, current_date - 120), (1 + w.i % 30, current_date - 45)) v(i, day) join lp on lp.i = v.i
 where w.h not between 50 and 52 and (v.day = current_date - 120 or w.h % 20 = 7);

-- ── machines ────────────────────────────────────────────────────────────────────────────────────────
-- eight for each project: five owned, one rented by the month, one by the day, one by the hour
create temp table mac on commit drop as
select n, pg_temp.id('asset-' || n) as id, 1 + (n - 1) / 8 as i, (array['owned', 'owned', 'owned', 'owned', 'owned', 'month', 'day', 'hour'])[1 + (n - 1) % 8] as terms
  from generate_series(1, 240) n;
insert into public.companies (id, org_id, name, type)
select pg_temp.id('vendor-' || v), pg_temp.org(), 'Perf vendor ' || v, 'Vendor' from generate_series(1, 30) v;
insert into public.equipment_assets (id, org_id, code, name, ownership, in_service_on, default_unit)
select id, pg_temp.org(), 'LFE-' || n, 'Field machine ' || n, case when terms = 'owned' then 'owned' else 'rented' end, current_date - 400,
       case when terms = 'day' then 'days' else 'hours' end from mac;
-- one owned machine in thirty has no cost, and one in four got a new amount at the start of last month
insert into public.equipment_monthly_costs (org_id, asset_id, starts_on, amount, currency, created_by)
select pg_temp.org(), m.id, v.day, v.amount, 'IDR', pg_temp.acc('administrator', 1)
  from mac m cross join mon cross join lateral (values (current_date - 400, 20000000 + m.n * 10000), (mon.first_day, 21000000 + m.n * 10000)) v(day, amount)
 where mon.k = 1 and m.terms = 'owned' and m.n % 30 <> 1 and (v.day = current_date - 400 or m.n % 4 = 0);
insert into public.equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from, created_by)
select pg_temp.org(), m.id, pg_temp.id('vendor-' || m.i), case m.terms when 'month' then 30000000 when 'day' then 1500000 else 200000 end, m.terms, 'IDR', current_date - 400, pg_temp.acc('administrator', 1)
  from mac m where m.terms <> 'owned';
insert into public.equipment_home_projects (org_id, asset_id, project_id, starts_on, created_by)
select pg_temp.org(), m.id, lp.id, v.day, pg_temp.acc('administrator', 1)
  from mac m cross join lateral (values (m.i, current_date - 120), (1 + m.i % 30, current_date - 45)) v(i, day) join lp on lp.i = v.i
 where m.n % 40 <> 9 and (v.day = current_date - 120 or m.n % 16 = 3);
-- four working days in five have a record, one in six of them over two projects (6 h and 2 h)
insert into public.equipment_usage_entries (org_id, asset_id, project_id, work_order_id, work_date, quantity, unit, kind, fuel_litres, status, author_id, approver_id, approved_at)
select pg_temp.org(), m.id, lp.id, md5('lf-wo-' || ((lp.i - 1) * 10 + 1 + h.h % 10))::uuid, d::date, case when m.terms = 'day' then s.hours / 8 else s.hours end,
       case when m.terms = 'day' then 'days' else 'hours' end, case when h.h % 9 = 0 then 'standby' else 'work' end, 5 * s.hours,
       case when d >= current_date - 5 then 'Submitted' else 'Approved' end, pg_temp.acc('site_supervisor', 1 + lp.i % 45),
       case when d < current_date - 5 then pg_temp.acc('project_manager', lp.i) end, case when d < current_date - 5 then d + interval '1 day 9 hours' end
  from mac m cross join generate_series(current_date - 90, current_date - 1, interval '1 day') d
  cross join lateral (select abs(hashtext(m.n || d::date::text)) as h) h
  cross join lateral (values (m.i, case when h.h % 6 = 0 then 6.0 else 8.0 end), (1 + m.i % 30, case when h.h % 6 = 0 then 2.0 end)) s(i, hours)
  join lp on lp.i = s.i
 where extract(isodow from d) < 7 and h.h % 5 <> 1 and s.hours is not null;

-- ── fuel ────────────────────────────────────────────────────────────────────────────────────────────
insert into public.stock_items (id, org_id, code, name, unit_id)
select pg_temp.id('item-' || i), pg_temp.org(), 'LFD-' || i, case when i > 50 then 'Fuel ' else 'Site material ' end || i, (select id from public.stock_units order by id limit 1)
  from generate_series(1, 52) i;
insert into public.daily_profit_settings (org_id, fuel_method, fuel_item_ids) values (pg_temp.org(), 'price', array[pg_temp.id('item-51'), pg_temp.id('item-52')])
on conflict (org_id) do update set fuel_method = excluded.fuel_method, fuel_item_ids = excluded.fuel_item_ids;
insert into public.fuel_prices (org_id, starts_on, price_per_litre, currency, created_by)
select pg_temp.org(), (date_trunc('month', current_date) - make_interval(months => k))::date, 12000 + k * 150, 'IDR', pg_temp.acc('finance_officer', 1) from generate_series(0, 5) k;

-- ── purchases of goods ──────────────────────────────────────────────────────────────────────────────
-- 150 for each project. g is the same for the 30 purchases of one round, so each project gets every mix:
--   g % 10: 0 and 1 no receipt, 2 received into stock, 3 complete without lines, 4 partial without lines, 5 two receipts with lines, else one with lines
--   g % 7: 5 and 6 no bill. g % 3: 0 a bill without match lines. Every billed purchase is paid after 14 days, but not after today.
create temp table buy on commit drop as
select n, pg_temp.id('buy-' || n) as id, 1 + (n - 1) % 30 as i, (n - 1) / 30 as g, current_date - 90 + (n * 7) % 88 as day from generate_series(1, 4500) n;
create temp table buy_item on commit drop as
select pg_temp.id('buy-' || b.n || '-' || k) as id, b.n, b.id as buy_id, k, case when k = 3 and b.g % 10 = 7 then 51 + b.n % 2 else 1 + (b.n * 3 + k) % 50 end as item,
       (4 * k + b.n % 7)::numeric as quantity, (20000 + 5000 * k + b.n % 97 * 100)::numeric as rate
  from buy b cross join generate_series(1, 3) k;
create temp table total on commit drop as select n, sum(quantity * rate) as value from buy_item group by n;
insert into public.procurements (id, org_id, project_id, title, status, currency, requested_by_id, approved_by_id, vendor_id, total_value, approved_total_value, created_at, purchase_type_id)
select b.id, pg_temp.org(), lp.id, 'Perf goods ' || b.n, 'Ordered', 'IDR', pg_temp.acc('site_supervisor', 1 + b.n % 45), pg_temp.acc('project_manager', b.i), pg_temp.id('vendor-' || (1 + b.n % 30)),
       t.value, t.value, b.day - 7, (select id from public.purchase_types where org_id = pg_temp.org() and not is_rental and not is_service order by position, id limit 1)
  from buy b join lp on lp.i = b.i join total t on t.n = b.n;
insert into public.procurement_items (id, org_id, procurement_id, name, quantity, rate, stock_item_id)
select id, pg_temp.org(), buy_id, 'Site item ' || item, quantity, rate, pg_temp.id('item-' || item) from buy_item;
create temp table got on commit drop as
select pg_temp.id('receipt-' || b.n || '-' || r.part) as id, b.n, b.id as buy_id, b.day + 3 * (r.part - 1) as day, r.part, case when b.g % 10 = 5 then 2 else 1 end as parts, b.g % 10 as way
  from buy b cross join generate_series(1, 2) r(part) where b.g % 10 > 1 and r.part <= case when b.g % 10 = 5 then 2 else 1 end;
insert into public.procurement_receipts (id, org_id, procurement_id, status, receipt_date, created_at)
select id, pg_temp.org(), buy_id, (case when way = 4 or part < parts then 'Partial' else 'Complete' end)::procurement_receipt_status, day, day + interval '10 hours' from got;
insert into public.procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by)
select g.id, i.id, pg_temp.org(), i.quantity / g.parts, pg_temp.acc('storekeeper', 1) from got g join buy_item i on i.n = g.n where g.way not in (3, 4);
insert into public.procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount, created_at)
select pg_temp.id('bill-' || b.n), pg_temp.org(), b.id, (case when b.day + 14 < current_date then 'Paid' else 'Received' end)::procurement_invoice_status, b.day + 5, t.value, 'IDR', 'exclusive', round(t.value * 0.11, 2), b.day + 5
  from buy b join total t on t.n = b.n where b.g % 7 < 5 and b.day + 5 < current_date;
insert into public.procurement_bill_matches (invoice_id, org_id, recorded_by)
select v.id, pg_temp.org(), pg_temp.acc('finance_officer', 1) from buy b join public.procurement_invoices v on v.id = pg_temp.id('bill-' || b.n) where b.g % 3 > 0 and b.g % 10 > 1;
insert into public.procurement_bill_match_lines (invoice_id, item_id, org_id, quantity, rate)
select m.invoice_id, i.id, pg_temp.org(), i.quantity, i.rate from buy b join public.procurement_bill_matches m on m.invoice_id = pg_temp.id('bill-' || b.n) join buy_item i on i.n = b.n;
insert into public.payments (org_id, procurement_id, invoice_id, status, date, amount, currency, created_at)
select pg_temp.org(), b.id, v.id, 'Paid', b.day + 14, round(t.value * 1.11, 2), 'IDR', b.day + 14
  from buy b join total t on t.n = b.n left join public.procurement_invoices v on v.id = pg_temp.id('bill-' || b.n) where b.day + 14 < current_date and (v.id is not null or b.g % 10 < 2);

-- ── bills that name their days: rent and fuel ───────────────────────────────────────────────────────
-- A purchase for each rented machine and each project's fuel, a bill for each month, paid on the 10th of the next month. One machine in ten
-- has bills without days, and the machines rented by the hour have an hourly check in place of a stated cover.
create temp table service on commit drop as
select pg_temp.id('rent-' || m.n) as id, m.i, m.n, m.id as asset_id, m.terms, case m.terms when 'month' then 29500000 when 'day' then 31000000 else 32000000 end as amount from mac m where m.terms <> 'owned'
union all select pg_temp.id('fuel-' || lp.i), lp.i, lp.i, null, 'fuel', 60000000 from lp;
insert into public.procurements (id, org_id, project_id, title, status, currency, requested_by_id, approved_by_id, vendor_id, total_value, approved_total_value, created_at, purchase_type_id, rental_from, rental_to)
select s.id, pg_temp.org(), lp.id, 'Perf ' || s.terms || ' service ' || s.n, 'Ordered', 'IDR', pg_temp.acc('site_supervisor', 1), pg_temp.acc('project_manager', s.i), pg_temp.id('vendor-' || s.i),
       s.amount * 3, s.amount * 3, m.first_day, case when s.terms <> 'fuel' then (select id from public.purchase_types where org_id = pg_temp.org() and is_rental order by position, id limit 1) end,
       case when s.terms <> 'fuel' then m.first_day end, case when s.terms <> 'fuel' then current_date + 90 end
  from service s join lp on lp.i = s.i cross join (select min(first_day) as first_day from mon) m;
insert into public.procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount, created_at)
select pg_temp.id(s.terms || '-bill-' || s.n || '-' || m.k), pg_temp.org(), s.id, 'Received', m.last_day, s.amount, 'IDR', 'exclusive', round(s.amount * 0.11, 2), m.last_day from service s cross join mon m;
insert into public.payments (org_id, procurement_id, invoice_id, status, date, amount, currency, created_at)
select pg_temp.org(), s.id, pg_temp.id(s.terms || '-bill-' || s.n || '-' || m.k), case when m.last_day + 10 < current_date then 'Paid' else 'Scheduled' end, m.last_day + 10, round(s.amount * 1.11, 2), 'IDR', m.last_day
  from service s cross join mon m;
insert into public.dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to, created_by)
select pg_temp.org(), pg_temp.id(s.terms || '-bill-' || s.n || '-' || m.k), case s.terms when 'fuel' then 'fuel' when 'month' then 'machines_monthly' else 'machines_day_hour' end, s.asset_id, m.first_day, m.last_day, pg_temp.acc('finance_officer', 1)
  from service s cross join mon m where s.terms in ('fuel', 'month', 'day') and (s.terms = 'fuel' or s.i % 10 <> 4);
insert into public.hourly_rental_checks (org_id, asset_id, period_from, period_to, result, created_by, invoice_id)
select pg_temp.org(), s.asset_id, m.first_day, m.last_day, '{}', pg_temp.acc('finance_officer', 1), pg_temp.id(s.terms || '-bill-' || s.n || '-' || m.k) from service s cross join mon m where s.terms = 'hour';

-- ── subcontractors ──────────────────────────────────────────────────────────────────────────────────
insert into public.crews (id, org_id, code, name, kind, vendor_company_id)
select pg_temp.id('crew-' || i), pg_temp.org(), 'LFV-' || i, 'Vendor crew ' || i, 'vendor', pg_temp.id('vendor-' || i) from lp;
insert into public.subcontractor_rate_lines (org_id, vendor_company_id, boq_item_id, unit, rate, currency, effective_from, version)
select pg_temp.org(), pg_temp.id('vendor-' || lp.i), b.id, b.unit, b.rate * 0.6, 'IDR', (date_trunc('month', current_date) - interval '4 months')::date, 1
  from lp join public.boq_items b on b.project_id = lp.id and b.item_code = 'DS-5';
update public.dsr_progress_lines l set crew_id = pg_temp.id('crew-' || lp.i)
  from public.work_orders w join lp on lp.id = w.project_id where w.id = l.work_order_id and w.wo_number like 'LF-WO-%' and l.position = 5;
-- One subcontract for each work order, with a certificate for each of the last two months that names its work. The bill of the newer month is
-- here for one work order in two, so the other half stays an estimate.
create temp table sub on commit drop as
select pg_temp.id('sub-' || w.wo_number) as proc, w.id as wo, lp.i, w.project_id, substr(w.wo_number, 7)::int as n from public.work_orders w join lp on lp.id = w.project_id where w.wo_number like 'LF-WO-%';
insert into public.procurements (id, org_id, project_id, title, status, currency, requested_by_id, approved_by_id, vendor_id, is_subcontract, work_order_id, created_at)
select s.proc, pg_temp.org(), s.project_id, 'Perf subcontract ' || s.n, 'Ordered', 'IDR', pg_temp.acc('site_supervisor', 1), pg_temp.acc('project_manager', s.i), pg_temp.id('vendor-' || s.i), true, s.wo, current_date - 90 from sub s;
insert into public.purchase_orders (id, org_id, procurement_id, status, date, currency, work_order_id)
select pg_temp.id('po-' || s.n), pg_temp.org(), s.proc, 'Issued', current_date - 90, 'IDR', s.wo from sub s;
create temp table cert on commit drop as
select pg_temp.id('cert-' || s.n || '-' || m.k) as id, s.*, m.k, m.first_day, m.last_day, m.k = 2 or s.n % 2 = 0 as billed, w.gross
  from sub s cross join mon m
  cross join lateral (select sum(l.quantity * b.rate * 0.6) as gross from public.dsr_progress_lines l join public.daily_site_reports r on r.id = l.report_id and r.status = 'validated' and r.work_date between m.first_day and m.last_day
                        join public.work_order_lines wl on wl.id = l.work_order_line_id join public.boq_items b on b.id = wl.boq_item_id where l.work_order_id = s.wo and l.position = 5) w
 where m.k <= 2 and w.gross > 0;
insert into public.subcontract_certificates (id, org_id, procurement_id, po_id, project_id, work_order_id, vendor_company_id, currency, period_start, period_end, status, prepared_by, submitted_by, submitted_at, approved_by, approved_at, gross, backcharge_total, net, invoice_id, billed_at)
select c.id, pg_temp.org(), c.proc, pg_temp.id('po-' || c.n), c.project_id, c.wo, pg_temp.id('vendor-' || c.i), 'IDR', c.first_day, c.last_day, case when c.billed then 'billed' else 'approved' end,
       pg_temp.acc('site_supervisor', 1), pg_temp.acc('site_supervisor', 1), c.last_day, pg_temp.acc('project_manager', c.i), c.last_day, c.gross, 0, c.gross, case when c.billed then pg_temp.id('cert-bill-' || c.n || '-' || c.k) end, case when c.billed then c.last_day end
  from cert c;
insert into public.subcontract_certificate_claims (org_id, certificate_id, work_order_id, work_date, work_order_line_id, crew_id, boq_item_id, quantity)
select pg_temp.org(), c.id, c.wo, r.work_date, l.work_order_line_id, l.crew_id, wl.boq_item_id, l.quantity
  from cert c join public.daily_site_reports r on r.work_order_id = c.wo and r.work_date between c.first_day and c.last_day and r.status = 'validated'
  join public.dsr_progress_lines l on l.report_id = r.id and l.position = 5 join public.work_order_lines wl on wl.id = l.work_order_line_id;
insert into public.procurement_invoices (id, org_id, procurement_id, po_id, status, invoice_date, amount, currency, tax_treatment, tax_amount, certificate_id, work_order_id, created_at)
select pg_temp.id('cert-bill-' || c.n || '-' || c.k), pg_temp.org(), c.proc, pg_temp.id('po-' || c.n), 'Received', c.last_day, round(c.gross * 0.95, 2), 'IDR', 'exclusive', round(c.gross * 0.95 * 0.11, 2), c.id, c.wo, c.last_day
  from cert c where c.billed;

-- ── stock ───────────────────────────────────────────────────────────────────────────────────────────
-- Every material and fuel is in the store of each project at the start. Then three issues on each working day, every third one with fuel, and
-- the purchases that went into stock. All at one cost for each unit, so the running value is the running quantity times it.
create temp table sd on commit drop as
select pg_temp.id('stock-' || lp.i || '-' || d::date || '-' || k) as id, lp.i, lp.id as project_id, lp.wh, d::date as day, k, 'issue' as kind, null::uuid as buy_id,
       md5('lf-wo-' || ((lp.i - 1) * 10 + 1 + (extract(doy from d)::int + k) % 10))::uuid as wo
  from lp cross join generate_series(current_date - 90, current_date - 1, interval '1 day') d cross join generate_series(1, 3) k where extract(isodow from d) < 7
union all select pg_temp.id('stock-open-' || lp.i), lp.i, lp.id, lp.wh, current_date - 91, 0, 'receive', null, null from lp
union all select pg_temp.id('stock-buy-' || g.n), lp.i, lp.id, lp.wh, g.day, 10 + g.n, 'receive', g.buy_id, null from got g join buy b on b.n = g.n join lp on lp.i = b.i where g.way = 2;
insert into public.stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, procurement_id, work_order_id, occurred_on, created_by, created_at, posted_by, posted_at)
select id, pg_temp.org(), 'LFD-SD-' || i || '-' || to_char(day, 'YYYYMMDD') || '-' || k, kind, 'Posted', wh, case when kind = 'issue' then project_id end, buy_id, wo, day,
       pg_temp.acc('storekeeper', 1 + (i - 1) % 20), day + interval '9 hours', pg_temp.acc('storekeeper', 1 + (i - 1) % 20), day + interval '9 hours' from sd;
create temp table sl on commit drop as
select pg_temp.id(sd.id::text || l.item) as id, sd.id as doc, sd.i, sd.project_id, sd.wh, sd.day, sd.k, sd.kind, l.item, row_number() over (partition by sd.id order by l.item) as line_no, case when sd.kind = 'issue' then -l.quantity else l.quantity end as qty
  from sd cross join lateral (
    select item, 20000::numeric as quantity from generate_series(1, 52) item where sd.k = 0
    union all select 1 + (sd.i * 7 + x * 17 + extract(doy from sd.day)::int * 3 + sd.k) % 50, 5 + x from generate_series(1, 2) x where sd.k between 1 and 3
    union all select 51 + sd.i % 2, 40 where sd.k = 3
    union all select b.item, sum(b.quantity) from buy_item b where b.buy_id = sd.buy_id group by b.item) l;
insert into public.stock_document_lines (id, org_id, document_id, line_no, item_id, quantity, unit_cost)
select id, pg_temp.org(), doc, line_no, pg_temp.id('item-' || item), abs(qty), 25000 from sl;
insert into public.stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, project_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_at, posted_by)
select pg_temp.org(), doc, id, pg_temp.id('item-' || item), wh, case when kind = 'issue' then project_id end, kind, qty, qty * 25000, sum(qty) over w, sum(qty) over w * 25000,
       day, day + interval '9 hours', pg_temp.acc('storekeeper', 1 + (i - 1) % 20)
  from sl window w as (partition by wh, item order by day, kind desc, k);
insert into public.stock_balances (org_id, item_id, warehouse_id, qty_on_hand, value_on_hand)
select pg_temp.org(), pg_temp.id('item-' || item), wh, sum(qty), sum(qty) * 25000 from sl group by item, wh;

-- ── expense claims and advances ─────────────────────────────────────────────────────────────────────
-- 3,000 claims of three lines. One in ten waits for approval, one in twenty was rejected, and one in fifty has lines that do not add up.
create temp table claim on commit drop as
select n, lp.id as project_id, lp.i, current_date - 90 + (n * 11) % 86 as day, 90000 + n % 300 * 1000 as unit,
       (case when n % 10 = 3 then 'Submitted' when n % 20 = 9 then 'Rejected' when n % 2 = 0 then 'Paid' else 'Approved' end)::expense_claim_status as status
  from generate_series(1, 3000) n join lp on lp.i = 1 + (n - 1) % 30;
insert into public.expense_claims (id, org_id, kind, claim_number, claimant_id, project_id, budget_category, title, currency, amount, status, submitted_at, approved_by_id, approved_at, rejected_by, rejected_at, paid_by_id, paid_at, paid_on, created_at)
select pg_temp.id('claim-' || n), pg_temp.org(), 'claim', 'LFD-EXP-' || n, pg_temp.acc('site_supervisor', 1 + n % 45), project_id, 'Travel & accommodation', 'Site trip ' || n, 'IDR', 6 * unit + case when n % 50 = 0 then 50000 else 0 end, status,
       day + interval '2 days', case when status in ('Approved', 'Paid') then pg_temp.acc('project_manager', i) end, case when status in ('Approved', 'Paid') then day + interval '3 days' end,
       case when status = 'Rejected' then pg_temp.acc('project_manager', i) end, case when status = 'Rejected' then day + interval '3 days' end,
       case when status = 'Paid' then pg_temp.acc('finance_officer', 1) end, case when status = 'Paid' then day + interval '4 days' end, case when status = 'Paid' then day + 4 end, day + interval '2 days'
  from claim;
insert into public.expense_claim_lines (org_id, claim_id, expense_date, expense_type, description, amount)
select pg_temp.org(), pg_temp.id('claim-' || n), day + k - 2, (array['Travel', 'Meals', 'Accommodation'])[k]::expense_type, 'Trip cost ' || k, k * unit from claim cross join generate_series(1, 3) k;
-- an advance is never a cost. The page shows the ones that nobody settled
insert into public.expense_claims (id, org_id, kind, claim_number, claimant_id, project_id, title, currency, amount, status, submitted_at, approved_by_id, approved_at, paid_by_id, paid_at, paid_on, created_at)
select pg_temp.id('advance-' || n), pg_temp.org(), 'advance', 'LFD-ADV-' || n, pg_temp.acc('site_supervisor', 1 + n % 45), lp.id, 'Site advance ' || n, 'IDR', 2000000, 'Paid', d.day, pg_temp.acc('project_manager', lp.i), d.day, pg_temp.acc('finance_officer', 1), d.day, d.day, d.day
  from generate_series(1, 300) n join lp on lp.i = 1 + (n - 1) % 30 cross join lateral (select current_date - 90 + n % 80 as day) d;

set local session_replication_role = origin;
commit;

analyze;
