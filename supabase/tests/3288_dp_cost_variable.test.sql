-- 3288_dp_cost_variable.test.sql — daily profit, the cost of subcontractors, materials, direct goods and expenses, the bill that replaces an
-- estimate, unsettled advances and the two bill notices. Migrations under test: 3288, 3289, 3290, 3291.
-- Each case has its own project, so the whole answer of the project is compared: day, cost group, amount, and every mark.
-- Cases named "once" hold one way to record the same money twice. Cases named "marked" hold one way for a real cost to go missing.
-- MUTATION NOTES (break the rule in the migration; the named assertion must go red; restore):
--   mut:dp_sub_claim .............. 'REQ-26 a certificate bill replaces only the work that it certifies'
--   mut:dp_sub_correction ......... 'REQ-21 a correction that waits adds nothing beside the validated report'
--   mut:dp_bill_live .............. 'REQ-26 a voided certificate bill gives the estimate back'
--   mut:dp_goods_into_stock ....... 'INV-3 once: goods received into stock cost nothing on receipt, and their issue does'
--   mut:dp_goods_rental ........... 'INV-3 once: a paid rental bill without days is marked and never counted as goods'
--   mut:dp_goods_cover_method ..... 'INV-3 marked: under stock price a fuel cover does not take the purchase away'
--   mut:dp_goods_fuel_share ....... 'REQ-24 under a price per litre the fuel of a mixed purchase is left out'
--   mut:dp_stock_fuel ............. 'INV-3 once: an issue of a fuel item is never a material'
--   mut:dp_goods_route ............ 'REQ-22 a receipt after the payment moves the cost to the receipt day'
--   mut:dp_expense_advance ........ 'REQ-23 an advance is never a cost, and the claim that spends it counts once'
begin;
create extension if not exists pgtap;
select plan(84);

-- ── fixture ─────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3288-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values
  (pg_temp.u('org'), 'DP Org', 'IDR', 'Asia/Jakarta'), (pg_temp.u('org2'), 'DP Other', 'IDR', 'Asia/Jakarta');
insert into auth.users (id, email) values (pg_temp.u('boss'), 'dp3288-boss@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values (pg_temp.u('boss'), pg_temp.u('org'), 'Made-up Admin', 'dp3288-boss@example.com', 'Admin', 'active');
insert into purchase_types (id, org_id, name, is_rental) values (pg_temp.u('rental'), pg_temp.u('org'), 'DP rental', true), (pg_temp.u('goods'), pg_temp.u('org'), 'DP goods', false);
insert into stock_items (id, org_id, code, name, unit_id) values
  (pg_temp.u('diesel'), pg_temp.u('org'), 'DP-F', 'Diesel', pg_temp.u('unit')), (pg_temp.u('cement'), pg_temp.u('org'), 'DP-C', 'Cement', pg_temp.u('unit'));
insert into equipment_assets (id, org_id, code, name, ownership) values (pg_temp.u('crane'), pg_temp.u('org'), 'DP-M', 'Crane', 'rented');

create function pg_temp.project(k text, cur text default 'IDR', org text default 'org') returns void language sql as $$
  insert into projects (id, org_id, pmo_project_number, name, status, currency) values (pg_temp.u(k), pg_temp.u(org), 'DP-' || k, 'Project ' || k, 'Ongoing Project', cur) $$;
-- items: [{"k","q","r","s"}]; s names a stock item
create function pg_temp.buy(k text, prj text, items jsonb default '[]', kind text default 'goods', cur text default 'IDR', org text default 'org') returns void language sql as $$
  insert into procurements (id, org_id, project_id, title, status, currency, purchase_type_id, is_subcontract, vendor_id, rental_from, rental_to, origin)
  values (pg_temp.u(k), pg_temp.u(org), pg_temp.u(prj), k, 'Ordered', cur, case when kind = 'rental' then pg_temp.u('rental') end, kind = 'sub', pg_temp.u('vendor'),
          case when kind = 'rental' then date '2026-10-01' end, case when kind = 'rental' then date '2026-10-31' end, case when kind = 'erp' then 'erp_link' end);
  insert into procurement_items (id, org_id, procurement_id, name, quantity, rate, stock_item_id)
  select pg_temp.u(k || (e ->> 'k')), pg_temp.u(org), pg_temp.u(k), e ->> 'k', (e ->> 'q')::numeric, (e ->> 'r')::numeric, pg_temp.u(e ->> 's') from jsonb_array_elements(items) e $$;
-- lines: {"item": quantity}
create function pg_temp.receive(k text, buy text, day date, lines jsonb default '{}', st text default 'Complete') returns void language sql as $$
  insert into procurement_receipts (id, org_id, procurement_id, status, receipt_date, created_at)
  select pg_temp.u(k), p.org_id, p.id, st::procurement_receipt_status, day, '2026-10-20 20:00+00' from procurements p where p.id = pg_temp.u(buy);
  insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by)
  select pg_temp.u(k), pg_temp.u(buy || e.key), pg_temp.u('org'), e.value::numeric, pg_temp.u('boss') from jsonb_each_text(lines) e $$;
-- match: {"item": [quantity, rate]}
create function pg_temp.bill(k text, buy text, day date, amount numeric, match jsonb default null, tax numeric default 0, tax_how text default 'exclusive',
                             cur text default null, cert text default null, withheld numeric default 0) returns void language sql as $$
  insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount, certificate_id, withheld_amount)
  select pg_temp.u(k), p.org_id, p.id, 'Received', day, amount, coalesce(cur, p.currency), tax_how, tax, pg_temp.u(cert), withheld from procurements p where p.id = pg_temp.u(buy);
  insert into procurement_bill_matches (invoice_id, org_id, recorded_by) select pg_temp.u(k), pg_temp.u('org'), pg_temp.u('boss') where match is not null;
  insert into procurement_bill_match_lines (invoice_id, item_id, org_id, quantity, rate)
  select pg_temp.u(k), pg_temp.u(buy || e.key), pg_temp.u('org'), (e.value ->> 0)::numeric, (e.value ->> 1)::numeric from jsonb_each(coalesce(match, '{}')) e $$;
create function pg_temp.pay(buy text, day date, amount numeric, bill text default null, st text default 'Paid', cur text default null) returns void language sql as $$
  insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency, created_at)
  select p.org_id, p.id, pg_temp.u(bill), st, day, amount, coalesce(cur, p.currency), '2026-10-20 20:00+00' from procurements p where p.id = pg_temp.u(buy) $$;
