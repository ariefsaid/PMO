-- 3280_claim_line_purchase.test.sql — a line of an expense claim names the purchase that it paid, and daily profit counts that spending once.
-- Migrations under test: 3280 (the link and its guards), 3289 (dp_goods_cost), 3290 (dp_lines_paid_by_purchase, and dp_cost_expenses leaves such lines out)
-- and 3296 (the opened day shows such a line without an amount).
-- MUTATION NOTES (break the rule in the migration; the named assertion must go red; restore):
--   mut:clp_read ............. 'a claimant whose prices are hidden names a purchase that they can read'
--   mut:clp_project .......... 'a purchase of another project is refused in words'
--   mut:clp_claim_project .... 'the project of the claim stays while a line names a purchase'
--   mut:clp_purchase_project . 'the project of the purchase stays while a claim names it'
--   mut:dp_line_project ...... 'a purchase that is on another project takes no cost from the project of the claim'
--   mut:clp_replay ........... 'a retry that names another purchase is a conflict'
--   mut:dp_line_linked ....... 'linked: the purchase gives the amount and the line adds nothing'
--   mut:dp_line_goods ........ 'goods that came without a price have no known cost, so the line counts'
--   mut:dp_line_currency ..... 'a subcontract bill in another currency has no counted cost, so the line counts'
--   mut:dp_line_stock ........ 'goods in stock: the posted stock receipt carries the purchase'
--   mut:dp_line_litres ....... 'fuel under a price per litre: the bill alone carries a purchase of fuel items'
--   mut:dp_line_rental_place . 'a rental: a machine that no project carries gives no counted cost'
--   mut:dp_line_bill_day ..... 'a subcontract bill that is paid tomorrow is no cost yet, so the line counts'
--   mut:dp_line_work ......... 'a subcontract with work and without a bill: the work carries the purchase, so the line adds nothing'
--   mut:dp_line_beside_work .. 'a paid bill beside work without a rate has no counted cost, so the line counts'
--   mut:dp_line_shown ........ 'the opened day shows the line as counted with its purchase, without an amount'
begin;
create extension if not exists pgtap;
select plan(114);

-- ── fixture ─────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('clp3280-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values
  (pg_temp.u('org'), 'CLP Org', 'IDR', 'Asia/Jakarta'), (pg_temp.u('org2'), 'CLP Other', 'IDR', 'Asia/Jakarta');
insert into org_plans (org_id, plan_id) values (pg_temp.u('org'), 'enterprise'), (pg_temp.u('org2'), 'enterprise');
insert into auth.users (id, email) select pg_temp.u(k), 'clp3280-' || k || '@example.com' from unnest(array['boss','eng','eng2','other']) k;
insert into profiles (id, org_id, full_name, email, role, status) values
  (pg_temp.u('boss'), pg_temp.u('org'), 'Made-up Admin', 'clp3280-boss@example.com', 'Admin', 'active'),
  (pg_temp.u('eng'), pg_temp.u('org'), 'Made-up Claimant', 'clp3280-eng@example.com', 'Engineer', 'active'),
  (pg_temp.u('eng2'), pg_temp.u('org'), 'Made-up Colleague', 'clp3280-eng2@example.com', 'Engineer', 'active'),
  (pg_temp.u('other'), pg_temp.u('org2'), 'Made-up Stranger', 'clp3280-other@example.com', 'Engineer', 'active');
insert into companies (id, org_id, name, type) values (pg_temp.u('vendor'), pg_temp.u('org'), 'Made-up Vendor', 'Vendor');
insert into purchase_types (id, org_id, name, is_rental) values (pg_temp.u('rental'), pg_temp.u('org'), 'CLP rental', true);
insert into stock_items (id, org_id, code, name, unit_id) values
  (pg_temp.u('diesel'), pg_temp.u('org'), 'CLP-F', 'Diesel', pg_temp.u('unit')), (pg_temp.u('cement'), pg_temp.u('org'), 'CLP-C', 'Cement', pg_temp.u('unit'));
insert into equipment_assets (id, org_id, code, name, ownership) values
  (pg_temp.u('crane'), pg_temp.u('org'), 'CLP-M', 'Crane', 'rented'), (pg_temp.u('idle'), pg_temp.u('org'), 'CLP-I', 'Idle crane', 'rented');
insert into fuel_prices (org_id, starts_on, price_per_litre, currency) values (pg_temp.u('org'), '2026-09-01', 10, 'IDR');
insert into crews (id, org_id, code, name, kind, vendor_company_id) values (pg_temp.u('vcrew'), pg_temp.u('org'), 'CLP-V', 'Vendor crew', 'vendor', pg_temp.u('vendor'));
insert into subcontractor_rate_lines (org_id, vendor_company_id, boq_item_id, unit, rate, currency, effective_from, effective_to, version) values
  (pg_temp.u('org'), pg_temp.u('vendor'), pg_temp.u('pipe'), 'm', 25, 'IDR', '2026-10-01', null, 1);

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
create function pg_temp.stock(k text, kind text, prj text, day date, lines jsonb, buy text default null, wh text default 'wh') returns void language sql as $$
  insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, procurement_id, occurred_on, created_by, posted_by, posted_at)
  values (pg_temp.u(k), pg_temp.u('org'), k, kind, 'Posted', pg_temp.u(wh), pg_temp.u(prj), pg_temp.u(buy), day, pg_temp.u('boss'), pg_temp.u('boss'), now());
  insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, project_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
  select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(k || e.key), pg_temp.u(e.key), pg_temp.u(wh), pg_temp.u(prj), kind, sign(e.value::numeric), e.value::numeric, 0, 0, day, pg_temp.u('boss')
    from jsonb_each_text(lines) e $$;
