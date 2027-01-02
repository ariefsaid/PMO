-- kr3_seed.inc: three organisations with the same work and the same money, for 3222_kr3_no_change.test.sql.
--   K1  the ledger comes from ERPNext.   K2  the ledger comes from Odoo.   K3  no accounting system.
-- Every id is fixed: 3222000<K>-0000-0000-0000-<last part>. Every date is fixed and in 2026. The fiscal year starts in April,
-- so the February purchase is in 2025-2026 and the rest is in 2026-2027.
-- The readers are under test, not the way each record is made. Therefore the rows go in without their triggers.
-- Two rules this seed keeps on purpose: a person with an own rate has no attendance, and nobody is people.kind = 'vendor'.
-- Run it inside a transaction that you roll back.
create function pg_temp.kid(k int, tail text) returns uuid language sql immutable as
  $$ select ('3222000' || k || '-0000-0000-0000-' || lpad(tail, 12, '0'))::uuid $$;
create temp table k (k int primary key);
insert into k values (1), (2), (3);

set local session_replication_role = replica;

insert into organizations (id, name, default_currency, default_timezone, fiscal_year_start_month, performance_indices_enabled, discipline_profit_enabled, created_at)
  select pg_temp.kid(k, 'a'), 'KR3 Org ' || k, 'IDR', 'Asia/Jakarta', 4, true, true, '2026-01-01' from k;

-- People. a5 has a people row, a6 has none. f2 and f3 have no login.
insert into auth.users (id, email)
  select pg_temp.kid(k, u), 'kr3-' || k || '-' || u || '@example.invalid' from k, unnest(array['a1','a2','a3','a4','a5','a6']) u;
insert into profiles (id, org_id, full_name, email, role, status)
  select pg_temp.kid(k, u), pg_temp.kid(k, 'a'), 'KR3 ' || u, 'kr3-' || k || '-' || u || '@example.invalid', r::user_role, 'active'
    from k, (values ('a1','Admin'), ('a2','Finance'), ('a3','Executive'), ('a4','Project Manager'), ('a5','Engineer'), ('a6','Engineer')) v(u, r);
insert into people (id, org_id, kind, code, name, profile_id)
  select pg_temp.kid(k, p), pg_temp.kid(k, 'a'), 'own', p, 'KR3 person ' || p, case when login is not null then pg_temp.kid(k, login) end
    from k, (values ('f1','a5'), ('f2',null), ('f3',null)) v(p, login);

-- Projects: c1 and c2 in rupiah, c3 in a second currency, c4 closed. One work order on each.
insert into projects (id, org_id, code, pmo_project_number, name, status, project_manager_id, contract_value, currency, tax_treatment, tax_amount, start_date, end_date, created_at)
  select pg_temp.kid(k, p), pg_temp.kid(k, 'a'), 'KR3-' || k || p, 'KR3-' || k || p, 'KR3 project ' || p, s::project_status, pg_temp.kid(k, 'a4'), v, c, 'exclusive', 0, '2026-01-01', '2026-12-31', '2026-01-02'
    from k, (values ('c1','Ongoing Project',90000000.50,'IDR'), ('c2','Ongoing Project',40000000.25,'IDR'), ('c3','Ongoing Project',80000.75,'USD'), ('c4','Close Out',30000000,'IDR')) x(p, s, v, c);
insert into cost_disciplines (id, org_id, code, name) select pg_temp.kid(k, 'd1'), pg_temp.kid(k, 'a'), 'CIV', 'Civil' from k;
insert into crews (id, org_id, code, name, discipline_id) select pg_temp.kid(k, 'd2'), pg_temp.kid(k, 'a'), 'CR1', 'Crew 1', pg_temp.kid(k, 'd1') from k;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date, closed_at, created_at)
  select pg_temp.kid(k, w), pg_temp.kid(k, 'a'), pg_temp.kid(k, p), upper(w), 'KR3 order ' || w, s::work_order_status, v, 'exclusive', 0, c, '2026-04-01', '2026-09-30', closed::timestamptz, '2026-04-01'
    from k, (values ('e1','c1','Issued',50000000.10,'IDR',null), ('e2','c2','Issued',20000000.20,'IDR',null), ('e3','c3','Issued',60000.30,'USD',null),
                    ('e4','c4','Closed',10000000.40,'IDR','2026-08-31 05:00+00')) x(w, p, s, v, c, closed);

