-- 3302_daily_profit_engine.test.sql — daily profit: the cost parts as one engine. Migrations under test: 3281 to 3296, each with its real body.
--   1 fuel that is bought straight to a project      2 one mark for a rental without its days      3 one definition of a live bill
--   4 the left-out list of a reader without the pay right      5 days after today
-- Every name and amount is made up.
-- MUTATION NOTES (break the tagged line; the named assertion must go red; restore):
--   mut:dp_fuel_direct ...... 'FUEL-1 ...', 'FUEL-2 ...'          mut:dp_bill_live ........ 'BILL-1 ...' (the docstatus and the erp_cancelled_at part; a voided bill always has erp_cancelled_at)
--   mut:dpr_left_rate ....... 'LEFT-3 ...'                        mut:dpr_left_reason ..... 'LEFT-1 ...'
--   mut:dp_line_shown ....... 'LINE-1 ...'
--   mut:dpr_today ........... 'DAY-1 ...' to 'DAY-7 ...'          mut:dpr_day_today ....... 'DAY-8 ...'
begin;
create extension if not exists pgtap;
select plan(29);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3302-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.u('org'), 'DPE Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.u('east'), 'DPE East', 'IDR', 'Pacific/Kiritimati', true), (pg_temp.u('west'), 'DPE West', 'IDR', 'Pacific/Pago_Pago', true);
create temp table who (k text primary key, org text, role text, job text);
insert into who values ('admin', 'org', 'Admin', null), ('hr', 'org', 'Engineer', 'hr_officer'), ('pm', 'org', 'Project Manager', null), ('om', 'org', 'Project Manager', 'operational_manager'),
  ('em', 'org', 'Project Manager', 'equipment_manager'), ('east-admin', 'east', 'Admin', null), ('west-admin', 'west', 'Admin', null), ('east-pm', 'east', 'Project Manager', null), ('west-pm', 'west', 'Project Manager', null);
insert into auth.users (id, email) select pg_temp.u(k), 'dp3302-' || k || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) select pg_temp.u(k), pg_temp.u(org), 'Made-up ' || k, 'dp3302-' || k || '@example.com', role::user_role, 'active', job from who;
insert into purchase_types (id, org_id, name, is_rental) values (pg_temp.u('rental'), pg_temp.u('org'), 'DPE rental', true);
insert into stock_items (id, org_id, code, name, unit_id) values (pg_temp.u('diesel'), pg_temp.u('org'), 'DPE-F', 'Diesel', pg_temp.u('unit')), (pg_temp.u('cement'), pg_temp.u('org'), 'DPE-C', 'Cement', pg_temp.u('unit'));
insert into equipment_assets (id, org_id, code, name, ownership) values (pg_temp.u('crane'), pg_temp.u('org'), 'DPE-M', 'Crane', 'rented'), (pg_temp.u('loader'), pg_temp.u('org'), 'DPE-L', 'Loader', 'rented');

create function pg_temp.project(k text, org text default 'org', pm text default 'pm') returns void language sql as $$
  insert into projects (id, org_id, pmo_project_number, name, status, currency, project_manager_id) values (pg_temp.u(k), pg_temp.u(org), 'DPE-' || k, 'Project ' || k, 'Ongoing Project', 'IDR', pg_temp.u(pm)) $$;
-- each purchase orders 100 litres at 10 and, unless it is a rental, 5 bags at 100: fuel is two thirds of 1,500
create function pg_temp.buy(k text, prj text, rental boolean default false) returns void language sql as $$
  insert into procurements (id, org_id, project_id, title, status, currency, purchase_type_id, is_subcontract) values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(prj), k, 'Ordered', 'IDR', case when rental then pg_temp.u('rental') end, false);
  insert into procurement_items (id, org_id, procurement_id, name, quantity, rate, stock_item_id)
    select pg_temp.u(k || v.item), pg_temp.u('org'), pg_temp.u(k), v.item, v.q, v.r, pg_temp.u(v.item) from (values ('diesel', 100, 10), ('cement', 5, 100)) v(item, q, r) where not rental $$;