create function pg_temp.cover(bill text, grp text, asset text, f date, t date) returns void language sql as $$
  insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values (pg_temp.u('org'), pg_temp.u(bill), grp, pg_temp.u(asset), f, t) $$;
create function pg_temp.fuel(method text) returns void language sql as $$
  insert into daily_profit_settings (org_id, fuel_method, fuel_item_ids) values (pg_temp.u('org'), method, array[pg_temp.u('diesel')])
  on conflict (org_id) do update set fuel_method = excluded.fuel_method $$;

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

create function pg_temp.use(asset text, prj text, day date, litres numeric default null) returns void language sql as $$
  insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, fuel_litres, status, author_id, approver_id, approved_at)
  values (pg_temp.u('org'), pg_temp.u(asset), pg_temp.u(prj), day, 8, 'hours', litres, 'Approved', pg_temp.u('eng'), pg_temp.u('boss'), now()) $$;
-- one claim with one line of 1,000 that names a purchase. buy null: a line without one
create function pg_temp.claim(k text, prj text, buy text, st text default 'Approved', amount numeric default 1000, adv text default null, cur text default 'IDR', day date default '2026-10-12') returns void language sql as $$
  insert into expense_claims (id, org_id, title, kind, claimant_id, project_id, currency, amount, status, advance_id, advance_applied, approved_at)
  values (pg_temp.u(k), pg_temp.u('org'), k, 'claim', pg_temp.u('eng'), pg_temp.u(prj), cur, amount, st::expense_claim_status, pg_temp.u(adv), 0, '2026-10-30 20:00+00');
  insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount, procurement_id)
  values (pg_temp.u(k || 'line'), pg_temp.u('org'), pg_temp.u(k), day, 'Other', 'made up', amount, pg_temp.u(buy)) $$;
-- all cost groups of one project: "group amount", then what waits. Days are left out, because the line and the purchase have their own
create function pg_temp.got(prj text, f date default '2026-09-01', t date default null) returns text language sql as $$
  select string_agg(q.g || ' ' || trim_scale(q.a) || case when q.w <> 0 then ' waits ' || trim_scale(q.w) else '' end, '; ' order by q.g) from (
    select x.group_key as g, round(sum(x.amount), 2) as a, round(sum(x.pending_amount), 2) as w from (
      select * from dp_cost_materials(pg_temp.u('org'), array[pg_temp.u(prj)], f, coalesce(t, org_today(pg_temp.u('org'))))
      union all select * from dp_cost_machines(pg_temp.u('org'), array[pg_temp.u(prj)], f, coalesce(t, org_today(pg_temp.u('org'))))
      union all select * from dp_cost_fuel(pg_temp.u('org'), array[pg_temp.u(prj)], f, coalesce(t, org_today(pg_temp.u('org'))))
      union all select * from dp_cost_subcontract(pg_temp.u('org'), array[pg_temp.u(prj)], f, coalesce(t, org_today(pg_temp.u('org'))))
      union all select * from dp_cost_expenses(pg_temp.u('org'), array[pg_temp.u(prj)], f, coalesce(t, org_today(pg_temp.u('org'))))) x
     group by 1) q where q.a <> 0 or q.w <> 0 $$;
create function pg_temp.tomorrow() returns date language sql as $$ select org_today(pg_temp.u('org')) + 1 $$;

-- ── who may name a purchase, and which one ──────────────────────────────────────────────────────────
select pg_temp.project('w1'), pg_temp.project('w2'), pg_temp.project('x1', org => 'org2');
select pg_temp.buy('mine', 'w1'), pg_temp.buy('mine2', 'w1'), pg_temp.buy('elsewhere', 'w2'), pg_temp.buy('hers', 'w1'), pg_temp.buy('foreign', 'x1', org => 'org2');
update procurements set requested_by_id = pg_temp.u(case when id = pg_temp.u('hers') then 'eng2' when id = pg_temp.u('foreign') then 'other' else 'eng' end), status = 'Draft'
 where id in (select pg_temp.u(k) from unnest(array['mine','mine2','elsewhere','hers','foreign']) k);
insert into expense_claims (id, org_id, title, kind, claimant_id, project_id, currency, status) values
  (pg_temp.u('draft'), pg_temp.u('org'), 'Draft claim', 'claim', pg_temp.u('eng'), pg_temp.u('w1'), 'IDR', 'Draft'),
  (pg_temp.u('loose'), pg_temp.u('org'), 'Claim without a project', 'claim', pg_temp.u('eng'), null, 'IDR', 'Draft'),
  (pg_temp.u('sent'), pg_temp.u('org'), 'Waiting claim', 'claim', pg_temp.u('eng'), pg_temp.u('w1'), 'IDR', 'Submitted');
insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount) values
  (pg_temp.u('sentline'), pg_temp.u('org'), pg_temp.u('sent'), '2026-10-12', 'Other', 'made up', 10);
set local session_replication_role = origin;

create function pg_temp.line(k text, claim text, buy text) returns text language sql as $$
  select format('insert into expense_claim_lines (id, claim_id, expense_date, expense_type, description, amount, procurement_id) values (%L, %L, %L, %L, %L, 50, %L)',
    pg_temp.u(k), pg_temp.u(claim), '2026-10-12', 'Other', 'made up', pg_temp.u(buy)) $$;
create function pg_temp.capture(claim text, line text, buy jsonb) returns uuid language sql as $$
  select create_expense_capture(pg_temp.u(claim), pg_temp.u(line), jsonb_build_object('title', 'Captured', 'projectId', pg_temp.u('w1')),
    '{"expenseDate":"2026-10-12","expenseType":"Other","description":"made up","amount":50}'::jsonb || buy) $$;