-- Labour money: the switch is on, with a rate for two classes, a rate for a role and an own rate for each of the two logins.
insert into labour_cost_settings (org_id, enabled) select pg_temp.kid(k, 'a'), true from k;
insert into labour_cost_classes (id, org_id, code, name)
  select pg_temp.kid(k, c), pg_temp.kid(k, 'a'), n, n from k, (values ('11','direct'), ('12','indirect')) v(c, n);
insert into labour_cost_rates (id, org_id, subject_kind, person_id, role_key, class_id, basis, amount, overtime_multiplier, day_hours, month_hours, effective_from)
  select pg_temp.kid(k, r), pg_temp.kid(k, 'a'), kind, case when who is not null then pg_temp.kid(k, who) end, role, pg_temp.kid(k, c), basis, amount, ot, 8, 173, d::date
    from k, (values ('21','class',null,null,'11','hourly',41250.55,1.5,'2026-01-01'),
                    ('22','class',null,null,'12','daily',812345.67,1,'2026-01-01'),
                    ('23','role',null,'Engineer','11','hourly',30333.33,1.5,'2026-01-01'),
                    ('24','person','a5',null,'11','monthly',7654321.00,1.5,'2026-05-05'),   -- from the 5th: on the 4th the role rate counts
                    ('25','person','a6',null,'12','hourly',55123.45,2,'2026-01-01')) v(r, kind, who, role, c, basis, amount, ot, d);
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) select pg_temp.kid(k, 'a'), pg_temp.kid(k, 'f2'), pg_temp.kid(k, '11'), '2026-01-01' from k;

-- Approved hours. a5 works 10.25 hours on 4 May and a6 works 11 hours on 5 May, each on two projects. Entry 43 has no work order.
insert into timesheets (id, org_id, user_id, week_start_date, status, submitted_at, approved_by, approved_at)
  select pg_temp.kid(k, t), pg_temp.kid(k, 'a'), pg_temp.kid(k, u), '2026-05-04', 'Approved', '2026-05-10', pg_temp.kid(k, 'a4'), '2026-05-11'
    from k, (values ('31','a5'), ('32','a6')) v(t, u);
insert into timesheet_entries (id, org_id, timesheet_id, project_id, work_order_id, discipline_id, entry_date, hours)
  select pg_temp.kid(k, e), pg_temp.kid(k, 'a'), pg_temp.kid(k, t), pg_temp.kid(k, p), case when w is not null then pg_temp.kid(k, w) end, case when w = 'e1' then pg_temp.kid(k, 'd1') end, d::date, h
    from k, (values ('41','31','c1','e1','2026-05-04',5.5), ('42','31','c2','e2','2026-05-04',4.75), ('43','31','c1',null,'2026-05-05',3.25), ('44','31','c3','e3','2026-05-06',2),
                    ('45','32','c1','e1','2026-05-05',7.5), ('46','32','c2','e2','2026-05-05',3.5), ('47','32','c4','e4','2026-05-07',1.5)) v(e, t, p, w, d, h);
-- Approved attendance of two people without a login: f2 has a class, f3 has none and stays without a rate. Then one head count.
insert into attendance_days (id, org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, overtime_hours, source, submitted_at, approved_by, approved_at, locked_at)
  select pg_temp.kid(k, a), pg_temp.kid(k, 'a'), pg_temp.kid(k, f), pg_temp.kid(k, w), pg_temp.kid(k, p), pg_temp.kid(k, 'd2'), d::date, 'present', h, ot, 'roster_tick', '2026-05-08', pg_temp.kid(k, 'a4'), '2026-05-09', '2026-05-09'
    from k, (values ('51','f2','e1','c1','2026-05-04',8,1.5), ('52','f2','e2','c2','2026-05-05',6.25,null), ('53','f3','e1','c1','2026-05-04',7,null)) v(a, f, w, p, d, h, ot);