create function pg_temp.receive(buy text, day date, litres numeric default null, bags numeric default null) returns void language sql as $$
  insert into procurement_receipts (id, org_id, procurement_id, status, receipt_date) values (pg_temp.u(buy || day), pg_temp.u('org'), pg_temp.u(buy), 'Complete', day);
  insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by)
    select pg_temp.u(buy || day), pg_temp.u(buy || v.item), pg_temp.u('org'), v.q, pg_temp.u('admin') from (values ('diesel', litres), ('cement', bags)) v(item, q) where v.q is not null $$;
create function pg_temp.bill(k text, buy text, amount numeric) returns void language sql as $$
  insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount) values (pg_temp.u(k), pg_temp.u('org'), pg_temp.u(buy), 'Received', '2026-10-02', amount, 'IDR', 'exclusive', 0) $$;
create function pg_temp.pay(buy text, day date, amount numeric, bill text default null) returns void language sql as $$
  insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values (pg_temp.u('org'), pg_temp.u(buy), pg_temp.u(bill), 'Paid', day, amount, 'IDR') $$;
create function pg_temp.stock(k text, kind text, day date, value numeric, prj text default null, buy text default null) returns void language sql as $$
  insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, procurement_id, occurred_on, created_by, posted_by, posted_at)
    values (pg_temp.u(k), pg_temp.u('org'), k, kind, 'Posted', pg_temp.u('wh'), pg_temp.u(prj), pg_temp.u(buy), day, pg_temp.u('admin'), pg_temp.u('admin'), now());
  insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, project_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
    values (pg_temp.u('org'), pg_temp.u(k), pg_temp.u(k || 'l'), pg_temp.u('diesel'), pg_temp.u('wh'), pg_temp.u(prj), kind, sign(value), value, 0, 0, day, pg_temp.u('admin')) $$;
create function pg_temp.method(m text) returns void language sql as $$
  insert into daily_profit_settings (org_id, fuel_method, fuel_item_ids) values (pg_temp.u('org'), m, array[pg_temp.u('diesel')]) on conflict (org_id) do update set fuel_method = excluded.fuel_method $$;
-- "project group amount est missing" of each group of the whole engine in October, without the groups that say nothing
create function pg_temp.october(prjs text[]) returns text language sql as $$
  select string_agg(x.line, ', ' order by x.line) from (
    select p.k || ' ' || c.group_key || ' ' || trim_scale(sum(c.amount)) || case when sum(c.estimate_amount) <> 0 then ' est ' || trim_scale(sum(c.estimate_amount)) else '' end
           || case when sum(c.missing_count) <> 0 then ' missing ' || sum(c.missing_count) else '' end as line
      from unnest(prjs) p(k) join dp_cost_core(pg_temp.u('org'), array(select pg_temp.u(z) from unnest(prjs) z), '2026-10-01', '2026-10-31') c on c.project_id = pg_temp.u(p.k)
     group by p.k, c.group_key having sum(c.amount) <> 0 or sum(c.missing_count) <> 0) x $$;