create function pg_temp.as_user(k text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true) $$;

select pg_temp.as_user('eng');
set local role authenticated;
select lives_ok(pg_temp.line('l0', 'draft', null), 'a line without a purchase is saved as before');
select lives_ok(pg_temp.line('l1', 'draft', 'mine'), 'the claimant names a purchase of the project of the claim');
select is((select procurement_id from expense_claim_lines where id = pg_temp.u('l1')), pg_temp.u('mine'), 'the line keeps the purchase that it names');
select throws_like(pg_temp.line('l2', 'draft', 'elsewhere'), 'EXPL_PURCHASE_PROJECT: %', 'a purchase of another project is refused in words');
select throws_like(pg_temp.line('l2', 'draft', 'foreign'), 'EXPL_PURCHASE_NOT_FOUND: %', 'a purchase of another organisation is refused as not found');
select throws_like(pg_temp.line('l2', 'draft', 'hers'), 'EXPL_PURCHASE_NOT_FOUND: %', 'a purchase that the claimant cannot read is refused as not found');
select throws_like(pg_temp.line('l2', 'draft', 'nothing'), 'EXPL_PURCHASE_NOT_FOUND: %', 'a purchase that does not exist is refused with the same words');
select throws_like(pg_temp.line('l2', 'loose', 'mine'), 'EXPL_PURCHASE_PROJECT: %', 'a claim without a project names no purchase');
select throws_like(format('update expense_claim_lines set procurement_id = %L where id = %L', pg_temp.u('elsewhere'), pg_temp.u('l0')), 'EXPL_PURCHASE_PROJECT: %', 'an edit of the line follows the same rule');
select lives_ok(format('update expense_claim_lines set procurement_id = %L where id = %L', pg_temp.u('mine2'), pg_temp.u('l0')), 'an edit of the line names a purchase');
select lives_ok(format('update expense_claim_lines set procurement_id = null where id = %L', pg_temp.u('l0')), 'an edit of the line takes the purchase away');
select throws_ok(pg_temp.line('l3', 'sent', 'mine'), '42501', null, 'a claim that waits for approval takes no new link');
with w as (update expense_claim_lines set procurement_id = pg_temp.u('mine') where id = pg_temp.u('sentline') returning 1) select is((select count(*)::int from w), 0, 'a line of a waiting claim is frozen, the link included');

-- the project of the claim
select throws_like(format('update expense_claims set project_id = %L where id = %L', pg_temp.u('w2'), pg_temp.u('draft')), 'EXPL_CLAIM_PROJECT: %', 'the project of the claim stays while a line names a purchase');
select lives_ok(format('update expense_claims set title = %L, project_id = project_id where id = %L', 'New title', pg_temp.u('draft')), 'any other change of the claim is saved');
select is((select procurement_id from expense_claim_lines where id = pg_temp.u('l1')), pg_temp.u('mine'), 'the refused change left the link in place');
reset role;
select throws_like(format('update procurements set project_id = %L where id = %L', pg_temp.u('w2'), pg_temp.u('mine')), 'EXPL_PURCHASE_MOVE: %', 'the project of the purchase stays while a claim names it');
select lives_ok(format('update procurements set title = %L, project_id = project_id where id = %L', 'New title', pg_temp.u('mine')), 'any other change of the purchase is saved');
set local role authenticated;
update expense_claim_lines set procurement_id = null where id = pg_temp.u('l1');
select lives_ok(format('update expense_claims set project_id = %L where id = %L', pg_temp.u('w2'), pg_temp.u('draft')), 'without a link the project changes');

-- the capture function
select is(pg_temp.capture('cap1', 'cap1l', '{}'), pg_temp.u('cap1'), 'a capture without the key is saved as before');
select is(pg_temp.capture('cap1', 'cap1l', '{"procurementId":null}'), pg_temp.u('cap1'), 'a retry with an empty purchase is the same capture');
select is(pg_temp.capture('cap2', 'cap2l', jsonb_build_object('procurementId', pg_temp.u('mine'))), pg_temp.u('cap2'), 'a capture names a purchase');
select is((select procurement_id from expense_claim_lines where id = pg_temp.u('cap2l')), pg_temp.u('mine'), 'the first line of the capture keeps it');
select is(pg_temp.capture('cap2', 'cap2l', jsonb_build_object('procurementId', pg_temp.u('mine'))), pg_temp.u('cap2'), 'a retry of the same capture gives the same claim');
select throws_ok(format('select pg_temp.capture(%L, %L, %L)', 'cap2', 'cap2l', jsonb_build_object('procurementId', pg_temp.u('mine2'))), '55000', null, 'a retry that names another purchase is a conflict');
select throws_like(format('select pg_temp.capture(%L, %L, %L)', 'cap3', 'cap3l', jsonb_build_object('procurementId', pg_temp.u('elsewhere'))), 'EXPL_PURCHASE_PROJECT: %', 'a capture follows the same rule');
select is((select count(*)::int from expense_claims where id = pg_temp.u('cap3')), 0, 'a refused capture leaves no claim');
select throws_ok(format('select pg_temp.capture(%L, %L, %L)', 'cap3', 'cap3l', '{"procurementId":7}'), '22023', null, 'a purchase that is not an id is refused');

-- a colleague gets no new right
select pg_temp.as_user('eng2');
select throws_ok(pg_temp.line('l4', 'draft', 'hers'), '42501', null, 'a person who may not write the line may not write the link');
with w as (update expense_claim_lines set procurement_id = pg_temp.u('hers') returning 1) select is((select count(*)::int from w), 0, 'and changes no link of another person');