insert into headcount_days (id, org_id, work_order_id, crew_id, class_id, work_date, head_count, approved_by, approved_at)
  select pg_temp.kid(k, '54'), pg_temp.kid(k, 'a'), pg_temp.kid(k, 'e1'), pg_temp.kid(k, 'd2'), pg_temp.kid(k, '12'), '2026-05-06', 3, pg_temp.kid(k, 'a4'), '2026-05-09' from k;

-- Purchases: 61 billed and paid on e1, 62 paid in February, 63 in the second currency, 64 on the closed project, 65 ordered and not billed.
insert into procurements (id, org_id, code, title, status, total_value, approved_total_value, project_id, currency, budget_category, requested_by_id, work_order_id, created_at)
  select pg_temp.kid(k, i), pg_temp.kid(k, 'a'), 'KR3-' || i, 'KR3 purchase ' || i, s::procurement_status, v, v, pg_temp.kid(k, p), c, cat::budget_category, pg_temp.kid(k, 'a5'), case when w is not null then pg_temp.kid(k, w) end, '2026-02-01'
    from k, (values ('61','Paid',1000000.25,'c1','IDR','Materials','e1'), ('62','Paid',250000.75,'c1','IDR','Subcontractors',null), ('63','Paid',1500.25,'c3','USD','Materials','e3'),
                    ('64','Paid',333333.33,'c4','IDR','Materials','e4'), ('65','Ordered',777777.77,'c2','IDR','Materials','e2')) v(i, s, v, p, c, cat, w);
insert into purchase_orders (id, org_id, procurement_id, po_number, date, status, amount, currency, work_order_id)
  select pg_temp.kid(k, '71'), pg_temp.kid(k, 'a'), pg_temp.kid(k, '65'), 'PO-65', '2026-05-15', 'Issued', 777777.77, 'IDR', pg_temp.kid(k, 'e2') from k;
insert into procurement_invoices (id, org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency, work_order_id, discipline_id)
  select pg_temp.kid(k, i), pg_temp.kid(k, 'a'), pg_temp.kid(k, pr), 'VI-' || i, d::date, 'Paid', v, 'exclusive', tax, c, pg_temp.kid(k, w), case when w = 'e1' then pg_temp.kid(k, 'd1') end
    from k, (values ('72','61','2026-05-08',1000000.25,110000.03,'IDR','e1'), ('73','63','2026-05-09',1500.25,0,'USD','e3'), ('74','64','2026-06-09',333333.33,0,'IDR','e4')) v(i, pr, d, v, tax, c, w);
insert into payments (id, org_id, procurement_id, invoice_id, pay_number, date, status, amount, currency)
  select pg_temp.kid(k, i), pg_temp.kid(k, 'a'), pg_temp.kid(k, pr), case when inv is not null then pg_temp.kid(k, inv) end, 'PAY-' || i, d::date, 'Paid', v, c
    from k, (values ('76','61','72','2026-05-10',1110000.28,'IDR'), ('77','62',null,'2026-02-10',250000.75,'IDR'), ('78','63','73','2026-05-12',1500.25,'USD'), ('79','64','74','2026-06-12',333333.33,'IDR')) v(i, pr, inv, d, v, c);

-- Issued stock, counted as project cost from 1 January.
insert into stock_issue_cost_settings (org_id, effective_on) select pg_temp.kid(k, 'a'), '2026-01-01' from k;
insert into stock_units (id, org_id, code, name) select pg_temp.kid(k, '81'), pg_temp.kid(k, 'a'), 'ea', 'each' from k;
insert into stock_items (id, org_id, code, name, unit_id) select pg_temp.kid(k, '82'), pg_temp.kid(k, 'a'), 'BOLT', 'Bolt', pg_temp.kid(k, '81') from k;
insert into stock_warehouses (id, org_id, code, name, kind) select pg_temp.kid(k, '83'), pg_temp.kid(k, 'a'), 'WH1', 'Central', 'central' from k;
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, work_order_id, discipline_id, occurred_on, created_by, posted_by, posted_at)
  select pg_temp.kid(k, '84'), pg_temp.kid(k, 'a'), 'SI-1', 'issue', 'Posted', pg_temp.kid(k, '83'), pg_temp.kid(k, 'c1'), pg_temp.kid(k, 'e1'), pg_temp.kid(k, 'd1'), '2026-05-13', pg_temp.kid(k, 'a1'), pg_temp.kid(k, 'a1'), '2026-05-13' from k;