create function pg_temp.call(who text, sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(who), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated'; execute sql into v; execute 'reset role';
  return v;
exception when others then execute 'reset role'; return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.page(who text, prj text, f date, t date) returns jsonb language sql as $$
  select pg_temp.call(who, format($q$select public.daily_profit_page('{"project_id":"%s","from":"%s","to":"%s"}')$q$, pg_temp.u(prj), f, t))::jsonb $$;
create function pg_temp.projects(who text, f date, t date) returns jsonb language sql as $$
  select pg_temp.call(who, format($q$select public.daily_profit_projects('{"from":"%s","to":"%s"}')$q$, f, t))::jsonb $$;
create function pg_temp.left_out(who text, f date, t date) returns jsonb language sql as $$
  select pg_temp.call(who, format($q$select public.daily_profit_left_out('{"from":"%s","to":"%s"}')$q$, f, t))::jsonb $$;
create function pg_temp.names(j jsonb) returns text language sql as $$
  select (j ->> 'peopleCount') || ': ' || coalesce(string_agg((e ->> 'name') || ' ' || (e ->> 'reason') || ' ' || (e ->> 'records'), ', ' order by e ->> 'name'), '-') from jsonb_array_elements(j -> 'people') e $$;

-- ── 1 fuel bought directly ──────────────────────────────────────────────────────────────────────────
-- f1 a receipt with lines, f2 a complete receipt, f3 paid without a receipt, f4 billed and received, f5 fuel that went through stock
select pg_temp.project(k) from unnest(array['f1', 'f2', 'f3', 'f4', 'f5', 'f6']) k;
select pg_temp.method('stock'), pg_temp.buy('b1', 'f1'), pg_temp.receive('b1', '2026-10-05', 60, 5), pg_temp.receive('b1', '2026-10-06', 40), pg_temp.buy('b2', 'f2'), pg_temp.receive('b2', '2026-10-05'),
  pg_temp.buy('b3', 'f3'), pg_temp.bill('i3', 'b3', 3000), pg_temp.pay('b3', '2026-10-07', 1000, 'i3'), pg_temp.pay('b3', '2026-10-08', 2000, 'i3'),
  pg_temp.buy('b4', 'f4'), pg_temp.receive('b4', '2026-10-05', 100, 5), pg_temp.bill('i4', 'b4', 1800),
  pg_temp.buy('b5', 'f5'), pg_temp.receive('b5', '2026-10-05', 100, 5), pg_temp.stock('s5', 'receive', '2026-10-05', 1000, null, 'b5'), pg_temp.stock('s6', 'issue', '2026-10-09', -250, 'f5');
select is(pg_temp.october(array['f1', 'f2', 'f3', 'f4', 'f5']),
  'f1 fuel 1000 est 1000, f1 materials 500 est 500, f2 fuel 1000 est 1000, f2 materials 500 est 500, f3 fuel 2000, f3 materials 1000, f4 fuel 1200, f4 materials 600, f5 fuel 250',
  'FUEL-1 stock method: fuel bought straight to a project is in the fuel group, by receipt, by bill and by payment');
select is((select sum(c.amount) from dp_cost_core(pg_temp.u('org'), array[pg_temp.u('f1'), pg_temp.u('f2'), pg_temp.u('f3'), pg_temp.u('f4')], '2026-10-01', '2026-10-31') c), 7800::numeric,
  'FUEL-2 no litre is in two groups and none is in no group: the groups add up to the purchases');
select pg_temp.stock('s7', 'issue', '2026-10-05', -70, 'f1');
select is((select string_agg(to_char(r.work_date, 'DD') || ' ' || trim_scale(r.amount) || ' est ' || trim_scale(r.estimate_amount) || ' n ' || r.record_count, ', ' order by r.work_date) from dp_cost_fuel(pg_temp.u('org'), array[pg_temp.u('f1')], '2026-10-01', '2026-10-31') r),
  '05 803.33 est 733.33 n 3, 06 266.67 est 266.67 n 1', 'FUEL-3 two thirds of each receipt (1,100 and 400) and the stock issue of 70: one row a day, and only the purchase is an estimate');
select is((select trim_scale(sum(r.amount)) from generate_series(date '2026-10-01', date '2026-10-31', interval '1 day') d, lateral dp_cost_fuel(pg_temp.u('org'), array[pg_temp.u('f3')], d::date, d::date) r), 2000::numeric,
  'FUEL-4 the reads of each day add up to the read of the month');
insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, kind, status, author_id, approver_id, approved_at, fuel_litres) values (pg_temp.u('org'), pg_temp.u('crane'), pg_temp.u('f6'), '2026-10-05', 8, 'hours', 'work', 'Approved', pg_temp.u('pm'), pg_temp.u('admin'), now(), 30);
insert into fuel_prices (org_id, starts_on, price_per_litre, currency) values (pg_temp.u('org'), '2026-09-01', 11, 'IDR');
select pg_temp.method('price');
select is(pg_temp.october(array['f1', 'f2', 'f3', 'f4', 'f5']), 'f1 materials 500 est 500, f2 materials 500 est 500, f3 materials 1000, f4 materials 600', 'FUEL-5 price method: the purchase of fuel stays out');
select is((select trim_scale(sum(r.amount)) from dp_cost_fuel(pg_temp.u('org'), array[pg_temp.u('f6')], '2026-10-01', '2026-10-31') r), 330::numeric, 'FUEL-6 price method: the litres carry the cost');
select pg_temp.method('stock');