-- the purchase prices are hidden from the claimant: the purchase itself is still readable
reset role;
insert into org_features (org_id, feature_key, enabled) values (pg_temp.u('org'), 'procurement', true) on conflict do nothing;
update organizations set hide_prices_from_requesters = true where id = pg_temp.u('org');
select pg_temp.as_user('eng');
set local role authenticated;
select is((select count(*)::int from procurements where id = pg_temp.u('mine')), 0, 'fixture: the prices are hidden from the claimant, so the priced table gives no row');
select lives_ok(format('update expense_claim_lines set procurement_id = %L where id = %L', pg_temp.u('mine'), pg_temp.u('cap1l')), 'a claimant whose prices are hidden names a purchase that they can read');
reset role;
update organizations set hide_prices_from_requesters = false where id = pg_temp.u('org');
select throws_ok(format('delete from procurements where id = %L', pg_temp.u('mine')), '23503', null, 'a purchase that a line names cannot be deleted');

-- ── daily profit: the same spending once ────────────────────────────────────────────────────────────
set local session_replication_role = replica;
create function pg_temp.goods(k text, r_day date default '2026-10-05') returns void language sql as $$   -- a project with one purchase of 1,000 that was received
  select pg_temp.project(k); select pg_temp.buy(k || 'b', k, '[{"k":"a","q":10,"r":100}]'); select pg_temp.receive(k || 'r', k || 'b', r_day, '{"a":10}') $$;

select pg_temp.goods('p1'), pg_temp.claim('p1c', 'p1', null);
select is(pg_temp.got('p1'), 'expenses 1000; materials 1000', 'without the link the same spending counts twice');
update expense_claim_lines set procurement_id = pg_temp.u('p1b') where claim_id = pg_temp.u('p1c');
select is(pg_temp.got('p1'), 'materials 1000', 'linked: the purchase gives the amount and the line adds nothing');
select is(pg_temp.got('p1', '2026-10-12', '2026-10-12'), null, 'the day of the line alone gives the same answer, although the cost of the purchase is on another day');

select pg_temp.project('p2'), pg_temp.buy('p2b', 'p2', '[{"k":"a","q":10,"r":100}]'), pg_temp.claim('p2c', 'p2', 'p2b');
select is(pg_temp.got('p2'), 'expenses 1000', 'claim first: an order without a receipt has no cost, so the line counts');
select pg_temp.receive('p2r', 'p2b', '2026-10-20', '{"a":10}');
select is(pg_temp.got('p2'), 'materials 1000', 'claim first: with the receipt the purchase takes over');
update procurement_receipts set erp_docstatus = 2 where id = pg_temp.u('p2r');
select is(pg_temp.got('p2'), 'expenses 1000', 'a cancelled receipt gives the line its amount back');

select pg_temp.project('p3'), pg_temp.buy('p3b', 'p3', '[{"k":"a","q":10,"r":100}]'), pg_temp.claim('p3c', 'p3', 'p3b');
update procurements set status = 'Cancelled' where id = pg_temp.u('p3b');
select is(pg_temp.got('p3'), 'expenses 1000', 'a cancelled order has no cost, so its line counts');

select pg_temp.goods('p4'), pg_temp.claim('p4c', 'p4', 'p4b', 'Submitted'), pg_temp.project('p4w'), pg_temp.buy('p4wb', 'p4w'), pg_temp.claim('p4wc', 'p4w', 'p4wb', 'Submitted');
select is(pg_temp.got('p4'), 'materials 1000', 'the line of a waiting claim adds nothing to what waits');
select is(pg_temp.got('p4w'), 'expenses 0 waits 1000', 'a waiting line waits while its purchase has no cost');
update expense_claims set status = 'Rejected' where id = pg_temp.u('p4c');
select is(pg_temp.got('p4'), 'materials 1000', 'claim cancelled: the purchase keeps its cost');

select pg_temp.goods('p5'), pg_temp.claim('p5c', 'p5', 'p5b', amount => 400), pg_temp.claim('p5d', 'p5', 'p5b', 'Paid', 600), pg_temp.claim('p5e', 'p5', null, amount => 7);
select is(pg_temp.got('p5'), 'expenses 7; materials 1000', 'two lines on one purchase: both add nothing, and a line without one still counts');

select pg_temp.goods('p6'), pg_temp.claim('p6c', 'p6', 'p6b', 'Paid', adv => 'p6adv');
select is(pg_temp.got('p6'), 'materials 1000', 'a purchase paid from an advance: the spending counts once');
select pg_temp.goods('p6u'), pg_temp.claim('p6uc', 'p6u', 'p6ub', amount => 300, cur => 'USD');
select is((select count(*)::int from dp_cost_expenses(pg_temp.u('org'), array[pg_temp.u('p6u')], '2026-10-01', '2026-10-31')), 0, 'a linked line in another currency adds no amount to convert');

