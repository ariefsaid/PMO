-- 3286_dp_cost_fuel.test.sql — daily profit: the fuel cost of a day. Migration under test: 3286. All names and amounts are made up.
-- pg_temp.cost writes one line for each row: day amount estimate pending missing foreign records foreign_amounts
-- MUTATION NOTES (break the rule in 3286; the named assertion must go red; restore):
--   mut:dp_fuel_items ..... 'REQ-24 stock method: issues, returns and counts of the fuel items at stock cost'
--   mut:dp_fuel_weight .... 'REQ-26 without an estimate a fuel bill spreads equally'
begin;
create extension if not exists pgtap;
select plan(21);

create function pg_temp.u(p_kind text, p_n integer) returns uuid language sql immutable as $$
  select ('32860000-0000-0000-0000-' || rpad(p_kind, 4, '0') || lpad(p_n::text, 8, '0'))::uuid $$;
insert into organizations (id, name, default_currency, default_timezone) values
  (pg_temp.u('a', 1), 'DP Fuel', 'IDR', 'Asia/Jakarta'), (pg_temp.u('a', 2), 'DP Fuel other', 'IDR', 'Asia/Jakarta');
insert into projects (id, org_id, name, status, currency)
  select pg_temp.u('c', n), pg_temp.u('a', 1), 'Site ' || n, 'Ongoing Project', case when n = 9 then 'USD' else 'IDR' end from generate_series(1, 9) n;
set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, title, currency, tax_treatment, tax_amount) values (pg_temp.u('d1', 1), pg_temp.u('a', 1), pg_temp.u('c', 1), 'Fuel count', 'IDR', 'exclusive', 0);
create function pg_temp.doc(n integer, p_kind text, p_project integer, p_day date, p_item integer, p_value numeric, p_wo integer default null, p_status text default 'Posted') returns void language sql as $$
  insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, work_order_id, occurred_on, created_by, posted_at, posted_by)
    values (pg_temp.u('d2', n), pg_temp.u('a', 1), 'F-' || n, p_kind, p_status, pg_temp.u('d3', 1), pg_temp.u('c', p_project), pg_temp.u('d1', p_wo), p_day, pg_temp.u('b', 1),
            case when p_status = 'Posted' then now() end, case when p_status = 'Posted' then pg_temp.u('b', 1) end);
  insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
    values (pg_temp.u('a', 1), pg_temp.u('d2', n), pg_temp.u('d4', n), pg_temp.u('d5', p_item), pg_temp.u('d3', 1), p_kind, sign(p_value), p_value, 1, 1, p_day, pg_temp.u('b', 1));
$$;
insert into equipment_assets (id, org_id, code, name) select pg_temp.u('e', n), pg_temp.u('a', 1), 'F' || n, 'Machine ' || n from generate_series(1, 2) n;
create function pg_temp.burn(p_machine integer, p_project integer, p_day date, p_litres numeric, p_status text default 'Approved', p_archived timestamptz default null) returns void language sql as $$
  insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, fuel_litres, status, author_id, approver_id, approved_at, archived_at)
    values (pg_temp.u('a', 1), pg_temp.u('e', p_machine), pg_temp.u('c', p_project), p_day, 8, 'hours', p_litres, p_status, pg_temp.u('b', 1),
            case when p_status = 'Approved' then pg_temp.u('b', 2) end, case when p_status = 'Approved' then now() end, p_archived) $$;
create function pg_temp.bill(n integer, p_project integer, p_amount numeric, p_from date, p_to date, p_tax numeric default 0, p_currency text default 'IDR') returns void language sql as $$
  insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id)
    values (pg_temp.u('f1', n), pg_temp.u('a', 1), pg_temp.u('c', p_project), 'Fuel ' || n, 'Ordered', p_currency, pg_temp.u('b', 1));
  insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount)
    values (pg_temp.u('f2', n), pg_temp.u('a', 1), pg_temp.u('f1', n), 'Received', p_amount, p_currency, 'inclusive', p_tax);
  insert into dp_bill_covers (org_id, invoice_id, group_key, cover_from, cover_to) values (pg_temp.u('a', 1), pg_temp.u('f2', n), 'fuel', p_from, p_to);
$$;
create function pg_temp.cost(p_project integer, p_from date, p_to date default null) returns text language sql as $$
  select string_agg(concat_ws(' ', to_char(r.work_date, 'DD'), r.amount, trim_scale(r.estimate_amount), trim_scale(r.pending_amount), r.missing_count, r.foreign_count,
           r.record_count, nullif(r.foreign_amounts, '{}')), ' | ' order by r.work_date)
    from dp_cost_fuel(pg_temp.u('a', 1), array[pg_temp.u('c', p_project)], p_from, coalesce(p_to, p_from)) r $$;