-- a claim line that names a purchase with a cost adds nothing (3290), so the day names it without an amount
insert into expense_claims (id, org_id, title, kind, claimant_id, project_id, currency, amount, status, approved_at) values (pg_temp.u('ec'), pg_temp.u('org'), 'Made-up claim', 'claim', pg_temp.u('pm'), pg_temp.u('f4'), 'IDR', 75, 'Approved', '2026-10-06');
insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount, procurement_id) values
  (pg_temp.u('el1'), pg_temp.u('org'), pg_temp.u('ec'), '2026-10-05', 'Travel', 'Made-up fare', 25, null), (pg_temp.u('el2'), pg_temp.u('org'), pg_temp.u('ec'), '2026-10-05', 'Travel', 'Made-up goods', 50, pg_temp.u('b4'));
select is((select string_agg((r ->> 'groupKey') || ' ' || (r ->> 'kind') || ' ' || coalesce(trim_scale((r ->> 'amount')::numeric)::text, 'no amount'), ', ' order by (r ->> 'amount')::numeric nulls last) from jsonb_array_elements(
    pg_temp.call('admin', format($q$select public.daily_profit_day('{"project_id":"%s","date":"2026-10-05"}') -> 'records'$q$, pg_temp.u('f4')))::jsonb) r where r ->> 'groupKey' = 'expenses'), 'expenses expense 25, expenses expense no amount',
  'LINE-1 a claim line whose purchase has a cost is named without an amount, and no rest corrects it');

-- ── 2 a rental without its days ─────────────────────────────────────────────────────────────────────
select pg_temp.project(k) from unnest(array['r1', 'r2', 'r3', 'r4']) k;
select pg_temp.buy('rb1', 'r1', true), pg_temp.bill('ri1', 'rb1', 900), pg_temp.pay('rb1', '2026-10-12', 400, 'ri1'), pg_temp.pay('rb1', '2026-10-20', 500, 'ri1'),
  pg_temp.buy('rb2', 'r2', true), pg_temp.pay('rb2', '2026-10-13', 300), pg_temp.pay('rb2', '2026-10-14', 300), pg_temp.buy('rb3', 'r3', true), pg_temp.bill('ri3', 'rb3', 900),
  pg_temp.buy('rb4', 'r4', true), pg_temp.bill('ri4', 'rb4', 930), pg_temp.pay('rb4', '2026-10-12', 930, 'ri4');
select is(pg_temp.october(array['r1', 'r2', 'r3', 'r4']), 'r1 machines_monthly 0 missing 1, r2 machines_monthly 0 missing 1, r4 machines_monthly 0 missing 1',
  'RENT-1 a paid rental without its days has one mark, with a bill and without any bill, and an unpaid one has none');
select is((select string_agg(to_char(c.work_date, 'DD'), ',' order by c.work_date) from dp_cost_core(pg_temp.u('org'), array[pg_temp.u('r1'), pg_temp.u('r2')], '2026-10-01', '2026-10-31') c where c.missing_count > 0), '12,13', 'RENT-2 the mark is on the first payment day');
insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values (pg_temp.u('org'), pg_temp.u('ri4'), 'machines_monthly', pg_temp.u('loader'), '2026-10-01', '2026-10-31');
insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) values (pg_temp.u('org'), pg_temp.u('loader'), pg_temp.u('r4'), '2026-01-01');
select is(pg_temp.october(array['r4']), 'r4 machines_monthly 930', 'RENT-3 the days of the bill take the mark away and give the cost');

-- ── 4 the left-out list without the pay right ───────────────────────────────────────────────────────
insert into people (id, org_id, kind, code, name, archived_at) values
  (pg_temp.u('ani'), pg_temp.u('org'), 'own', 'E-1', 'Ani', null), (pg_temp.u('budi'), pg_temp.u('org'), 'own', 'E-2', 'Budi', null), (pg_temp.u('cici'), pg_temp.u('org'), 'own', 'E-3', 'Cici', null),
  (pg_temp.u('dodi'), pg_temp.u('org'), 'own', 'E-4', 'Dodi', '2026-09-30 17:00+00'), (pg_temp.u('edo'), pg_temp.u('org'), 'own', 'E-5', 'Edo', '2026-10-14 17:00+00'), (pg_temp.u('fifi'), pg_temp.u('org'), 'own', 'E-6', 'Fifi', null),
  (pg_temp.u('gita'), pg_temp.u('org'), 'own', 'E-7', 'Gita', null), (pg_temp.u('hadi'), pg_temp.u('org'), 'vendor', 'E-8', 'Hadi', null), (pg_temp.u('indra'), pg_temp.u('org'), 'own', 'E-9', 'Indra', null);