-- the routes of goods
select pg_temp.project('g1'), pg_temp.buy('g1b', 'g1'), pg_temp.pay('g1b', '2026-10-05', 900, st => 'Scheduled'), pg_temp.claim('g1c', 'g1', 'g1b');
select is(pg_temp.got('g1'), 'expenses 1000', 'a payment that is not made is no cost');
select pg_temp.pay('g1b', '2026-10-06', 900);
select is(pg_temp.got('g1'), 'materials 900', 'a purchase without a receipt costs with its payment');
update payments set erp_cancelled_at = '2026-10-08' where procurement_id = pg_temp.u('g1b');
select is(pg_temp.got('g1'), 'expenses 1000', 'a reversed payment gives the line its amount back');
select pg_temp.project('g2'), pg_temp.buy('g2b', 'g2', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g2r', 'g2b', '2026-10-05', st => 'Partial'), pg_temp.claim('g2c', 'g2', 'g2b');
select is(pg_temp.got('g2'), 'expenses 1000', 'a partial receipt without lines has no known cost, so the line counts');
select pg_temp.bill('g2i', 'g2b', '2026-10-06', 900);
select is(pg_temp.got('g2'), 'materials 900', 'its bill gives the cost');
select pg_temp.project('g3'), pg_temp.buy('g3b', 'g3', '[{"k":"a","q":10,"r":0}]'), pg_temp.receive('g3r', 'g3b', '2026-10-05', '{"a":10}'), pg_temp.claim('g3c', 'g3', 'g3b');
select is(pg_temp.got('g3'), 'expenses 1000', 'goods that came without a price have no known cost, so the line counts');
select pg_temp.bill('g3i', 'g3b', '2026-10-06', 900, '{"a":[10,90]}');
select is(pg_temp.got('g3'), 'materials 900', 'a matched bill gives the cost');
select pg_temp.project('g4'), pg_temp.buy('g4b', 'g4', '[{"k":"a","q":10,"r":100}]'), pg_temp.receive('g4r', 'g4b', '2026-10-05'), pg_temp.claim('g4c', 'g4', 'g4b');
select is(pg_temp.got('g4'), 'materials 1000', 'a complete receipt without lines costs the order');
select pg_temp.goods('g5', pg_temp.tomorrow()), pg_temp.claim('g5c', 'g5', 'g5b');
select is(pg_temp.got('g5'), 'expenses 1000', 'a cost of tomorrow is no cost yet, so the line counts');
select pg_temp.project('g6'), pg_temp.buy('g6b', 'g6', '[{"k":"a","q":10,"r":100}]', cur => 'USD'), pg_temp.receive('g6r', 'g6b', '2026-10-05', '{"a":10}'), pg_temp.claim('g6c', 'g6', 'g6b');
select is(pg_temp.got('g6'), 'expenses 1000', 'a purchase in another currency has no counted cost, so the line counts');
select pg_temp.bill('g6i', 'g6b', '2026-10-06', 800, cur => 'IDR');
select is(pg_temp.got('g6'), 'materials 800', 'its bill in the currency of the project is counted');
select pg_temp.goods('g7'), pg_temp.claim('g7c', 'g7', 'g7b');
update procurements set origin = 'erp_link' where id = pg_temp.u('g7b');
select is(pg_temp.got('g7'), 'expenses 1000', 'a purchase that the ERP keeps has no cost here, so the line counts');

-- goods into stock
select pg_temp.goods('s1'), pg_temp.stock('s1in', 'receive', null, '2026-10-05', '{"cement":1000}', 's1b', 's1wh'), pg_temp.claim('s1c', 's1', 's1b');
select is(pg_temp.got('s1'), null, 'goods in stock: the posted stock receipt carries the purchase');
select pg_temp.stock('s1old', 'issue', 's1', '2026-10-04', '{"cement":-5}', wh => 's1wh'), pg_temp.stock('s1far', 'issue', 'p2', '2026-10-06', '{"cement":-5}', wh => 'far');
select is(pg_temp.got('s1'), 'materials 5', 'goods in stock: an issue costs the project, and no issue is searched for the purchase');
select pg_temp.stock('s1out', 'issue', 's1', '2026-10-06', '{"cement":-300}', wh => 's1wh');
select is(pg_temp.got('s1'), 'materials 305', 'goods in stock: with the first issue the line adds nothing');
select pg_temp.project('s2'), pg_temp.buy('s2b', 's2'), pg_temp.stock('s2in', 'receive', null, pg_temp.tomorrow(), '{"cement":1000}', 's2b', 's1wh'), pg_temp.claim('s2c', 's2', 's2b');
select is(pg_temp.got('s2'), 'expenses 1000', 'goods in stock: a stock receipt of tomorrow carries nothing yet, so the line counts');
update stock_documents set occurred_on = '2026-10-05', status = 'Cancelled', posted_at = null, posted_by = null, cancelled_at = now(), cancelled_by = pg_temp.u('boss') where id = pg_temp.u('s2in');
select is(pg_temp.got('s2'), 'expenses 1000', 'goods in stock: a cancelled stock receipt carries nothing, so the line counts');

-- fuel
select pg_temp.project('f1'), pg_temp.buy('f1b', 'f1', '[{"k":"f","q":100,"r":10,"s":"diesel"}]'), pg_temp.receive('f1r', 'f1b', '2026-10-05', '{"f":100}'), pg_temp.claim('f1c', 'f1', 'f1b'),
       pg_temp.project('f2'), pg_temp.buy('f2b', 'f2', '[{"k":"a","q":5,"r":100},{"k":"f","q":50,"r":10,"s":"diesel"}]'), pg_temp.receive('f2r', 'f2b', '2026-10-05', '{"a":5,"f":50}'), pg_temp.claim('f2c', 'f2', 'f2b'),
       pg_temp.project('f3'), pg_temp.buy('f3b', 'f3'), pg_temp.bill('f3i', 'f3b', '2026-11-01', 900), pg_temp.cover('f3i', 'fuel', null, '2026-10-01', '2026-10-31'), pg_temp.claim('f3c', 'f3', 'f3b');
select pg_temp.fuel('stock');
select is(pg_temp.got('f1'), 'fuel 1000', 'fuel under stock price: the receipt carries the purchase');
select pg_temp.fuel('price');
select is(pg_temp.got('f1'), null, 'fuel under a price per litre: the receipt carries the purchase, because the litres cost money');
select pg_temp.use('crane', 'f1', '2026-10-07', 20);
select is(pg_temp.got('f1'), 'fuel 200', 'fuel under a price per litre: the litres carry the purchase');
select is(pg_temp.got('f2'), 'materials 500', 'a mixed purchase has the cost of its goods');
select is(pg_temp.got('f3'), 'fuel 900', 'a fuel bill with its days carries the purchase');
select pg_temp.void('f3i');
select is(pg_temp.got('f3'), 'expenses 1000', 'a voided bill gives the line its amount back');
select pg_temp.project('f4'), pg_temp.buy('f4b', 'f4', '[{"k":"f","q":100,"r":10,"s":"diesel"}]'), pg_temp.claim('f4c', 'f4', 'f4b');
select is(pg_temp.got('f4'), 'expenses 1000', 'fuel under a price per litre: an order alone carries nothing, so the line counts');
select pg_temp.bill('f4i', 'f4b', '2026-10-08', 900);
select is(pg_temp.got('f4'), null, 'fuel under a price per litre: the bill alone carries a purchase of fuel items');
select pg_temp.project('f5'), pg_temp.buy('f5b', 'f5', '[{"k":"f","q":100,"r":10,"s":"diesel"}]'), pg_temp.pay('f5b', '2026-10-08', 900), pg_temp.claim('f5c', 'f5', 'f5b'),
       pg_temp.project('f6'), pg_temp.buy('f6b', 'f6', '[{"k":"a","q":5,"r":100},{"k":"f","q":50,"r":10,"s":"diesel"}]'), pg_temp.bill('f6i', 'f6b', '2026-10-08', 900), pg_temp.claim('f6c', 'f6', 'f6b');
select pg_temp.project('f7'), pg_temp.buy('f7b', 'f7', '[{"k":"f","q":100,"r":10,"s":"diesel"}]'), pg_temp.receive('f7r', 'f7b', '2026-10-08', st => 'Partial'), pg_temp.claim('f7c', 'f7', 'f7b');
select is(pg_temp.got('f7'), null, 'fuel under a price per litre: a receipt without a known amount carries it too, because the litres cost money');
select is(pg_temp.got('f5'), null, 'fuel under a price per litre: the payment alone carries a purchase of fuel items');
select is(pg_temp.got('f6'), 'expenses 1000', 'a mixed purchase with a bill alone has no day, so the line counts');
select pg_temp.fuel('stock');
select is(pg_temp.got('f4'), 'expenses 1000', 'fuel under stock price: a bill alone has no day, so the line counts');

-- a rental
select pg_temp.project('r1'), pg_temp.buy('r1b', 'r1', kind => 'rental'), pg_temp.bill('r1i', 'r1b', '2026-11-01', 900), pg_temp.pay('r1b', '2026-11-02', 900), pg_temp.claim('r1c', 'r1', 'r1b');
select is(pg_temp.got('r1'), 'expenses 1000', 'a rental bill without days has no counted cost, so the line counts');
select pg_temp.cover('r1i', 'machines_day_hour', 'idle', '2026-10-12', '2026-10-13');
select is(pg_temp.got('r1'), 'expenses 1000', 'a rental: a machine that no project carries gives no counted cost');
select pg_temp.use('idle', 'r1', '2026-10-12');
select is(pg_temp.got('r1') , 'machines_day_hour 450', 'a rental: with the days of its bill the line adds nothing');
select pg_temp.project('r2'), pg_temp.project('r2usd', 'USD'), pg_temp.buy('r2b', 'r2', kind => 'rental'), pg_temp.bill('r2i', 'r2b', '2026-11-01', 900), pg_temp.cover('r2i', 'machines_day_hour', 'idle', '2026-10-14', '2026-10-14'), pg_temp.claim('r2c', 'r2', 'r2b');
select pg_temp.use('idle', 'r2usd', '2026-10-14');
select is(pg_temp.got('r2'), 'expenses 1000', 'a rental: a project in another currency gives no counted cost');
insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) values (pg_temp.u('org'), pg_temp.u('crane'), pg_temp.u('r3'), '2026-10-20');
select pg_temp.project('r3'), pg_temp.buy('r3b', 'r3', kind => 'rental'), pg_temp.bill('r3i', 'r3b', '2026-11-01', 900), pg_temp.cover('r3i', 'machines_monthly', 'crane', '2026-10-21', '2026-10-21'), pg_temp.claim('r3c', 'r3', 'r3b');
select is(pg_temp.got('r3'), 'machines_monthly 900', 'a rental: the home project of the machine carries the bill, so the line adds nothing');