create function pg_temp.void(k text) returns void language sql as $$
  update procurement_invoices set voided_at = '2026-11-30', voided_by = pg_temp.u('boss'), void_reason = 'made up', erp_cancelled_at = '2026-11-30' where id = pg_temp.u(k) $$;
create function pg_temp.stock(k text, kind text, prj text, day date, lines jsonb, buy text default null) returns void language sql as $$
  insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, procurement_id, occurred_on, created_by, posted_by, posted_at)
  values (pg_temp.u(k), pg_temp.u('org'), k, kind, 'Posted', pg_temp.u('wh'), pg_temp.u(prj), pg_temp.u(buy), day, pg_temp.u('boss'), pg_temp.u('boss'), now());
  insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, project_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
  select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(k || e.key), pg_temp.u(e.key), pg_temp.u('wh'), pg_temp.u(prj), kind, sign(e.value::numeric), e.value::numeric, 0, 0, day, pg_temp.u('boss')
    from jsonb_each_text(lines) e $$;
create function pg_temp.cover(bill text, grp text, asset text, f date, t date) returns void language sql as $$
  insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values (pg_temp.u('org'), pg_temp.u(bill), grp, pg_temp.u(asset), f, t) $$;
create function pg_temp.fuel(method text) returns void language sql as $$
  insert into daily_profit_settings (org_id, fuel_method, fuel_item_ids) values (pg_temp.u('org'), method, array[pg_temp.u('diesel')])
  on conflict (org_id) do update set fuel_method = excluded.fuel_method $$;

-- the rows of one project as text: "MM-DD group amount", then est, pending, missing and foreign where there is one
create function pg_temp.show(r dp_cost_row) returns text language sql as $$
  select to_char((r).work_date, 'MM-DD') || ' ' || (r).group_key || ' ' || case when (r).amount = 0 then '0' else round((r).amount, 2)::text end
      || case when (r).estimate_amount <> 0 then ' est ' || (r).estimate_amount else '' end
      || case when (r).pending_amount <> 0 then ' waits ' || (r).pending_amount else '' end
      || case when (r).missing_count <> 0 then ' missing ' || (r).missing_count else '' end
      || case when (r).foreign_count <> 0 then ' foreign ' || (r).foreign_count || ' ' || (r).foreign_amounts else '' end $$;
create function pg_temp.got(prj text, f date default '2026-10-01', t date default '2026-12-31') returns text language sql as $$
  select string_agg(pg_temp.show(x), '; ' order by (x).work_date, (x).group_key) from (
    select m as x from dp_cost_materials(pg_temp.u('org'), array[pg_temp.u(prj)], f, t) m
    union all select s from dp_cost_subcontract(pg_temp.u('org'), array[pg_temp.u(prj)], f, t) s
    union all select e from dp_cost_expenses(pg_temp.u('org'), array[pg_temp.u(prj)], f, t) e) q $$;
-- the fuel part of direct purchases, which dp_cost_fuel adds to the stock issues of fuel items
create function pg_temp.fuel_part(prj text) returns text language sql as $$
  select string_agg(pg_temp.show(x), '; ' order by (x).work_date) from dp_direct_goods(pg_temp.u('org'), array[pg_temp.u(prj)], '2026-10-01', '2026-12-31') x where (x).group_key = 'fuel' $$;
create function pg_temp.notice(prj text) returns text language sql as $$
  select rental_bills_waiting || ' rental, ' || bills_without_day || ' without a day'
    from dp_waiting_bills(pg_temp.u('org'), array[pg_temp.u(prj)], '2026-10-01', '2026-12-31') $$;

-- ── direct goods: the receipt rules ─────────────────────────────────────────────────────────────────
select pg_temp.project(k) from unnest(array['g1','g2','g3','g4','g5','g6','g7','g8','g9','g10','g11','g12','g13','g14','g15','g16','g17','g18']) k;

select pg_temp.buy('g1b', 'g1', '[{"k":"a","q":10,"r":100}]'), pg_temp.bill('g1i', 'g1b', '2026-10-02', 1000, tax => 110);
select pg_temp.pay('g1b', '2026-10-05', 333), pg_temp.pay('g1b', '2026-10-06', 333), pg_temp.pay('g1b', '2026-10-07', 444), pg_temp.pay('g1b', '2026-10-08', 500, st => 'Scheduled');
select is(pg_temp.got('g1'), '10-05 materials 300.00; 10-06 materials 300.00; 10-07 materials 400.00',
  'REQ-22 route A: without a receipt each paid payment counts on its day, before tax');
select pg_temp.project('g1c'), pg_temp.buy('g1cb', 'g1c'), pg_temp.bill('g1ci', 'g1cb', '2026-10-02', 100, tax => 11);
select pg_temp.pay('g1cb', '2026-10-05', 37), pg_temp.pay('g1cb', '2026-10-06', 37), pg_temp.pay('g1cb', '2026-10-07', 37);
select is(pg_temp.got('g1c'), '10-05 materials 33.33; 10-06 materials 33.34; 10-07 materials 33.33', 'INV-3 three payments add up to the bill before tax, to the cent');
select pg_temp.project('g1d'), pg_temp.buy('g1db', 'g1d'), pg_temp.bill('g1di', 'g1db', '2026-10-02', 1110, tax => 110, tax_how => 'inclusive', withheld => 20), pg_temp.pay('g1db', '2026-10-05', 1090);
select is(pg_temp.got('g1d'), '10-05 materials 1000.00', 'REQ-22 route A: tax inside the amount and tax withheld leave the cost at the amount before tax');
select pg_temp.project('g1e'), pg_temp.buy('g1eb', 'g1e'), pg_temp.pay('g1eb', null, 250);
select is(pg_temp.got('g1e'), '10-21 materials 250.00', 'INV-3 marked: a payment without a date counts on the local day it was recorded');

select pg_temp.buy('g2b', 'g2', '[{"k":"a","q":10,"r":100},{"k":"b","q":4,"r":50}]'), pg_temp.receive('g2r1', 'g2b', '2026-10-05', '{"a":6}', 'Partial'), pg_temp.receive('g2r2', 'g2b', '2026-10-09', '{"a":4,"b":4}');
select is(pg_temp.got('g2'), '10-05 materials 600.00 est 600.00; 10-09 materials 600.00 est 600.00', 'REQ-22 route B1: a receipt with lines counts its quantity at the order rate, as an estimate');