insert into stock_document_lines (id, org_id, document_id, line_no, item_id, quantity, direction)
  select pg_temp.kid(k, '85'), pg_temp.kid(k, 'a'), pg_temp.kid(k, '84'), 1, pg_temp.kid(k, '82'), 5, 'out' from k;
insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, project_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
  select pg_temp.kid(k, 'a'), pg_temp.kid(k, '84'), pg_temp.kid(k, '85'), pg_temp.kid(k, '82'), pg_temp.kid(k, '83'), pg_temp.kid(k, 'c1'), 'issue', -5, -75432.15, 0, 0, '2026-05-13', pg_temp.kid(k, 'a1') from k;

-- A paid staff claim for labour, and a hire charge.
insert into expense_claims (id, org_id, kind, claim_number, claimant_id, project_id, budget_category, title, amount, currency, status, submitted_at, approved_by_id, approved_at, paid_by_id, paid_at, paid_on, work_order_id, created_at)
  select pg_temp.kid(k, '91'), pg_temp.kid(k, 'a'), 'claim', 'EC-91', pg_temp.kid(k, 'a5'), pg_temp.kid(k, 'c1'), 'Labor', 'KR3 day labour', 45678.90, 'IDR', 'Paid', '2026-05-12', pg_temp.kid(k, 'a4'), '2026-05-13', pg_temp.kid(k, 'a2'), '2026-05-14', '2026-05-14', pg_temp.kid(k, 'e1'), '2026-05-12' from k;
insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount)
  select pg_temp.kid(k, '92'), pg_temp.kid(k, 'a'), pg_temp.kid(k, '91'), '2026-05-11', 'Other', 'Day labour', 45678.90 from k;
insert into equipment_assets (id, org_id, code, name, default_unit) select pg_temp.kid(k, '93'), pg_temp.kid(k, 'a'), 'LDR', 'Loader', 'hours' from k;
insert into equipment_costing_settings (id, org_id, setting_key, version, asset_id, basis, work_rate, rate_unit, charge_category, effective_from, is_current, specificity)
  select pg_temp.kid(k, '94'), pg_temp.kid(k, 'a'), pg_temp.kid(k, '95'), 1, pg_temp.kid(k, '93'), 'hire_rate', 12345.67, 'hours', 'Equipment', '2026-01-01', true, 1 from k;
insert into equipment_usage_entries (id, org_id, asset_id, project_id, work_order_id, discipline_id, work_date, quantity, unit, kind, status, author_id, approver_id, approved_at)
  select pg_temp.kid(k, '96'), pg_temp.kid(k, 'a'), pg_temp.kid(k, '93'), pg_temp.kid(k, 'c1'), pg_temp.kid(k, 'e1'), pg_temp.kid(k, 'd1'), '2026-05-14', 6.5, 'hours', 'work', 'Approved', pg_temp.kid(k, 'a5'), pg_temp.kid(k, 'a4'), '2026-05-15' from k;

-- One approved budget for each project, in fiscal years, and one estimate to complete.
insert into budget_versions (id, org_id, project_id, version, name, status, currency, created_at, activated_at)
  select pg_temp.kid(k, b), pg_temp.kid(k, 'a'), pg_temp.kid(k, p), 1, 'Approved', 'Active', c, '2026-01-05', '2026-01-06'
    from k, (values ('b1','c1','IDR'), ('b2','c2','IDR'), ('b3','c3','USD'), ('b4','c4','IDR')) v(b, p, c);