-- a subcontract
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  (pg_temp.u('pipe'), pg_temp.u('org'), pg_temp.u('p1'), 'P', 'Pipe', 'm', 100, 1), (pg_temp.u('weld'), pg_temp.u('org'), pg_temp.u('p1'), 'W', 'Weld', 'ea', 100, 1);
select pg_temp.project('c1'), pg_temp.buy('c1b', 'c1', kind => 'sub'), pg_temp.claim('c1c', 'c1', 'c1b');
select is(pg_temp.got('c1'), 'expenses 1000', 'a subcontract without work and without a bill has no cost, so the line counts');
select pg_temp.wo('c1w', 'c1'), pg_temp.report('c1r', 'c1w', '2026-10-09', 'pipe', 40);
select is(pg_temp.got('c1'), 'subcontractors 1000', 'a subcontract with work and without a bill: the work carries the purchase, so the line adds nothing');
select pg_temp.cert('c1q', 'c1b', 'c1w', '2026-10-01', '["2026-10-09"]'), pg_temp.bill('c1qi', 'c1b', '2026-11-01', 950, cert => 'c1q');
select is(pg_temp.got('c1'), 'subcontractors 950', 'a certificate: its bill carries the purchase');
select pg_temp.void('c1qi');
select is(pg_temp.got('c1'), 'subcontractors 1000', 'a certificate with a voided bill: the work carries the purchase again');
select pg_temp.project('c2'), pg_temp.buy('c2b', 'c2', kind => 'sub'), pg_temp.bill('c2i', 'c2b', '2026-10-20', 900), pg_temp.claim('c2c', 'c2', 'c2b');
select is(pg_temp.got('c2'), 'expenses 1000', 'a subcontract bill that waits for its payment has no cost yet, so the line counts');
update procurements set status = 'Cancelled' where id = pg_temp.u('c2b');
select is(pg_temp.got('c2'), 'expenses 1000', 'a cancelled subcontract with an unpaid bill has no cost, so the line counts');
update procurements set status = 'Ordered' where id = pg_temp.u('c2b');
select pg_temp.pay('c2b', '2026-10-25', 900);
select is(pg_temp.got('c2'), 'subcontractors 900', 'its payment gives the day');
update procurements set status = 'Cancelled' where id = pg_temp.u('c2b');
select is(pg_temp.got('c2'), 'subcontractors 900', 'a cancelled subcontract that was paid keeps its cost, so the spending counts once');
select pg_temp.project('c3'), pg_temp.buy('c3b', 'c3', kind => 'sub'), pg_temp.pay('c3b', '2026-10-25', 900), pg_temp.claim('c3c', 'c3', 'c3b'),
       pg_temp.project('c4'), pg_temp.buy('c4b', 'c4', kind => 'sub'), pg_temp.bill('c4i', 'c4b', '2026-10-20', 900), pg_temp.pay('c4b', pg_temp.tomorrow(), 900), pg_temp.claim('c4c', 'c4', 'c4b'),
       pg_temp.project('c5'), pg_temp.buy('c5b', 'c5', kind => 'sub', cur => 'USD'), pg_temp.bill('c5i', 'c5b', '2026-10-20', 900), pg_temp.claim('c5c', 'c5', 'c5b');