-- Ani has a home, Gita gets one on the last day and Fifi the day after. Budi has a rate and Cici none. Dodi left before October, and Edo in October. Indra works without a home
insert into people_home_projects (org_id, worker_id, project_id, starts_on) values (pg_temp.u('org'), pg_temp.u('ani'), pg_temp.u('f1'), '2026-01-01'), (pg_temp.u('org'), pg_temp.u('gita'), pg_temp.u('f1'), '2026-10-31'), (pg_temp.u('org'), pg_temp.u('fifi'), pg_temp.u('f1'), '2026-11-01');
insert into labour_cost_rates (id, org_id, subject_kind, worker_id, class_id, basis, amount, effective_from) select pg_temp.u('rate-' || k), pg_temp.u('org'), 'person', pg_temp.u(k), pg_temp.u('class'), b, 2200000, '2026-01-01'
  from (values ('budi', 'monthly'), ('fifi', 'daily'), ('indra', 'hourly')) v(k, b);
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at, approved_by) values (pg_temp.u('org'), pg_temp.u('indra'), pg_temp.u('wo'), pg_temp.u('f1'), '2026-10-06', 'present', 8, 'roster_tick', now(), now(), pg_temp.u('admin'));
create function pg_temp.seen() returns text language sql as $$
  select string_agg(pg_temp.left_out(k, '2026-10-01', '2026-10-31')::text || coalesce(pg_temp.page(k, 'f1', '2026-10-01', '2026-10-31') ->> 'leftOut', ''), ' | ' order by k) from unnest(array['pm', 'om']) k $$;
create temp table before as select pg_temp.left_out('hr', '2026-10-01', '2026-10-31')::text || ' | ' || pg_temp.seen() as answer;
select is(pg_temp.names(pg_temp.left_out('hr', '2026-10-01', '2026-10-31')), '5: Budi no_home 0, Cici no_home 0, Edo no_home 0, Fifi no_home 0, Indra no_home 1', 'LEFT-1 the HR Officer gets each own person without a home project on any day, with one reason');
select is((select string_agg(k || ' ' || (pg_temp.left_out(k, '2026-10-01', '2026-10-31') ->> 'peopleCount') || ' ' || (pg_temp.page(k, 'f1', '2026-10-01', '2026-10-31') -> 'leftOut' ->> 'people'), ', ' order by k) from unnest(array['pm', 'om']) k), 'om 5 5, pm 5 5',
  'LEFT-2 a Project Manager and an Operational Manager get the count of that list, on the list and on the page');
create temp table after (step text, same boolean);
update labour_cost_rates set amount = 9900000, basis = 'hourly' where id = pg_temp.u('rate-budi');
insert into after select 'changed', (pg_temp.left_out('hr', '2026-10-01', '2026-10-31')::text || ' | ' || pg_temp.seen()) = answer from before;
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from) select pg_temp.u('org'), 'person', pg_temp.u(k), pg_temp.u('class'), 'monthly', 5000000, '2026-10-01' from unnest(array['ani', 'cici', 'gita', 'edo']) k;
insert into after select 'added', (pg_temp.left_out('hr', '2026-10-01', '2026-10-31')::text || ' | ' || pg_temp.seen()) = answer from before;
delete from labour_cost_rates where org_id = pg_temp.u('org');
insert into after select 'removed', (pg_temp.left_out('hr', '2026-10-01', '2026-10-31')::text || ' | ' || pg_temp.seen()) = answer from before;
select is((select string_agg(step || ' ' || same, ', ' order by step) from after), 'added true, changed true, removed true', 'LEFT-3 a changed, an added and a removed rate change nothing in the answers and the counts of these readers');
select is(pg_temp.names(pg_temp.left_out('admin', '2026-10-01', '2026-10-31')), '7: Ani no_rate 0, Budi no_rate_no_home 0, Cici no_rate_no_home 0, Edo no_rate_no_home 0, Fifi no_rate_no_home 0, Gita no_rate 0, Indra no_rate_no_home 1', 'LEFT-4 the pay right keeps the full list');
select is(pg_temp.left_out('admin', '2026-10-01', '2026-10-31') -> 'machines', pg_temp.left_out('em', '2026-10-01', '2026-10-31') -> 'machines', 'LEFT-5 the machine rows are the same for every reader');
select cmp_ok(jsonb_array_length(pg_temp.left_out('admin', '2026-10-01', '2026-10-31') -> 'machines'), '>', 0, 'LEFT-6 and there is one');