-- item 1 is fuel, item 2 is not
select pg_temp.doc(1, 'issue', 1, '2026-10-01', 1, -500000.25), pg_temp.doc(2, 'issue', 1, '2026-10-01', 1, -100000), pg_temp.doc(3, 'return', 1, '2026-10-01', 1, 50000.05),
       pg_temp.doc(4, 'issue', 1, '2026-10-01', 2, -7777), pg_temp.doc(5, 'count', null, '2026-10-02', 1, -20000, 1), pg_temp.doc(6, 'count', null, '2026-10-02', 1, -30000),
       pg_temp.doc(7, 'issue', 1, '2026-10-02', 1, -40000, null, 'Draft'), pg_temp.doc(9, 'issue', 9, '2026-10-01', 1, -900);
select pg_temp.burn(1, 1, '2026-10-01', 40), pg_temp.burn(2, 1, '2026-10-01', 10.5), pg_temp.burn(1, 1, '2026-10-02', 20, 'Submitted'), pg_temp.burn(2, 1, '2026-10-02', 0),
       pg_temp.burn(1, 1, '2026-10-05', 99, 'Approved', now()), pg_temp.burn(1, 1, '2026-10-12', 30);

-- ── stock ───────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.cost(1, '2026-10-01', '2026-10-31'), null, 'REQ-24 without named fuel items there is no fuel cost, and litres cost nothing');
insert into daily_profit_settings (org_id, fuel_method, fuel_item_ids) values (pg_temp.u('a', 1), 'stock', array[pg_temp.u('d5', 1)]);
select is(pg_temp.cost(1, '2026-10-01', '2026-10-31'), '01 550000.20 0 0 0 0 3 | 02 20000.00 0 0 0 0 1', 'REQ-24 stock method: issues, returns and counts of the fuel items at stock cost');
select is(pg_temp.cost(9, '2026-10-01'), '01 0 0 0 0 1 1 {"IDR": 900.00}', 'REQ-40 stock method: a project in another currency takes no amount');

-- ── price per litre ─────────────────────────────────────────────────────────────────────────────────
update daily_profit_settings set fuel_method = 'price' where org_id = pg_temp.u('a', 1);
select is(pg_temp.cost(1, '2026-10-01', '2026-10-31'), '01 0 0 0 2 0 2 | 02 0 0 0 1 0 0 | 12 0 0 0 1 0 1', 'REQ-40 litres without a price are marked, also while they wait, and a stock issue costs nothing');
insert into fuel_prices (org_id, starts_on, price_per_litre, currency, archived_at) values (pg_temp.u('a', 1), '2026-09-01', 10000.1234, 'IDR', null),
  (pg_temp.u('a', 1), '2026-10-10', 12000, 'IDR', null), (pg_temp.u('a', 1), '2026-10-01', 1, 'IDR', now());
select is(pg_temp.cost(1, '2026-10-01', '2026-10-31'), '01 505006.24 505006.24 0 0 0 2 | 02 0 0 200002.47 0 0 0 | 12 360000.00 360000 0 0 0 1',
  'REQ-24 REQ-25 litres times the price in force are an estimate, and a waiting entry gives a waiting cost');
select pg_temp.burn(1, 9, '2026-10-01', 1);
select is(pg_temp.cost(9, '2026-10-01'), '01 0 0 0 0 1 1 {"IDR": 10000.12}', 'REQ-40 price method: a project in another currency takes no amount');
select pg_temp.burn(1, 9, '2026-10-02', 1, 'Submitted');
select is(pg_temp.cost(9, '2026-10-02'), '02 0 0 0 0 1 0', 'REQ-40 litres that wait on a project in another currency mark the day and give no waiting cost');
insert into fuel_prices (org_id, starts_on, price_per_litre, currency) values (pg_temp.u('a', 1), '2026-11-01', 2, 'USD');
select pg_temp.burn(1, 7, '2026-11-02', 10, 'Submitted');
select is(pg_temp.cost(7, '2026-11-02'), '02 0 0 0 0 1 0', 'REQ-40 so do litres that wait under a price in another currency');