select is(pg_temp.got('c3'), 'expenses 1000', 'a subcontract that was paid without a bill has no known cost, so the line counts');
select is(pg_temp.got('c4'), 'expenses 1000', 'a subcontract bill that is paid tomorrow is no cost yet, so the line counts');
select is(pg_temp.got('c5'), 'expenses 1000', 'a subcontract bill in another currency has no counted cost, so the line counts');
-- the work of the vendor: c6 waits for its check, c7 has no rate, c8 is of tomorrow, c9 is of a purchase that the accounting system keeps
select pg_temp.project(k), pg_temp.buy(k || 'b', k, kind => 'sub'), pg_temp.claim(k || 'c', k, k || 'b'), pg_temp.wo(k || 'w', k) from unnest(array['c6', 'c7', 'c8', 'c9']) k;
select pg_temp.report('c6r', 'c6w', '2026-10-09', 'pipe', 40, 'submitted'), pg_temp.report('c7r', 'c7w', '2026-10-09', 'weld', 40, unit => 'ea'), pg_temp.report('c8r', 'c8w', pg_temp.tomorrow(), 'pipe', 40), pg_temp.report('c9r', 'c9w', '2026-10-09', 'pipe', 40);
update procurements set origin = 'erp_link' where id = pg_temp.u('c9b');
select is(pg_temp.got('c6'), 'expenses 1000; subcontractors 0 waits 1000', 'work that waits for its check is no cost yet, so the line counts');
select is(pg_temp.got('c7'), 'expenses 1000', 'work without a rate has no known cost, so the line counts');
select is(pg_temp.got('c8'), 'expenses 1000', 'work of tomorrow is no cost yet, so the line counts');
select is(pg_temp.got('c9'), 'subcontractors 1000', 'the work costs the project also when the accounting system keeps the purchase, so the line adds nothing');
select pg_temp.bill('c7i', 'c7b', '2026-10-20', 900), pg_temp.pay('c7b', '2026-10-25', 900, 'c7i');
select is(pg_temp.got('c7'), 'expenses 1000', 'a paid bill beside work without a rate has no counted cost, so the line counts');
select pg_temp.project('c10'), pg_temp.buy('c10b', 'c10', kind => 'sub'), pg_temp.wo('c10w', 'c10'), pg_temp.cert('c10q', 'c10b', 'c10w', '2026-10-01'), pg_temp.bill('c10qi', 'c10b', '2026-11-01', 950, cert => 'c10q'), pg_temp.claim('c10c', 'c10', 'c10b');
select is(pg_temp.got('c10'), 'expenses 1000', 'a certificate bill without work and without a payment has no cost yet, so the line counts');
select pg_temp.pay('c10b', '2026-11-05', 950);
select is(pg_temp.got('c10'), 'subcontractors 950', 'its payment gives the cost, so the line adds nothing');

-- a purchase that moved to another project after the link
select pg_temp.goods('m1'), pg_temp.project('m2'), pg_temp.claim('m1c', 'm2', 'm1b');
select is(coalesce(pg_temp.got('m2'), '-') || ' | ' || pg_temp.got('m1'), '- | materials 1000', 'a purchase that moved to another project keeps the spending single');

-- ── the one rule of goods, and the opened day ───────────────────────────────────────────────────────
select is((select string_agg(q.d || ' ' || q.k || ' ' || trim_scale(q.a), '; ' order by q.k) from (
             select to_char((g.entry).work_date, 'MM-DD') as d, (g.entry).group_key as k, sum((g.entry).amount) as a
               from dp_goods_cost(pg_temp.u('org'), array[pg_temp.u('f2')], array[pg_temp.u('f2b')], '2026-10-01', '2026-10-31') g where g.procurement_id = pg_temp.u('f2b') group by 1, 2) q),
  '10-05 fuel 500; 10-05 materials 500', 'the goods rule gives the purchase, the day, the group and the amount');