-- ── 5 days after today ──────────────────────────────────────────────────────────────────────────────
-- The clock of one of these two organisations is always on another day than UTC
create temp table clock as select k, pg_temp.u(k) as org, org_today(pg_temp.u(k)) as today from unnest(array['east', 'west']) k;
select pg_temp.project(k || '-site', k, k || '-pm') from clock;
insert into people (id, org_id, kind, code, name) select pg_temp.u(k || n), org, 'own', n, n from clock, unnest(array['home', 'later']) n;
insert into people_home_projects (org_id, worker_id, project_id, starts_on) select org, pg_temp.u(k || 'home'), pg_temp.u(k || '-site'), today - 400 from clock union all select org, pg_temp.u(k || 'later'), pg_temp.u(k || '-site'), today + 1 from clock;
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from) select org, 'person', pg_temp.u(k || n), pg_temp.u('class'), 'monthly', 10000000, today - 400 from clock, unnest(array['home', 'later']) n;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) select pg_temp.u(k || 'wo'), org, pg_temp.u(k || '-site'), 'WO-1', 'Pipe', 'Issued', 1000, 'exclusive', 0, 'IDR' from clock;
insert into daily_site_reports (org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at)
  select org, pg_temp.u(k || '-site'), pg_temp.u(k || 'wo'), today - n, 'validated', pg_temp.u(k || '-pm'), pg_temp.u(k || '-admin'), now(), now() from clock, generate_series(-1, 27) n;
set local session_replication_role = origin;

select isnt((select string_agg(today::text, ' ' order by k) from clock), (select (now() at time zone 'UTC')::date || ' ' || (now() at time zone 'UTC')::date), 'DAY-0 the local day of an organisation here is not the day of UTC');
create temp table seen_page as select c.*, v.period, v.f, v.t, pg_temp.page(c.k || '-admin', c.k || '-site', v.f, v.t) as j
  from clock c cross join lateral (values ('running', c.today - 5, c.today + 20), ('until today', c.today - 5, c.today), ('past', c.today - 12, c.today - 3), ('future', c.today + 1, c.today + 20)) v(period, f, t);
select is((select string_agg(k || ' ' || period || ' ' || jsonb_array_length(j -> 'days') || coalesce(' ' || ((j -> 'days' -> -1 ->> 'date')::date - today), ''), ', ' order by k, period) from seen_page),
  'east future 0, east past 10 -3, east running 6 0, east until today 6 0, west future 0, west past 10 -3, west running 6 0, west until today 6 0', 'DAY-1 the page has no row after the local today');
select is((select count(*)::int from seen_page a join seen_page b on b.k = a.k and b.period = 'until today' where a.period = 'running' and a.j = b.j), 2, 'DAY-2 a period in progress is the period until today: every total, the trend, the notices and the counts');
select is((select count(*)::int from seen_page s where s.period <> 'future' and (s.j -> 'summary' ->> 'fixed')::numeric
    = (select sum(dp_month_part(10000000, w.working_days_in_month, w.is_last_working_day, true)) from org_working_days(s.org, s.f, least(s.t, s.today)) w where w.is_working)), 6, 'DAY-3 a monthly cost is divided by the working days of the whole month');