select pg_temp.buy('g3b', 'g3', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g3r1', 'g3b', '2026-10-05', st => 'Partial'), pg_temp.receive('g3r2', 'g3b', '2026-10-09'), pg_temp.receive('g3r3', 'g3b', '2026-10-12');
select is(pg_temp.got('g3'), '10-12 materials 1000.00 est 1000.00', 'INV-3 once: route B2, complete receipts without lines give the order value one time, on the last complete day');

select pg_temp.buy('g4b', 'g4', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g4r1', 'g4b', '2026-10-05', '{"a":6}', 'Partial'), pg_temp.receive('g4r2', 'g4b', '2026-10-09');
select is(pg_temp.got('g4'), '10-05 materials 600.00 est 600.00; 10-09 materials 0 missing 1', 'INV-3 marked: route B3, a receipt without lines beside one with lines is marked and adds no amount');

select pg_temp.buy('g5b', 'g5', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g5r1', 'g5b', '2026-10-05', st => 'Partial'), pg_temp.receive('g5r2', 'g5b', '2026-10-07', st => 'Partial');
select is(pg_temp.got('g5'), '10-05 materials 0 missing 1; 10-07 materials 0 missing 1', 'INV-3 marked: route B4, partial receipts without lines are marked');
select pg_temp.bill('g5i', 'g5b', '2026-11-02', 700);
select is(pg_temp.got('g5'), '10-05 materials 700.00 missing 1; 10-07 materials 0 missing 1', 'REQ-26 route B4: the bill counts on the first partial receipt and the marks stay');

select pg_temp.buy('g6b', 'g6', '[{"k":"a","q":10,"r":100}]'), pg_temp.pay('g6b', '2026-10-03', 1000);
select is(pg_temp.got('g6'), '10-03 materials 1000.00', 'REQ-22 paid and not received: the payment day');
select pg_temp.receive('g6r', 'g6b', '2026-10-15', '{"a":10}');
select is(pg_temp.got('g6'), '10-15 materials 1000.00 est 1000.00', 'REQ-22 a receipt after the payment moves the cost to the receipt day');

select pg_temp.buy('g7b', 'g7', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g7r', 'g7b', '2026-10-15', '{"a":10}');
update procurement_receipts set erp_docstatus = 2 where id = pg_temp.u('g7r');
select is(pg_temp.got('g7'), null, 'REQ-22 a cancelled receipt counts nothing');
select pg_temp.pay('g7b', '2026-10-18', 1000);
select is(pg_temp.got('g7'), '10-18 materials 1000.00', 'INV-3 marked: with every receipt cancelled the payment counts again');
select pg_temp.buy('g8b', 'g8', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g8r', 'g8b', null, '{"a":10}');
select is(pg_temp.got('g8'), '10-21 materials 1000.00 est 1000.00', 'INV-3 marked: a receipt without a date counts on the local day it was recorded');
select pg_temp.buy('g9b', 'g9', '[{"k":"a","q":10,"r":0}]'), pg_temp.receive('g9r', 'g9b', '2026-10-05', '{"a":10}');
select is(pg_temp.got('g9'), '10-05 materials 0 missing 1', 'REQ-40 marked: goods received without an order price');
select pg_temp.bill('g9i', 'g9b', '2026-11-01', 900);
select is(pg_temp.got('g9'), '10-05 materials 900.00', 'REQ-26 the bill gives the price of goods that had none');
select pg_temp.buy('g10b', 'g10'), pg_temp.receive('g10r', 'g10b', '2026-10-05');
select is(pg_temp.got('g10'), '10-05 materials 0 missing 1', 'REQ-40 marked: a complete receipt of an order without items');

-- ── direct goods: the bill replaces the estimate ────────────────────────────────────────────────────
select pg_temp.buy('g11b', 'g11', '[{"k":"a","q":100,"r":10}]'), pg_temp.receive('g11r', 'g11b', '2026-10-05', '{"a":100}'), pg_temp.bill('g11i', 'g11b', '2026-11-02', 600, '{"a":[60,10]}');
select is(pg_temp.got('g11'), '10-05 materials 1000.00 est 400.00', 'REQ-26 a bill of 60 of 100 units: 600 billed and 400 still an estimate');
select pg_temp.bill('g11j', 'g11b', '2026-11-20', 380, '{"a":[40,9.5]}');
select is(pg_temp.got('g11'), '10-05 materials 980.00', 'REQ-26 the second bill ends the estimate and no cost counts twice');
select pg_temp.void('g11j');
select is(pg_temp.got('g11'), '10-05 materials 1000.00 est 400.00', 'REQ-26 a voided bill gives its part of the estimate back');
select pg_temp.buy('g12b', 'g12', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g12r', 'g12b', '2026-10-05', '{"a":8}', 'Partial'), pg_temp.bill('g12i', 'g12b', '2026-11-02', 1050, '{"a":[10,100]}');
select is(pg_temp.got('g12'), '10-05 materials 840.00; 11-02 materials 210.00', 'INV-3 a bill above the received quantity: the part above sits on the bill day, and freight stays in the cost');
select pg_temp.buy('g13b', 'g13', '[{"k":"a","q":10,"r":100},{"k":"b","q":10,"r":50}]'), pg_temp.receive('g13r1', 'g13b', '2026-10-05', '{"a":10}'), pg_temp.receive('g13r2', 'g13b', '2026-10-06', '{"b":10}');
select pg_temp.bill('g13i', 'g13b', '2026-11-02', 1000.01, '{"a":[10,100]}');
select is(pg_temp.got('g13'), '10-05 materials 1000.01; 10-06 materials 500.00 est 500.00', 'REQ-26 a bill replaces only the items that it names');
select pg_temp.buy('g14b', 'g14', '[{"k":"a","q":3,"r":100}]'), pg_temp.receive('g14r1', 'g14b', '2026-10-05', '{"a":1}'), pg_temp.receive('g14r2', 'g14b', '2026-10-06', '{"a":1}'), pg_temp.receive('g14r3', 'g14b', '2026-10-07', '{"a":1}');
select pg_temp.bill('g14i', 'g14b', '2026-11-02', 100);
select is(pg_temp.got('g14'), '10-05 materials 33.34; 10-06 materials 33.33; 10-07 materials 33.33', 'REQ-26 without match lines one factor spreads the bill over the receipt days, to the cent');
select pg_temp.bill('g14j', 'g14b', '2026-11-03', 200, '{"a":[3,66.67]}');
select is(pg_temp.got('g14'), '10-05 materials 100.00; 10-06 materials 100.00; 10-07 materials 100.00', 'INV-3 once: two bills, one without lines, replace the estimate once');
select pg_temp.buy('g15b', 'g15', '[{"k":"a","q":100,"r":10}]'), pg_temp.receive('g15r', 'g15b', '2026-10-05'), pg_temp.bill('g15i', 'g15b', '2026-11-02', 600, '{"a":[60,10]}');
select is(pg_temp.got('g15'), '10-05 materials 1000.00 est 400.00', 'REQ-26 a complete receipt without lines received the whole order, so 400 stays an estimate');
select pg_temp.buy('g16b', 'g16', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g16r', 'g16b', '2026-10-05', '{"a":10}'), pg_temp.bill('g16i', 'g16b', '2026-11-02', 70, cur => 'USD');
select is(pg_temp.got('g16'), '10-05 materials 1000.00 est 1000.00 foreign 1 {"USD": 70.00}', 'REQ-40 a bill in another currency is shown apart and the estimate stays');
select pg_temp.buy('g17b', 'g17', '[{"k":"a","q":10,"r":7}]', cur => 'USD'), pg_temp.receive('g17r', 'g17b', '2026-10-05', '{"a":10}');
select is(pg_temp.got('g17'), '10-05 materials 0 foreign 1 {"USD": 70.00}', 'REQ-40 a purchase in another currency is shown apart');
select pg_temp.buy('g18b', 'g18'), pg_temp.bill('g18i', 'g18b', '2026-11-02', 70, cur => 'USD'), pg_temp.pay('g18b', '2026-11-05', 1000);
select is(pg_temp.got('g18'), '11-05 materials 0 missing 1 foreign 1 {"USD": 70.00}', 'REQ-40 marked: a payment of a bill in another currency has no known amount before tax');
select pg_temp.project('usd', 'USD'), pg_temp.buy('usdb', 'usd', cur => 'USD'), pg_temp.pay('usdb', '2026-11-05', 1000);
select is(pg_temp.got('usd'), '11-05 materials 0 foreign 1 {"USD": 1000.00}', 'REQ-40 a project in another currency adds nothing in the currency of the organisation');
select pg_temp.project('erp'), pg_temp.buy('erpb', 'erp', kind => 'erp'), pg_temp.pay('erpb', '2026-11-05', 1000);
select is(pg_temp.got('erp'), null, 'INV-3 once: a purchase that the accounting system posts is not counted here');
select is(pg_temp.got('g2', '2026-10-06', '2026-10-09'), '10-09 materials 600.00 est 600.00', 'the answer holds only days of the period');
select is(pg_temp.got('g12', '2026-11-01', '2026-11-30'), '11-02 materials 210.00', 'a period that holds only the bill day still splits the bill over all its days');

-- ── stock ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.fuel('stock');
select pg_temp.project(k) from unnest(array['s1','s2','s3','s4','s5','s6','s7','s8']) k;
select pg_temp.buy('s1b', 's1', '[{"k":"a","q":10,"r":100,"s":"cement"}]'), pg_temp.receive('s1r', 's1b', '2026-10-05', '{"a":10}'), pg_temp.bill('s1i', 's1b', '2026-10-06', 1000), pg_temp.pay('s1b', '2026-10-07', 1000);
select pg_temp.stock('s1in', 'receive', null, '2026-10-05', '{"cement":1000}', 's1b');
select is(pg_temp.got('s1'), null, 'REQ-20 goods received into stock cost the project nothing');
select pg_temp.stock('s1out', 'issue', 's1', '2026-10-09', '{"cement":-400}'), pg_temp.stock('s1back', 'return', 's1', '2026-10-10', '{"cement":100}');
select is(pg_temp.got('s1'), '10-09 materials 400.00; 10-10 materials -100.00', 'INV-3 once: goods received into stock cost nothing on receipt, and their issue does');
update stock_documents set status = 'Cancelled', posted_at = null, posted_by = null, cancelled_at = now(), cancelled_by = pg_temp.u('boss') where id = pg_temp.u('s1in');
select is(pg_temp.got('s1'), '10-05 materials 1000.00; 10-09 materials 400.00; 10-10 materials -100.00', 'INV-3 marked: when the stock receipt is cancelled the purchase counts as direct goods again');
select pg_temp.stock('s2out', 'issue', 's2', '2026-10-09', '{"cement":-400,"diesel":-250}');
select is(pg_temp.got('s2'), '10-09 materials 400.00', 'INV-3 once: an issue of a fuel item is never a material');
-- the same predicate as the work order cost figures, for an organisation without a ledger and with an early start date
insert into stock_issue_cost_settings (org_id, effective_on, updated_by) values (pg_temp.u('org'), '2026-01-01', pg_temp.u('boss'));
insert into work_orders (id, org_id, project_id, title, currency, tax_treatment, tax_amount) values (pg_temp.u('swo'), pg_temp.u('org'), pg_temp.u('s3'), 'WO', 'IDR', 'exclusive', 0);
select pg_temp.stock('s3out', 'issue', 's3', '2026-10-09', '{"cement":-400}'), pg_temp.stock('s3count', 'count', null, '2026-10-11', '{"cement":-30}');
update stock_documents set work_order_id = pg_temp.u('swo') where id = pg_temp.u('s3count');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('boss'), 'role', 'authenticated')::text, true);
select is(pg_temp.got('s3'), (select string_agg(to_char(occurred_on, 'MM-DD') || ' materials ' || amount, '; ' order by occurred_on) from stock_issue_cost_lines_core_set(array[pg_temp.u('s3')])),
  'REQ-20 the stock cost is the one of the work order figures');
select is(pg_temp.got('s3'), '10-09 materials 400.00; 10-11 materials 30.00', 'REQ-20 an issue and a count of a work order both count');

-- ── fuel in a purchase ──────────────────────────────────────────────────────────────────────────────
select pg_temp.buy('s4b', 's4', '[{"k":"a","q":1,"r":100},{"k":"f","q":2,"r":100,"s":"diesel"}]'), pg_temp.receive('s4r', 's4b', '2026-10-05', '{"a":1,"f":2}'), pg_temp.bill('s4i', 's4b', '2026-11-02', 100);
select is(pg_temp.got('s4') || ' | ' || pg_temp.fuel_part('s4'), '10-05 materials 33.33 | 10-05 fuel 66.67', 'INV-3 once: the fuel of a mixed purchase is fuel, and the two parts add up to the bill');
select pg_temp.fuel('price');
select is(pg_temp.got('s4') || ' | ' || coalesce(pg_temp.fuel_part('s4'), 'none'), '10-05 materials 33.33 | none', 'REQ-24 under a price per litre the fuel of a mixed purchase is left out');
select pg_temp.buy('s5b', 's5', '[{"k":"f","q":2,"r":100,"s":"diesel"}]'), pg_temp.bill('s5i', 's5b', '2026-11-02', 200), pg_temp.pay('s5b', '2026-11-05', 200);
select is(pg_temp.got('s5'), null, 'INV-3 once: under a price per litre a fuel purchase adds nothing beside the litres');
select pg_temp.buy('s6b', 's6'), pg_temp.bill('s6i', 's6b', '2026-11-02', 200), pg_temp.pay('s6b', '2026-11-05', 200, 's6i'), pg_temp.cover('s6i', 'fuel', null, '2026-10-01', '2026-10-31');
select is(pg_temp.got('s6'), null, 'INV-3 once: a fuel bill with days is not direct goods');
select pg_temp.bill('s6j', 's6b', '2026-11-12', 90), pg_temp.pay('s6b', '2026-11-15', 90, 's6j');
select is(pg_temp.got('s6'), '11-15 fuel 0 missing 1', 'INV-3 marked: a second paid bill of that purchase without days');
select pg_temp.fuel('stock');
select is(pg_temp.got('s6'), '11-05 materials 200.00; 11-15 materials 90.00', 'INV-3 marked: under stock price a fuel cover does not take the purchase away');
select pg_temp.fuel('price'), pg_temp.void('s6i'), pg_temp.void('s6j');
select is(pg_temp.got('s6'), '11-05 materials 200.00; 11-15 materials 90.00', 'INV-3 marked: when the covered bill is voided the payments count again');
select pg_temp.fuel('stock');

-- ── rental bills ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.project(k) from unnest(array['r1','r2','r3','r4']) k;
select pg_temp.buy('r1b', 'r1', '[{"k":"a","q":1,"r":30000000}]', 'rental'), pg_temp.receive('r1r', 'r1b', '2026-10-31'), pg_temp.bill('r1i', 'r1b', '2026-11-02', 30000000);
select is(pg_temp.got('r1'), null, 'INV-3 once: a rental receipt is not goods, because the rental days carry the cost');
select is(pg_temp.notice('r1'), '1 rental, 0 without a day', 'REQ-26 the unpaid rental bill waits for its days');
select pg_temp.pay('r1b', '2026-11-10', 15000000), pg_temp.pay('r1b', '2026-11-12', 15000000);
select is(pg_temp.got('r1'), '11-10 machines_monthly 0 missing 1', 'INV-3 once: a paid rental bill without days is marked and never counted as goods');
select pg_temp.cover('r1i', 'machines_monthly', 'crane', '2026-10-01', '2026-10-31');
select is(pg_temp.got('r1'), null, 'REQ-26 with its days stated the rental bill needs no mark');
select is(pg_temp.notice('r1'), null, 'REQ-26 and no notice');
select pg_temp.buy('r2b', 'r2', kind => 'rental'), pg_temp.bill('r2i', 'r2b', '2026-11-02', 500), pg_temp.pay('r2b', '2026-11-10', 500);
insert into hourly_rental_checks (org_id, asset_id, period_from, period_to, result, created_by, invoice_id) values (pg_temp.u('org'), pg_temp.u('crane'), '2026-10-01', '2026-10-31', '{}', pg_temp.u('boss'), pg_temp.u('r2i'));
select is(pg_temp.got('r2'), null, 'REQ-26 a bill named in an hourly rental check has its days');
select pg_temp.buy('r3b', 'r3', kind => 'rental'), pg_temp.pay('r3b', '2026-10-02', 500);
select is(pg_temp.got('r3'), '10-02 machines_monthly 0 missing 1', 'INV-3 marked: a rental payment without any bill');
select pg_temp.buy('r4b', 'r4'), pg_temp.bill('r4i', 'r4b', '2026-11-02', 500), pg_temp.pay('r4b', '2026-11-10', 500), pg_temp.cover('r4i', 'machines_day_hour', 'crane', '2026-10-01', '2026-10-02');
select is(pg_temp.got('r4'), null, 'INV-3 once: a bill with machine days is not goods, whatever the purchase type');

-- ── subcontractors ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.project(k) from unnest(array['c1','c2','c3','c4','c5','c6','c7','c8']) k;
insert into companies (id, org_id, name, type) values (pg_temp.u('vendor'), pg_temp.u('org'), 'Made-up Vendor', 'Vendor');
insert into crews (id, org_id, code, name, kind, vendor_company_id) values
  (pg_temp.u('vcrew'), pg_temp.u('org'), 'DP-V', 'Vendor crew', 'vendor', pg_temp.u('vendor')), (pg_temp.u('ocrew'), pg_temp.u('org'), 'DP-O', 'Own crew', 'own', null);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  (pg_temp.u('pipe'), pg_temp.u('org'), pg_temp.u('c1'), 'P', 'Pipe', 'm', 100, 1), (pg_temp.u('weld'), pg_temp.u('org'), pg_temp.u('c1'), 'W', 'Weld', 'ea', 100, 1);
insert into subcontractor_rate_lines (org_id, vendor_company_id, boq_item_id, unit, rate, currency, effective_from, effective_to, version) values
  (pg_temp.u('org'), pg_temp.u('vendor'), pg_temp.u('pipe'), 'm', 25, 'IDR', '2026-10-01', '2026-10-31', 1), (pg_temp.u('org'), pg_temp.u('vendor'), pg_temp.u('pipe'), 'm', 30, 'IDR', '2026-11-01', null, 2);
create function pg_temp.wo(k text, prj text) returns void language sql as $$
  insert into work_orders (id, org_id, project_id, title, currency, tax_treatment, tax_amount) values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(prj), k, 'IDR', 'exclusive', 0);
  insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values (pg_temp.u(k || 'pipe'), pg_temp.u('org'), pg_temp.u(k), pg_temp.u('pipe'), 100), (pg_temp.u(k || 'weld'), pg_temp.u('org'), pg_temp.u(k), pg_temp.u('weld'), 100) $$;
create function pg_temp.report(k text, wo text, day date, item text, q numeric, st text default 'validated', crew text default 'vcrew', unit text default 'm', over text default null, head text default null) returns void language sql as $$
  insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, supersedes_id, correction_reason, crew_id, validated_by, validated_at, entered_by_ids)
  select pg_temp.u(k), w.org_id, w.project_id, w.id, day, pg_temp.u('boss'), st, pg_temp.u(over), case when over is not null then 'made up' end, pg_temp.u(head),
         case when st = 'validated' then pg_temp.u('boss2') end, case when st = 'validated' then now() end, array[pg_temp.u('boss')] from work_orders w where w.id = pg_temp.u(wo);
  insert into dsr_progress_lines (org_id, report_id, work_order_id, position, work_order_line_id, quantity, unit, crew_id) values (pg_temp.u('org'), pg_temp.u(k), pg_temp.u(wo), 1, pg_temp.u(wo || item), q, unit, pg_temp.u(crew)) $$;
create function pg_temp.cert(k text, buy text, wo text, m date, claims jsonb default '[]') returns void language sql as $$
  insert into subcontract_certificates (id, org_id, procurement_id, po_id, project_id, work_order_id, vendor_company_id, currency, period_start, period_end, status, gross, backcharge_total, net, prepared_by, invoice_id)
  select pg_temp.u(k), w.org_id, pg_temp.u(buy), pg_temp.u(k || 'po'), w.project_id, w.id, pg_temp.u('vendor'), 'IDR', m, (m + interval '1 month - 1 day')::date, 'billed', 0, 0, 0, pg_temp.u('boss'), pg_temp.u(k || 'i') from work_orders w where w.id = pg_temp.u(wo);
  insert into subcontract_certificate_claims (org_id, certificate_id, work_order_id, work_date, work_order_line_id, crew_id, boq_item_id, quantity)
  select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(wo), e::date, pg_temp.u(wo || 'pipe'), pg_temp.u('vcrew'), pg_temp.u('pipe'), 1 from jsonb_array_elements_text(claims) e $$;
select pg_temp.wo(k || 'w', k) from unnest(array['c1','c2','c3','c4','c5','c6','c7','c8']) k;

select pg_temp.report('c1a', 'c1w', '2026-10-14', 'pipe', 40), pg_temp.report('c1b', 'c1w', '2026-10-15', 'pipe', 20), pg_temp.report('c1n', 'c1w', '2026-11-03', 'pipe', 1),
       pg_temp.report('c1o', 'c1w', '2026-10-16', 'pipe', 99, crew => 'ocrew'), pg_temp.report('c1d', 'c1w', '2026-10-17', 'pipe', 99, 'draft');
select is(pg_temp.got('c1'), '10-14 subcontractors 1000.00 est 1000.00; 10-15 subcontractors 500.00 est 500.00; 11-03 subcontractors 30.00 est 30.00',
  'REQ-21 validated quantity times the rate of the work date, for vendor crews only, as an estimate');
select pg_temp.buy('c1p', 'c1', kind => 'sub'), pg_temp.cert('c1c', 'c1p', 'c1w', '2026-10-01', '["2026-10-14","2026-10-15"]'), pg_temp.bill('c1ci', 'c1p', '2026-11-20', 1200.01, tax => 132, cert => 'c1c'), pg_temp.pay('c1p', '2026-11-25', 1332.01, 'c1ci');
select is(pg_temp.got('c1'), '10-14 subcontractors 800.01; 10-15 subcontractors 400.00; 11-03 subcontractors 30.00 est 30.00',
  'UJ-4 the bill replaces the estimate on its days in proportion, and its payment adds nothing');
select is(pg_temp.got('c1', '2026-10-15', '2026-10-15'), '10-15 subcontractors 400.00', 'a period that holds one day of the bill shows the same amount');
select pg_temp.void('c1ci');
select is(pg_temp.got('c1', '2026-10-01', '2026-10-31'), '10-14 subcontractors 1000.00 est 1000.00; 10-15 subcontractors 500.00 est 500.00', 'REQ-26 a voided certificate bill gives the estimate back');
select pg_temp.report('c2a', 'c2w', '2026-10-14', 'pipe', 40), pg_temp.wo('c2x', 'c2'), pg_temp.report('c2b', 'c2x', '2026-10-14', 'pipe', 8), pg_temp.report('c2d', 'c2w', '2026-10-15', 'pipe', 4), pg_temp.buy('c2p', 'c2', kind => 'sub'),
       pg_temp.cert('c2c', 'c2p', 'c2w', '2026-10-01', '["2026-10-14"]'), pg_temp.bill('c2ci', 'c2p', '2026-11-20', 900, cert => 'c2c');
select is(pg_temp.got('c2'), '10-14 subcontractors 1100.00 est 200.00; 10-15 subcontractors 100.00 est 100.00', 'REQ-26 a certificate bill replaces only the work that it certifies');
select pg_temp.report('c3a', 'c3w', '2026-10-14', 'pipe', 10), pg_temp.report('c3b', 'c3w', '2026-10-15', 'pipe', 30), pg_temp.buy('c3p', 'c3', kind => 'sub'), pg_temp.cert('c3c', 'c3p', 'c3w', '2026-10-01'), pg_temp.bill('c3ci', 'c3p', '2026-11-20', 800, cert => 'c3c');
select is(pg_temp.got('c3'), '10-14 subcontractors 200.00; 10-15 subcontractors 600.00', 'REQ-26 a certificate without listed work replaces the vendor work of its period');
select pg_temp.report('c4a', 'c4w', '2026-10-14', 'weld', 4, unit => 'ea'), pg_temp.report('c4b', 'c4w', '2026-10-15', 'pipe', 4, unit => 'ea');
select is(pg_temp.got('c4'), '10-14 subcontractors 0 missing 1; 10-15 subcontractors 0 missing 1', 'REQ-40 marked: work without a vendor rate, and work in another unit than its rate');
select pg_temp.report('c4c', 'c4w', '2026-10-16', 'weld', 4, 'submitted', unit => 'ea');
select is(pg_temp.got('c4', '2026-10-16', '2026-10-16'), '10-16 subcontractors 0 missing 1', 'REQ-40 marked: work that waits without a vendor rate');
select pg_temp.report('c5a', 'c5w', '2026-10-14', 'pipe', 40, 'submitted');
select is(pg_temp.got('c5'), '10-14 subcontractors 0 waits 1000.00', 'REQ-34 work that waits for approval is outside the amount');
update daily_site_reports set status = 'validated', validated_by = pg_temp.u('boss2'), validated_at = now() where id = pg_temp.u('c5a');
select pg_temp.report('c5b', 'c5w', '2026-10-14', 'pipe', 44, 'submitted', over => 'c5a');
select is(pg_temp.got('c5'), '10-14 subcontractors 1000.00 est 1000.00', 'REQ-21 a correction that waits adds nothing beside the validated report');
update daily_site_reports set status = 'validated', validated_by = pg_temp.u('boss2'), validated_at = now() where id = pg_temp.u('c5b');
update daily_site_reports set superseded_at = now() where id = pg_temp.u('c5a');
select is(pg_temp.got('c5'), '10-14 subcontractors 1100.00 est 1100.00', 'INV-3 once: a validated correction replaces the earlier report');
select pg_temp.report('c5h', 'c5w', '2026-10-20', 'pipe', 2, crew => null, head => 'vcrew');
select is(pg_temp.got('c5', '2026-10-20', '2026-10-20'), '10-20 subcontractors 50.00 est 50.00', 'INV-3 marked: a line without a crew belongs to the crew of its report');
select pg_temp.buy('c6p', 'c6', kind => 'sub'), pg_temp.cert('c6c', 'c6p', 'c6w', '2026-10-01'), pg_temp.bill('c6ci', 'c6p', '2026-11-20', 500, tax => 55, cert => 'c6c');
select is(pg_temp.notice('c6'), '0 rental, 1 without a day', 'REQ-26 an unpaid certificate bill without work has no day yet');
select pg_temp.pay('c6p', '2026-11-25', 555);
select is(pg_temp.got('c6') || ' | ' || coalesce(pg_temp.notice('c6'), 'no notice'), '11-25 subcontractors 500.00 | no notice', 'REQ-26 a certificate bill without validated work counts on its payment day, before tax');
select pg_temp.buy('c7p', 'c7', kind => 'sub'), pg_temp.bill('c7i', 'c7p', '2026-11-20', 500), pg_temp.pay('c7p', '2026-11-25', 500);
select is(pg_temp.got('c7'), '11-25 subcontractors 500.00', 'INV-3 marked: a subcontract bill without a certificate and without work counts on its payment day');
select pg_temp.report('c7a', 'c7w', '2026-10-14', 'pipe', 40);
select is(pg_temp.got('c7'), '10-14 subcontractors 1000.00 est 1000.00; 11-25 subcontractors 0 missing 1', 'INV-3 once: beside validated work of the vendor that bill is marked and adds no second amount');

select pg_temp.buy('c8p', 'c8', kind => 'sub'), pg_temp.pay('c8p', '2026-10-02', 500);
select is(pg_temp.got('c8'), '10-02 subcontractors 0 missing 1', 'INV-3 marked: a subcontract paid without a bill and without work');

-- ── expenses and advances ───────────────────────────────────────────────────────────────────────────
select pg_temp.project(k) from unnest(array['e1','e2','k1']) k;
create function pg_temp.claim(k text, prj text, kind text, st text, lines jsonb, cur text default 'IDR', adv text default null, applied numeric default 0, back numeric default 0, total numeric default null) returns void language sql as $$
  insert into expense_claims (id, org_id, title, kind, claimant_id, project_id, currency, amount, status, advance_id, advance_applied, returned_amount, approved_at)
  values (pg_temp.u(k), pg_temp.u('org'), k, kind::expense_kind, pg_temp.u('boss'), pg_temp.u(prj), cur, coalesce(total, (select sum(value::numeric) from jsonb_each_text(lines))), st::expense_claim_status, pg_temp.u(adv), applied, back, '2026-10-30 20:00+00');
  insert into expense_claim_lines (org_id, claim_id, expense_date, expense_type, description, amount) select pg_temp.u('org'), pg_temp.u(k), e.key::date, 'Other', 'made up', e.value::numeric from jsonb_each_text(lines) e $$;
select pg_temp.claim('e1adv', 'e1', 'advance', 'Paid', '{}', back => 100, total => 1000);
select is(pg_temp.got('e1'), null, 'REQ-23 the handover of an advance is not a cost');
select pg_temp.claim('e1a', 'e1', 'claim', 'Paid', '{"2026-10-05":300,"2026-10-06":400.55}', adv => 'e1adv', applied => 700.55), pg_temp.claim('e1b', 'e1', 'claim', 'Approved', '{"2026-10-06":50}'),
       pg_temp.claim('e1c', 'e1', 'claim', 'Submitted', '{"2026-10-07":60}'), pg_temp.claim('e1d', 'e1', 'claim', 'Rejected', '{"2026-10-08":70}'), pg_temp.claim('e1e', 'e1', 'claim', 'Approved', '{"2026-10-09":80}', 'USD');
select is(pg_temp.got('e1'), '10-05 expenses 300.00; 10-06 expenses 450.55; 10-07 expenses 0 waits 60.00; 10-09 expenses 0 foreign 1 {"USD": 80.00}',
  'REQ-23 an advance is never a cost, and the claim that spends it counts once');
select pg_temp.claim('e2a', 'e2', 'claim', 'Paid', '{"2026-10-05":300}', total => 500);
select is(pg_temp.got('e2'), '10-05 expenses 300.00; 10-31 expenses 0 missing 1', 'INV-3 marked: a claim whose lines do not add up to its amount');
select is((select string_agg(currency || ' ' || advance_count || ' ' || outstanding, ', ') from dp_unsettled_advances(pg_temp.u('org'), pg_temp.u('e1'))), 'IDR 1 199.45', 'REQ-39 the unsettled advance: paid, minus what claims used, minus what came back');
select is((select outstanding from dp_unsettled_advances(pg_temp.u('org'), pg_temp.u('e1'))), (select sum(outstanding) from get_expense_advance_aging() where project_id = pg_temp.u('e1')),
  'REQ-39 the same figure as the list of advances by age');
select pg_temp.claim('e2adv', 'e2', 'advance', 'Paid', '{}', back => 1000, total => 1000), pg_temp.claim('e2app', 'e2', 'advance', 'Approved', '{}', total => 1000);
select is((select count(*)::int from dp_unsettled_advances(pg_temp.u('org'), pg_temp.u('e2'))), 0, 'REQ-39 a settled advance and an advance that is not paid are not in the figure');
-- Known limit: a claim line that names no purchase counts beside that purchase. A line that names it counts once (3280).
select pg_temp.buy('k1b', 'k1'), pg_temp.pay('k1b', '2026-10-05', 2000), pg_temp.claim('k1c', 'k1', 'claim', 'Paid', '{"2026-10-05":2000}');
select is(pg_temp.got('k1'), '10-05 expenses 2000.00; 10-05 materials 2000.00', 'known limit: one cost entered as a purchase and as an expense counts twice');

-- ── no cost in two groups, and nothing of another organisation ──────────────────────────────────────
-- One project holds one of each: goods with a bill (900), goods into stock (700, of which 300 is issued), a mixed fuel purchase (300), subcontract
-- work with a bill (450), an unreceived paid purchase (120), a claim (80), and a rental bill (5000) that the machine groups carry.
select pg_temp.project('all');
select pg_temp.buy('a1', 'all', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('a1r', 'a1', '2026-10-05', '{"a":10}'), pg_temp.bill('a1i', 'a1', '2026-11-01', 900, tax => 99), pg_temp.pay('a1', '2026-11-02', 999),
       pg_temp.buy('a2', 'all', '[{"k":"a","q":7,"r":100}]'), pg_temp.receive('a2r', 'a2', '2026-10-05', '{"a":7}'), pg_temp.pay('a2', '2026-11-02', 700), pg_temp.stock('a2in', 'receive', null, '2026-10-05', '{"cement":700}', 'a2'), pg_temp.stock('a2out', 'issue', 'all', '2026-10-06', '{"cement":-300}'),
       pg_temp.buy('a3', 'all', '[{"k":"a","q":1,"r":100},{"k":"f","q":2,"r":100,"s":"diesel"}]'), pg_temp.receive('a3r', 'a3', '2026-10-07', '{"a":1,"f":2}'), pg_temp.pay('a3', '2026-10-08', 300),
       pg_temp.wo('allw', 'all'), pg_temp.report('allr', 'allw', '2026-10-09', 'pipe', 20), pg_temp.buy('a4', 'all', kind => 'sub'), pg_temp.cert('a4c', 'a4', 'allw', '2026-10-01', '["2026-10-09"]'), pg_temp.bill('a4ci', 'a4', '2026-11-01', 450, cert => 'a4c'), pg_temp.pay('a4', '2026-11-02', 450),
       pg_temp.buy('a5', 'all'), pg_temp.pay('a5', '2026-10-10', 120), pg_temp.claim('a6', 'all', 'claim', 'Paid', '{"2026-10-11":80}'),
       pg_temp.buy('a7', 'all', kind => 'rental'), pg_temp.bill('a7i', 'a7', '2026-11-01', 5000), pg_temp.pay('a7', '2026-11-02', 5000), pg_temp.cover('a7i', 'machines_monthly', 'crane', '2026-10-01', '2026-10-31');
select is(pg_temp.got('all') || ' | ' || pg_temp.fuel_part('all'),
  '10-05 materials 900.00; 10-06 materials 300.00; 10-07 materials 100.00 est 100.00; 10-09 subcontractors 450.00; 10-10 materials 120.00; 10-11 expenses 80.00 | 10-07 fuel 200.00 est 200.00',
  'INV-3 no cost stands in two groups: each record gives its amount one time');
select is((select sum(amount) from (select amount from dp_cost_materials(pg_temp.u('org'), array[pg_temp.u('all')], '2026-01-01', '2026-12-31') union all select amount from dp_cost_subcontract(pg_temp.u('org'), array[pg_temp.u('all')], '2026-01-01', '2026-12-31')
             union all select amount from dp_cost_expenses(pg_temp.u('org'), array[pg_temp.u('all')], '2026-01-01', '2026-12-31')
             union all select amount from dp_direct_goods(pg_temp.u('org'), array[pg_temp.u('all')], '2026-01-01', '2026-12-31') where group_key = 'fuel') q), 900 + 300 + 300 + 450 + 120 + 80.00,
  'INV-3 the groups add up to the sum of the records');
select is((select count(*)::int from (select 1 from dp_cost_materials(pg_temp.u('org2'), array[pg_temp.u('all')], '2026-10-01', '2026-12-31') union all select 1 from dp_cost_subcontract(pg_temp.u('org2'), array[pg_temp.u('all')], '2026-10-01', '2026-12-31')
             union all select 1 from dp_cost_expenses(pg_temp.u('org2'), array[pg_temp.u('all')], '2026-10-01', '2026-12-31') union all select 1 from dp_waiting_bills(pg_temp.u('org2'), array[pg_temp.u('r3'), pg_temp.u('all')], '2026-10-01', '2026-12-31')
             union all select 1 from dp_unsettled_advances(pg_temp.u('org2'), pg_temp.u('e1'))) q), 0, 'INV-2 another organisation reads nothing of these projects');

select pg_temp.project(k) from unnest(array['n1','n2','n3']) k;
select pg_temp.buy('n1b', 'n1'), pg_temp.bill('n1i', 'n1b', '2026-11-02', 500), pg_temp.buy('n1s', 'n1'), pg_temp.bill('n1j', 'n1s', '2026-11-02', 500), pg_temp.stock('n1in', 'receive', null, '2026-10-05', '{"cement":500}', 'n1s'),
       pg_temp.buy('n1r', 'n1', '[{"k":"a","q":1,"r":1}]'), pg_temp.receive('n1rr', 'n1r', '2026-10-05', '{"a":1}'), pg_temp.bill('n1k', 'n1r', '2026-11-02', 500);
select is(pg_temp.notice('n1'), '0 rental, 1 without a day', 'REQ-26 a bill without a receipt and a payment is in the notice, and a received or stocked purchase is not');
select is(has_function_privilege('authenticated', 'public.dp_cost_subcontract(uuid, uuid[], date, date)', 'execute') or has_function_privilege('authenticated', 'public.dp_cost_materials(uuid, uuid[], date, date)', 'execute')
       or has_function_privilege('authenticated', 'public.dp_cost_expenses(uuid, uuid[], date, date)', 'execute') or has_function_privilege('authenticated', 'public.dp_direct_goods(uuid, uuid[], date, date, boolean)', 'execute')
       or has_function_privilege('authenticated', 'public.dp_goods_purchases(uuid, uuid[], uuid[])', 'execute') or has_function_privilege('authenticated', 'public.dp_vendor_lines(uuid, uuid[], date, date, uuid[], uuid[])', 'execute') or has_function_privilege('authenticated', 'public.dp_certificate_work(uuid, uuid[])', 'execute'), false, 'INV-2 no client calls an internal function');
select is(pg_temp.got('all', '2026-10-05', '2026-10-05'), '10-05 materials 900.00', 'the day read and the month read show one figure');

select is((select string_agg(pg_temp.show(m), '; ' order by m.work_date, m.amount) from dp_cost_materials(pg_temp.u('org'), array[pg_temp.u('g2'), pg_temp.u('g11')], '2026-10-01', '2026-10-31') m),
  '10-05 materials 600.00 est 600.00; 10-05 materials 1000.00 est 400.00; 10-09 materials 600.00 est 600.00', 'several projects in one call keep their own amounts');

select * from finish();
rollback;