select is((select string_agg(r ->> 'label' || ' ' || coalesce(r ->> 'amount', '-') || ' ' || (r ->> 'countedWithPurchase'), '; ' order by o)
             from jsonb_array_elements(dp_day_records(pg_temp.u('org'), pg_temp.u('p5'), '2026-10-12', true, (select to_jsonb(f) -> 'by_group' from dp_day_figures(pg_temp.u('org'), array[pg_temp.u('p5')], '2026-10-12', '2026-10-12') f))) with ordinality x(r, o)),
  'Other · made up 7.00 false; Other · made up - true; Other · made up - true', 'the opened day shows the line as counted with its purchase, without an amount');

-- ── no other figure changes ─────────────────────────────────────────────────────────────────────────
-- The pair of purchase and claim counts twice in these figures with and without the link. This test pins that the link changes nothing.
select pg_temp.project('o1'), pg_temp.buy('o1b', 'o1', '[{"k":"a","q":10,"r":100}]'), pg_temp.bill('o1i', 'o1b', '2026-10-04', 1000, '{"a":[10,100]}'), pg_temp.pay('o1b', '2026-10-05', 1000, 'o1i'), pg_temp.claim('o1c', 'o1', null, 'Paid'), pg_temp.wo('o1w', 'o1');
update procurements set work_order_id = pg_temp.u('o1w'), budget_category = 'Materials', status = 'Paid' where id = pg_temp.u('o1b');
update procurement_invoices set work_order_id = pg_temp.u('o1w') where id = pg_temp.u('o1i');
update expense_claims set work_order_id = pg_temp.u('o1w'), budget_category = 'Materials', paid_at = '2026-10-30' where id = pg_temp.u('o1c');
set local session_replication_role = origin;
select pg_temp.as_user('boss');
create temp table before_link as select get_project_finances(pg_temp.u('o1')) as project_cost, (select jsonb_agg(to_jsonb(w) order by to_jsonb(w)::text) from work_order_cost_amounts(pg_temp.u('o1')) w) as order_cost;
select is((select (project_cost -> 'actuals' ->> 'total')::numeric from before_link), 2000.00, 'project cost holds the purchase and the claim');
select is((select sum((e ->> 'amount')::numeric) from before_link, jsonb_array_elements(order_cost) e where e ->> 'work_order_id' = pg_temp.u('o1w')::text), 2000.00, 'work order cost holds the purchase and the claim');
set local session_replication_role = replica;
update expense_claim_lines set procurement_id = pg_temp.u('o1b') where claim_id = pg_temp.u('o1c');
set local session_replication_role = origin;
select is(pg_temp.got('o1'), 'materials 1000', 'fixture: daily profit counts the linked pair once');
select is(get_project_finances(pg_temp.u('o1')), (select project_cost from before_link), 'project cost is the same before and after the link');
select is((select jsonb_agg(to_jsonb(w) order by to_jsonb(w)::text) from work_order_cost_amounts(pg_temp.u('o1')) w), (select order_cost from before_link), 'work order cost is the same before and after the link');

-- ── the purchases with a cost, without any claim ────────────────────────────────────────────────────
select is((select string_agg(k, ' ' order by k) from unnest(array['p1b', 'p2b', 'c1b', 'c2b', 'c3b', 'm1b']) k where pg_temp.u(k) in (
             select dp_purchases_with_cost(pg_temp.u('org'), array(select pg_temp.u(z) from unnest(array['p1b', 'p2b', 'c1b', 'c2b', 'c3b', 'm1b']) z), '2026-10-31'))),
  'c1b c2b m1b p1b', 'the purchases with a counted cost up to a day');
select is((select string_agg(k, ' ' order by k) from unnest(array['p1b', 'c1b', 'c2b']) k where pg_temp.u(k) in (
             select dp_purchases_with_cost(pg_temp.u('org'), array(select pg_temp.u(z) from unnest(array['p1b', 'c1b', 'c2b']) z), '2026-10-09'))),
  'c1b p1b', 'a cost after that day is left out');
select is((select count(*)::int from dp_purchases_with_cost(pg_temp.u('org2'), array[pg_temp.u('p1b')], '2026-12-31')), 0, 'another organisation gets no purchase');

-- ── who may call the rule ───────────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('authenticated', 'dp_lines_paid_by_purchase(uuid, uuid[], date, date)', 'execute') and not has_function_privilege('anon', 'dp_lines_paid_by_purchase(uuid, uuid[], date, date)', 'execute'),
  'the rule is an internal function');
select ok(not has_function_privilege('authenticated', 'dp_purchases_with_cost(uuid, uuid[], date)', 'execute') and not has_function_privilege('anon', 'dp_purchases_with_cost(uuid, uuid[], date)', 'execute'), 'the rule of a purchase is an internal function');
select is((select count(*)::int from dp_lines_paid_by_purchase(pg_temp.u('org2'), array[pg_temp.u('p1')], '2026-01-01', '2026-12-31')), 0, 'another organisation gets no line');
select is((select count(*)::int from dp_lines_paid_by_purchase(pg_temp.u('org'), array[pg_temp.u('p1')], '2026-01-01', '2026-12-31')), 1, 'the organisation of the claim gets the line');
set local session_replication_role = replica;
update procurements set project_id = pg_temp.u('p2') where id = pg_temp.u('p1b');
set local session_replication_role = origin;
select is((select count(*)::int from dp_lines_paid_by_purchase(pg_temp.u('org'), array[pg_temp.u('p1')], '2026-01-01', '2026-12-31')), 0, 'a purchase that is on another project takes no cost from the project of the claim');
select * from finish();
rollback;