select is((select string_agg(distinct (select string_agg(x.key || ' ' || coalesce(x.value #>> '{}', 'null'), ', ' order by x.key) from jsonb_each(s.j -> 'summary') x where x.key <> 'trend') || ' trend ' || (s.j -> 'summary' -> 'trend' ->> 'state'), ' | ') from seen_page s where s.period = 'future'),
  'averageProfit null, best null, costIncompleteDays 0, countedDays 0, estimateFixed 0, estimateVariable 0, failedDays 0, fixed 0, lossDays 0, margin null, noReportCost 0, noReportDays 0, notCompleteDays 0, profit 0, revenue 0, unused 0, variable 0, worst null trend not_enough',
  'DAY-4 a period that starts after today has zero totals and no average');
select is((select string_agg((s.j -> 'summary' -> 'trend' ->> 'days') || ' ' || (s.j -> 'summary' -> 'trend' ->> 'state'), ', ' order by k) from (select k, pg_temp.page(k || '-admin', k || '-site', today - 2, today + 60) as j from clock) s), '7 negative, 7 negative', 'DAY-5 the trend looks back from today, not from the end of the period');
select is((select string_agg(jsonb_array_length(a.j -> 'rows') || ' ' || (a.j = b.j) || ' ' || ((a.j -> 'rows' -> 0 ->> 'profit')::numeric = (p.j -> 'summary' ->> 'profit')::numeric) || ' ' || (z.j -> 'rows' -> 0 ->> 'profit') || ' ' || (z.j -> 'total' ->> 'profit'), ', ' order by c.k)
    from clock c join seen_page p on p.k = c.k and p.period = 'running'
    cross join lateral (select pg_temp.projects(c.k || '-admin', c.today - 5, c.today + 20) as j) a cross join lateral (select pg_temp.projects(c.k || '-admin', c.today - 5, c.today) as j) b
    cross join lateral (select pg_temp.projects(c.k || '-admin', c.today + 1, c.today + 20) as j) z), '1 true true 0 0, 1 true true 0 0', 'DAY-6 the list of projects stops at today and shows the profit of the page');
select is((select string_agg(pg_temp.names(pg_temp.left_out(k || '-admin', today - 5, today + 20)) || ' / ' || (pg_temp.left_out(k || '-pm', today - 5, today + 20) ->> 'peopleCount') || ' / ' || pg_temp.names(pg_temp.left_out(k || '-admin', today + 1, today + 20)), ', ' order by k) from clock),
  '1: later no_record_no_home 0 / 1 / 0: -, 1: later no_record_no_home 0 / 1 / 0: -', 'DAY-7 the left-out list stops at today: a home project that starts tomorrow does not count yet');
select is((select string_agg(pg_temp.call(k || '-admin', format($q$select public.daily_profit_day('{"project_id":"%s","date":"%s"}') ->> 'date'$q$, pg_temp.u(k || '-site'), today + 1)) || ' ' ||
    (pg_temp.call(k || '-admin', format($q$select public.daily_profit_day('{"project_id":"%s","date":"%s"}') ->> 'date'$q$, pg_temp.u(k || '-site'), today)) = today::text), ', ' order by k) from clock), '23514 DP_BAD_DATE true, 23514 DP_BAD_DATE true', 'DAY-8 the day read has today and refuses tomorrow');

-- ── 3 one definition of a live bill ─────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
select pg_temp.buy('lb', 'f6'), pg_temp.bill('live', 'lb', 10), pg_temp.bill('void', 'lb', 10), pg_temp.bill('gone', 'lb', 10), pg_temp.bill('stat', 'lb', 10), pg_temp.bill('bare', 'lb', null);
update procurement_invoices set voided_at = now(), erp_cancelled_at = now(), voided_by = pg_temp.u('admin'), void_reason = 'made up' where id = pg_temp.u('void');
update procurement_invoices set erp_cancelled_at = now() where id = pg_temp.u('gone');
update procurement_invoices set erp_docstatus = 2 where id = pg_temp.u('stat');
set local session_replication_role = origin;
select is((select array_agg(b.invoice_id) from dp_live_bills(pg_temp.u('org'), array[pg_temp.u('f6')]) b), array[pg_temp.u('live')], 'BILL-1 a voided, a cancelled and an empty bill are not live');
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'voided_at'
            and p.proname ~ '^(dp_cost_|dp_direct_goods|dp_goods_|dp_waiting_|dp_day_|dp_period|dp_live_|dp_unsettled_|daily_profit_(page|day|projects|left_out)$)'), 'dp_live_bills', 'BILL-2 one function decides which bills are live');
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'public\.payments'
            and p.proname ~ '^(dp_cost_|dp_direct_goods|dp_goods_|dp_waiting_|dp_day_|dp_period|dp_live_|dp_unsettled_|daily_profit_(page|day|projects|left_out)$)'), 'dp_live_payments', 'BILL-3 one function decides which payments count');
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(dp_|daily_profit_)' and p.prosrc ~ '/ *(\w+\.)?(p_)?working_days'), 'dp_month_part',
  'PART-1 one function takes the part of a monthly cost that one day carries');

select * from finish();
rollback;