-- ── bills ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.burn(1, 2, '2026-10-01', 10), pg_temp.burn(1, 2, '2026-10-02', 20), pg_temp.burn(2, 2, '2026-10-02', 5, 'Submitted'), pg_temp.burn(1, 3, '2026-10-02', 10);
select pg_temp.bill(1, 2, 111, '2026-10-01', '2026-10-04', 11);
select is(pg_temp.cost(2, '2026-10-01', '2026-10-31'), '01 33.33 0 0 0 0 1 | 02 66.67 0 0 0 0 1', 'REQ-26 a fuel bill replaces the estimate of its days before tax, to the cent');
select is(pg_temp.cost(2, '2026-10-02'), '02 66.67 0 0 0 0 1', 'INV-3 a read of one day gives the same cents');
select is(pg_temp.cost(3, '2026-10-02'), '02 100001.23 100001.23 0 0 0 1', 'REQ-26 a fuel bill leaves another project alone');
select pg_temp.bill(2, 2, -10, '2026-10-01', '2026-10-04');
select is(pg_temp.cost(2, '2026-10-01', '2026-10-31'), '01 30.00 0 0 0 0 1 | 02 60.00 0 0 0 0 1', 'REQ-26 a credit note on the same days lowers them, and the estimate goes once');
update procurement_invoices set erp_docstatus = 2 where id in (pg_temp.u('f2', 1), pg_temp.u('f2', 2));
select is(pg_temp.cost(2, '2026-10-01', '2026-10-02'), '01 100001.23 100001.23 0 0 0 1 | 02 200002.47 200002.47 50000.62 0 0 1', 'REQ-26 a cancelled bill gives the estimate back');
select pg_temp.bill(4, 4, 100, '2026-10-01', '2026-10-03');
select is(pg_temp.cost(4, '2026-10-01', '2026-10-31'), '01 33.34 0 0 0 0 0 | 02 33.33 0 0 0 0 0 | 03 33.33 0 0 0 0 0', 'REQ-26 without an estimate a fuel bill spreads equally');
select pg_temp.burn(1, 5, '2026-08-03', 10), pg_temp.bill(5, 5, 70000, '2026-08-01', '2026-08-31');
select is((select sum(r.amount)::text || ' ' || sum(r.missing_count) from dp_cost_fuel(pg_temp.u('a', 1), array[pg_temp.u('c', 5)], '2026-08-01', '2026-08-31') r), '70000.00 0', 'REQ-26 a bill also settles litres without a price');
select pg_temp.burn(1, 6, '2026-10-01', 10), pg_temp.bill(6, 6, 5, '2026-10-01', '2026-10-01', 0, 'USD');
select is(pg_temp.cost(6, '2026-10-01'), '01 100001.23 100001.23 0 0 1 1 {"USD": 5.00}', 'REQ-40 a bill in another currency marks the day and leaves the estimate');
update daily_profit_settings set fuel_method = 'stock' where org_id = pg_temp.u('a', 1);
select is(pg_temp.cost(4, '2026-10-01', '2026-10-31'), null, 'REQ-24 the two methods never add up');

-- ── the stock documents are those of the project cost ───────────────────────────────────────────────
insert into stock_issue_cost_settings (org_id, effective_on) values (pg_temp.u('a', 1), '2020-01-01');
insert into auth.users (id, email) values (pg_temp.u('b', 3), 'fuel-finance@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values (pg_temp.u('b', 3), pg_temp.u('a', 1), 'Fuel Finance', 'fuel-finance@example.com', 'Finance', 'active');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('b', 3), 'role', 'authenticated')::text, true);
update daily_profit_settings set fuel_item_ids = array[pg_temp.u('d5', 1), pg_temp.u('d5', 2)] where org_id = pg_temp.u('a', 1);
select results_eq($$select work_date, amount from dp_cost_fuel(pg_temp.u('a', 1), array[pg_temp.u('c', 1)], '2026-10-01', '2026-10-31') order by 1$$,
  $$select occurred_on, sum(amount) from stock_issue_cost_lines_core_set(array[pg_temp.u('c', 1)]) group by 1 order by 1$$, 'INV-6 with every item named, the stock method equals the stock cost of the project');
select is((select count(*)::integer from stock_issue_cost_lines_core_set(array[pg_temp.u('c', 1)])), 5, 'the comparison reads five documents');

select is((select count(*)::integer from dp_cost_fuel(pg_temp.u('a', 2), array(select id from projects where org_id = pg_temp.u('a', 1)), '2026-10-01', '2026-10-31')), 0, 'INV-2 another organisation gets no fuel cost of these projects');
select is(has_function_privilege('authenticated', 'public.dp_cost_fuel(uuid,uuid[],date,date)', 'execute') or has_function_privilege('anon', 'public.dp_cost_fuel(uuid,uuid[],date,date)', 'execute'), false, 'INV-2 no client role calls it');
select * from finish();
rollback;