insert into budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount, fiscal_year)
  select pg_temp.kid(k, l), pg_temp.kid(k, 'a'), pg_temp.kid(k, b), cat::budget_category, cat, v, fy
    from k, (values ('b11','b1','Labor',1500000.10,'2026-2027'), ('b12','b1','Materials',1200000.20,'2026-2027'), ('b13','b1','Equipment',100000.30,'2026-2027'), ('b14','b1','Subcontractors',300000.40,'2025-2026'),
                    ('b21','b2','Labor',600000.50,'2026-2027'), ('b22','b2','Materials',900000.60,'2026-2027'), ('b31','b3','Materials',2000.70,'2026-2027'), ('b41','b4','Materials',400000.80,'2026-2027')) v(l, b, cat, v, fy);
insert into budget_projections (id, org_id, project_id, fiscal_year, category, pmo_etc, currency)
  select pg_temp.kid(k, 'b91'), pg_temp.kid(k, 'a'), pg_temp.kid(k, 'c1'), '2026-2027', 'Labor', 222222.22, 'IDR' from k;
-- Work order cost by category: a plan, two categories and how cost falls into them.
insert into work_order_cost_categories (id, org_id, code, name)
  select pg_temp.kid(k, c), pg_temp.kid(k, 'a'), n, n from k, (values ('13','MAT'), ('14','LAB')) v(c, n);
insert into work_order_cost_category_maps (id, org_id, budget_category, labour_class_id, category_id, effective_from)
  select pg_temp.kid(k, m), pg_temp.kid(k, 'a'), cat::budget_category, case when c is not null then pg_temp.kid(k, c) end, pg_temp.kid(k, t), '2026-01-01'
    from k, (values ('15','Materials',null,'13'), ('16',null,'11','14')) v(m, cat, c, t);
insert into work_order_plan_lines (id, org_id, project_id, work_order_id, kind, value)
  select pg_temp.kid(k, '17'), pg_temp.kid(k, 'a'), pg_temp.kid(k, 'c1'), pg_temp.kid(k, 'e1'), 'direct_budget', 3000000.35 from k;

-- The ledger of K1 and K2. Its amounts differ from every document above, so a figure shows where it comes from.
insert into external_org_bindings (id, org_id, external_tier, site_url, secret_ref, status, config, connected_at, activated_at, statement_calendar)
  select pg_temp.kid(k, '18'), pg_temp.kid(k, 'a'), tier, 'https://ledger.example.test', 'kr3-fixture', 'active', config::jsonb, '2026-01-03', '2026-01-03',
         '[{"name":"2025-2026","start":"2025-04-01","end":"2026-03-31"},{"name":"2026-2027","start":"2026-04-01","end":"2027-03-31"}]'::jsonb
    from (values (1, 'erpnext', '{"company":"KR3"}'), (2, 'odoo', '{"connection":{"state":"healthy"},"odoo_company_id":1,"ledger_basis_at":"2026-01-03T00:00:00Z"}')) v(k, tier, config);
insert into budget_category_account_map (org_id, category, erp_account)
  select pg_temp.kid(k, 'a'), cat::budget_category, acc from generate_series(1, 2) k, (values ('Labor','5100'), ('Materials','5200'), ('Equipment','5300'), ('Subcontractors','5400')) v(cat, acc);
insert into erp_actuals_snapshot (id, org_id, project_id, account, fiscal_year, debit, credit, net, as_of, snapshot_id, created_at)
  select pg_temp.kid(k, s), pg_temp.kid(k, 'a'), pg_temp.kid(k, p), acc, fy, v, 0, v, '2026-06-30', pg_temp.kid(k, '19'), '2026-06-30'
    from generate_series(1, 2) k, (values ('1a1','c1','5100','2026-2027',611111.11), ('1a2','c1','5200','2026-2027',922222.22), ('1a3','c1','5400','2025-2026',233333.33),
                                          ('1a4','c2','5100','2026-2027',144444.44), ('1a5','c3','5200','2026-2027',1355.55), ('1a6','c4','5200','2026-2027',366666.66)) v(s, p, acc, fy, v);

set local session_replication_role = origin;
