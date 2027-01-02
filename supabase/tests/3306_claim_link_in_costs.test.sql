-- 3306_claim_link_in_costs.test.sql — project cost, work order cost and the approval figures count a purchase and the claim line that names it once.
-- Migrations under test: 3306 (the link, project cost, the approval figures) and 3309 (work order cost).
-- The rule: a line that names a purchase adds nothing in a figure where that purchase counts. Until then the line counts.
-- MUTATION NOTES (break the rule in the migration; the named assertion must go red; restore):
--   mut:link_project_cost ... 'linked: the purchase counts and the line adds nothing'
--   mut:link_erp_link ....... 'a purchase that only the accounting system holds does not count here, so the line counts'
--   mut:link_zero ........... 'a payment of zero is no cost, so the line counts'
--   mut:link_stock .......... 'goods in stock: the issue carries the purchase and the line adds nothing'
--   mut:link_whole_claim .... 'a claim that adds nothing leaves every category known'
--   mut:link_approval_open .. 'approval: an open order carries an approved claim'
--   mut:link_approval_paid .. 'approval: an open order carries a paid claim'
--   mut:link_approval_line .. 'approval, budget line: an open order carries an approved claim'
--   mut:link_approval_hold .. 'approval: an approved request carries the claim'
--   mut:link_approval_role .. 'a person without approval authority reads no line'
--   mut:link_wo_bill ........ 'a purchase of another work order: that order has the cost and this one has none'
--   mut:link_wo_balance ..... 'a purchase paid without a bill: its order names the work order, and the line adds nothing'
--   mut:link_wo_stock ....... 'goods in stock: the issue carries the purchase and the line adds nothing'
--   mut:link_wo_stock_none .. 'goods issued without a work order: the work order keeps the claim'
--   mut:link_wo_moved ....... 'goods moved to another warehouse: the issue carries the purchase'
--   mut:link_wo_empty ....... 'goods used up before: the later goods of the same item carry another purchase'
--   mut:link_wo_returned .... 'goods issued and returned: the purchase costs nothing there, so the line counts'
--   mut:link_wo_as_of ....... 'performance, before the purchase: the line counts'
--   mut:link_wo_recovered ... 'performance, before the purchase: the line counts'
--   mut:link_labour_own ..... 'the salary check: a purchase of another category or of an earlier day takes nothing off'
--   mut:link_line_category .. 'approval, budget line: an open order without a category takes nothing off'
--   mut:link_line_stock ..... 'approval, budget line: goods in stock are spent on Materials and carry the claim there'
--   mut:link_wo_none ........ 'a purchase of no work order: the work order counts the line'
--   mut:link_wo_overlap ..... 'an approved claim on several purchases: the page adds only the line without a purchase'
--   mut:link_wo_shown ....... 'the record stays in the list without an amount'
--   mut:link_wo_performance . 'performance: the actual cost leaves out the line of the counted purchase'
--   mut:link_wo_left_out .... 'left out: a waiting claim on a counted purchase brings no cost'
--   mut:link_labour_check ... 'the salary check adds a claim that adds nothing as zero'
--   mut:link_labour_shown ... 'the salary check still lists the claim that adds nothing, and says why'
--   mut:link_used_order ..... 'budget used: an unpaid order carries its paid claim'
--   mut:link_used_paid ...... 'budget used: an approved claim is in no spending, so nothing is taken off'
--   mut:link_used_list ...... 'the list of projects: the order and its claim put no project at risk'
--   mut:link_used_risk ...... 'the company dashboard: the order and its claim put no project at risk'
--   mut:link_used_category .. 'budget left by category: an unpaid order carries its paid claim'
--   mut:link_used_ratio ..... 'the company dashboard: the share of the budget holds the order once'
--   mut:link_same_project ... 'a purchase that is on another project now: the claim keeps its cost'
--   mut:link_same_org ....... 'a purchase of another organisation: the claim keeps its cost'
--   mut:link_hidden_reason .. 'an engineer reads no purchase reason for a purchase that they cannot open'
--   mut:link_hidden_bill .... 'a purchase with its bill on a work order of the engineer: the reason names it'
--   mut:link_hidden_balance . 'a purchase paid without a bill on a work order of the engineer: the reason names it'
begin;
create extension if not exists pgtap;
select plan(142);

-- ── fixture ─────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('cl3306-' || k)::uuid $$;
create function pg_temp.act_as(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true) $$;
set local session_replication_role = replica;   -- the readers are under test, not the create path of each record
insert into organizations (id, name, default_currency, default_timezone, performance_indices_enabled) values
  (pg_temp.u('org'), 'Link Org', 'IDR', 'UTC', true), (pg_temp.u('org2'), 'Link Other', 'IDR', 'UTC', false);
insert into org_plans (org_id, plan_id) values (pg_temp.u('org'), 'enterprise'), (pg_temp.u('org2'), 'enterprise');
insert into auth.users (id, email) select pg_temp.u(k), 'cl3306-' || k || '@example.invalid' from unnest(array['fin','eng','pm','pm2','other']) k;
insert into profiles (id, org_id, full_name, email, role, status) values
  (pg_temp.u('fin'), pg_temp.u('org'), 'Made-up Finance', 'cl3306-fin@example.invalid', 'Finance', 'active'),
  (pg_temp.u('eng'), pg_temp.u('org'), 'Made-up Claimant', 'cl3306-eng@example.invalid', 'Engineer', 'active'),
  (pg_temp.u('pm'), pg_temp.u('org'), 'Made-up Manager', 'cl3306-pm@example.invalid', 'Project Manager', 'active'),
  (pg_temp.u('pm2'), pg_temp.u('org'), 'Made-up Second Manager', 'cl3306-pm2@example.invalid', 'Project Manager', 'active'),
  (pg_temp.u('other'), pg_temp.u('org2'), 'Made-up Stranger', 'cl3306-other@example.invalid', 'Admin', 'active');
insert into stock_issue_cost_settings (org_id, effective_on) values (pg_temp.u('org'), '2026-01-01');

-- one project with an active budget and two issued work orders, k1 and k2
create function pg_temp.project(k text) returns void language sql as $$
  insert into projects (id, org_id, pmo_project_number, name, status, project_manager_id, currency) values (pg_temp.u(k), pg_temp.u('org'), 'CL-' || k, 'Link ' || k, 'Ongoing Project', pg_temp.u('pm'), 'IDR');
  insert into budget_versions (id, org_id, project_id, version, name, status, currency) values (pg_temp.u(k || 'b'), pg_temp.u('org'), pg_temp.u(k), 1, 'v1', 'Active', 'IDR');
  insert into budget_line_items (org_id, budget_version_id, category, description, budgeted_amount) values (pg_temp.u('org'), pg_temp.u(k || 'b'), 'Materials', 'made up', 9000);
  insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency)
  select pg_temp.u(k || n), pg_temp.u('org'), pg_temp.u(k), k || n, 'Issued', 5000, 'exclusive', 0, 'IDR' from generate_series(1, 2) n $$;
create function pg_temp.pay(k text, paid numeric, wo text default null, day date default '2026-05-10') returns void language sql as $$
  insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount, work_order_id, vi_number)
  select pg_temp.u(k || 'bill'), pg_temp.u('org'), pg_temp.u(k), 'Received', day, paid, 'IDR', 'exclusive', 0, pg_temp.u(wo), k where paid <> 0;
  insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency)
  values (pg_temp.u('org'), pg_temp.u(k), case when paid <> 0 then pg_temp.u(k || 'bill') end, 'Paid', day, paid, 'IDR') $$;
-- a purchase. paid: one payment, which a bill carries. wo: the work order of that bill
create function pg_temp.buy(k text, prj text, paid numeric default null, wo text default null, st text default 'Ordered', total numeric default 1000,
                            day date default '2026-05-10', cat text default 'Materials', org text default null) returns void language sql as $$
  insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, origin)
  values (pg_temp.u(k), pg_temp.u('org'), k, st::procurement_status, total, pg_temp.u(prj), 'IDR', cat::budget_category, org);
  select pg_temp.pay(k, paid, wo, day) where paid is not null $$;
-- a claim with lines [[amount, purchase], ...]
create function pg_temp.claim(k text, prj text, lines jsonb, st text default 'Paid', wo text default null, day date default '2026-06-10', cat text default 'Materials') returns void language sql as $$
  insert into expense_claims (id, org_id, kind, claimant_id, project_id, budget_category, title, amount, currency, status, submitted_at, approved_at, paid_at, paid_on, work_order_id, claim_number)
  values (pg_temp.u(k), pg_temp.u('org'), 'claim', pg_temp.u('eng'), pg_temp.u(prj), cat::budget_category, k, (select sum((e ->> 0)::numeric) from jsonb_array_elements(lines) e), 'IDR', st::expense_claim_status,
          now(), now(), case when st = 'Paid' then now() end, case when st = 'Paid' then day end, pg_temp.u(wo), k);
  insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount, procurement_id)
  select pg_temp.u(k || n), pg_temp.u('org'), pg_temp.u(k), day, 'Other', 'made up', (e ->> 0)::numeric, pg_temp.u(e ->> 1) from jsonb_array_elements(lines) with ordinality x(e, n) $$;
create function pg_temp.step(k text, st text) returns void language sql as $$
  update expense_claims set status = st::expense_claim_status, paid_on = case when st = 'Paid' then date '2026-06-10' end, paid_at = case when st = 'Paid' then now() end where id = pg_temp.u(k) $$;

-- ── the figures, as Finance reads them ──────────────────────────────────────────────────────────────
create function pg_temp.one(variadic v numeric[]) returns text language sql immutable as $$ select string_agg(distinct coalesce(trim_scale(round(x, 2))::text, 'unknown'), ' / ') from unnest(v) x $$;
-- project cost: the project page, the spent position, the list of projects and the budget table give one number
create function pg_temp.cost(prj text) returns text language sql as $$
  select pg_temp.one((select sum(source_sum) from project_finance_actuals(pg_temp.u(prj))), (select amount from project_pmo_spent_position(pg_temp.u(prj))),
                     (select spent from project_pmo_positions(array[pg_temp.u(prj)])), (select coalesce(sum(amount), 0) from project_pmo_paid_by_category(pg_temp.u(prj)))) $$;
-- work order cost: the cost rows, the board, the cost categories and the performance indices give one number
create function pg_temp.wo(prj text, n int default 1) returns text language sql as $$
  select pg_temp.one(
    (select coalesce(sum(amount::numeric), 0) from work_order_cost_amounts(pg_temp.u(prj)) where work_order_id = pg_temp.u(prj || n) and reason in ('counted', 'unresolved-direct')),
    (select (e ->> 'direct')::numeric from jsonb_array_elements(work_order_dashboard_costs(array[pg_temp.u(prj)])) e where e ->> 'workOrderId' = pg_temp.u(prj || n)::text),
    (select coalesce((r -> 'uncategorised' ->> 'actual')::numeric, 0) from work_order_cost_category_rollup(pg_temp.u(prj || n)) r),
    (select (e ->> 'ac')::numeric from jsonb_array_elements(get_work_order_performance(pg_temp.u(prj), '2027-06-30') -> 'rows') e where e ->> 'work_order_id' = pg_temp.u(prj || n)::text),
    (select (e ->> 'ac')::numeric from jsonb_array_elements(work_order_cost_tab_bundle(pg_temp.u(prj), false, true, '2027-06-30') -> 'performance' -> 'data' -> 'rows') e where e ->> 'work_order_id' = pg_temp.u(prj || n)::text)) $$;
-- the total of the cost page, and its part without a work order
create function pg_temp.page(prj text) returns text language sql as $$
  select trim_scale(coalesce(sum(amount::numeric), 0)) || ', no work order ' || trim_scale(coalesce(sum(amount::numeric) filter (where work_order_id is null), 0))
    from work_order_cost_amounts(pg_temp.u(prj)) where reason in ('counted', 'unassigned') $$;
create function pg_temp.record(prj text, claim text) returns text language sql as $$
  select string_agg(reason || ' ' || coalesce(trim_scale(amount::numeric)::text, 'no amount'), ', ') from work_order_cost_amounts(pg_temp.u(prj)) where source = 'expense_claim' and record_id = pg_temp.u(claim) $$;
-- the approval figures: all that is used of the project, and of its budget line Materials
create function pg_temp.used(prj text) returns text language sql as $$
  select 'project ' || trim_scale((f.figures ->> 'proj_spent')::numeric + (f.figures ->> 'proj_open')::numeric + (f.figures ->> 'proj_reserved')::numeric) || ', line '
      || trim_scale(coalesce((f.figures -> 'recorded' -> 'Materials' ->> 'amount')::numeric, 0) + coalesce((select (l.figures ->> 'other_used')::numeric from spend_approval_line_figures(array[pg_temp.u(prj)]) l where l.category = 'Materials'), 0))
    from spend_approval_project_figures(array[pg_temp.u(prj)]) f $$;

-- ── linked and not linked ───────────────────────────────────────────────────────────────────────────
select pg_temp.project(k) from unnest(array['free','link','first','wait','gone','gonepaid','part','more','less','two','pair','zero','erp','stock','nocat','year','order2','none','nonewait','nonemore','nonepart','nobill','labour','hold','open','draft','left']) k;
select pg_temp.buy('freep', 'free', 1000, 'free1'), pg_temp.claim('freec', 'free', '[[1000, null]]', 'Paid', 'free1');
select pg_temp.buy('linkp', 'link', 1000, 'link1'), pg_temp.claim('linkc', 'link', '[[1000, "linkp"]]', 'Paid', 'link1');
set local role authenticated;
select pg_temp.act_as('fin');
select is(pg_temp.cost('free'), '2000', 'not linked: project cost adds both');
select is(pg_temp.wo('free'), '2000', 'not linked: work order cost adds both');
select is(pg_temp.page('free'), '2000, no work order 0', 'not linked: the cost page adds both');
select is(pg_temp.record('free', 'freec'), 'counted 1000', 'not linked: the record shows its amount');
select is(pg_temp.cost('link'), '1000', 'linked: the purchase counts and the line adds nothing');
select is(pg_temp.wo('link'), '1000', 'linked: work order cost counts the purchase only');
select is(pg_temp.page('link'), '1000, no work order 0', 'linked: the cost page counts the spending once');
select is(pg_temp.record('link', 'linkc'), 'counted-with-purchase no amount', 'the record stays in the list without an amount');
select is((select trim_scale(recorded) from get_budget_comparison(pg_temp.u('link')) where category = 'Materials'), 1000::numeric, 'plan against actual counts the spending once');
select is((select trim_scale((e.sources -> 'finances' -> 'data' -> 'actuals' ->> 'total')::numeric) from project_plan_actual_sources(array[pg_temp.u('link')]) e), 1000::numeric, 'the plan against actual of several projects counts it once');

-- ── the order of events ─────────────────────────────────────────────────────────────────────────────
reset role;
select pg_temp.buy('firstp', 'first'), pg_temp.claim('firstc', 'first', '[[1000, "firstp"]]', 'Paid', 'first1');
select pg_temp.buy('waitp', 'wait', 1000, 'wait1'), pg_temp.claim('waitc', 'wait', '[[1000, "waitp"]]', 'Submitted', 'wait1');
set local role authenticated;
select is(pg_temp.cost('first'), '1000', 'the claim is paid first: the line counts while the purchase does not');
select is(pg_temp.wo('first'), '1000', 'the claim is paid first: the work order counts the line');
select is(pg_temp.record('first', 'firstc'), 'counted 1000', 'the claim is paid first: the record shows its amount');
reset role; select pg_temp.pay('firstp', 1000, 'first1'); set local role authenticated;
select is(pg_temp.cost('first'), '1000', 'the purchase is paid after the claim: the purchase takes over');
select is(pg_temp.wo('first'), '1000', 'the purchase is paid after the claim: the work order counts once');
select is(pg_temp.record('first', 'firstc'), 'counted-with-purchase no amount', 'the purchase is paid after the claim: the line adds nothing now');
select is(pg_temp.cost('wait') || ' ' || pg_temp.wo('wait'), '1000 1000', 'the purchase first, the claim waits: one cost');
reset role; select pg_temp.step('waitc', 'Approved'); set local role authenticated;
select is(pg_temp.cost('wait') || ' ' || pg_temp.wo('wait') || ' ' || pg_temp.page('wait'), '1000 1000 1000, no work order 0', 'the purchase first, the claim is approved: one cost');
reset role; select pg_temp.step('waitc', 'Paid'); set local role authenticated;
select is(pg_temp.cost('wait') || ' ' || pg_temp.wo('wait') || ' ' || pg_temp.page('wait'), '1000 1000 1000, no work order 0', 'the purchase first, the claim is paid: one cost');

-- ── cancelled, partly paid, higher, lower ───────────────────────────────────────────────────────────
reset role;
select pg_temp.buy('gonep', 'gone', st => 'Cancelled'), pg_temp.claim('gonec', 'gone', '[[1000, "gonep"]]', 'Paid', 'gone1');
select pg_temp.buy('gonepaidp', 'gonepaid', 300, 'gonepaid1', 'Cancelled'), pg_temp.claim('gonepaidc', 'gonepaid', '[[1000, "gonepaidp"]]', 'Paid', 'gonepaid1');
select pg_temp.buy('partp', 'part', 400, 'part1'), pg_temp.claim('partc', 'part', '[[1000, "partp"]]', 'Paid', 'part1');
select pg_temp.buy('morep', 'more', 1000, 'more1'), pg_temp.claim('morec', 'more', '[[1200, "morep"]]', 'Paid', 'more1');
select pg_temp.buy('lessp', 'less', 1000, 'less1'), pg_temp.claim('lessc', 'less', '[[700, "lessp"]]', 'Paid', 'less1');
select pg_temp.buy('twop', 'two', 1000, 'two1'), pg_temp.claim('twoc', 'two', '[[600, "twop"], [400, "twop"], [50, null]]', 'Paid', 'two1');
select pg_temp.buy('pairp', 'pair', 1000, 'pair1'), pg_temp.buy('pairq', 'pair'), pg_temp.claim('pairc', 'pair', '[[1000, "pairp"], [30, "pairq"]]', 'Paid', 'pair1'), pg_temp.claim('paird', 'pair', '[[5, "pairp"]]', 'Paid', 'pair1');
select pg_temp.buy('zerop', 'zero', 0), pg_temp.claim('zeroc', 'zero', '[[1000, "zerop"]]', 'Paid', 'zero1');
select pg_temp.buy('erpp', 'erp', 1000, null, org => 'erp_link'), pg_temp.claim('erpc', 'erp', '[[1000, "erpp"]]', 'Paid', 'erp1');
set local role authenticated;
select is(pg_temp.cost('gone') || ' ' || pg_temp.wo('gone'), '1000 1000', 'a cancelled purchase without a payment does not count, so the line counts');
select is(pg_temp.cost('gonepaid') || ' ' || pg_temp.wo('gonepaid'), '300 300', 'a cancelled purchase with a payment counts its payment, so the line adds nothing');
select is(pg_temp.cost('part') || ' ' || pg_temp.wo('part'), '400 400', 'a purchase that is partly paid counts what was paid, and the line adds nothing');
select is(pg_temp.cost('more') || ' ' || pg_temp.wo('more') || ' ' || pg_temp.page('more'), '1000 1000 1000, no work order 0', 'a claim higher than the purchase: the amount of the purchase counts');
select is(pg_temp.cost('less') || ' ' || pg_temp.wo('less') || ' ' || pg_temp.page('less'), '1000 1000 1000, no work order 0', 'a claim lower than the purchase: the amount of the purchase counts');
select is(pg_temp.cost('two') || ' ' || pg_temp.wo('two') || ' ' || pg_temp.page('two'), '1050 1050 1050, no work order 0', 'two lines on one purchase add nothing, and the line without a purchase counts');
select is(pg_temp.record('two', 'twoc'), 'counted 50', 'the record shows the part that counts');
select is(pg_temp.cost('pair') || ' ' || pg_temp.wo('pair'), '1030 1030', 'each line asks its own purchase, also over two claims');
select is(pg_temp.cost('zero') || ' ' || pg_temp.wo('zero'), '1000 1000', 'a payment of zero is no cost, so the line counts');
select is(pg_temp.cost('erp') || ' ' || pg_temp.wo('erp'), '1000 1000', 'a purchase that only the accounting system holds does not count here, so the line counts');

-- ── a purchase that is on another project now ───────────────────────────────────────────────────────
-- The guards refuse such a move. The reader of the link asks again, so that a purchase of another project never removes a cost.
reset role;
select pg_temp.project(k) from unnest(array['away','dest','awayopen','awayorg']) k;
select pg_temp.buy('awayp', 'away', 1000), pg_temp.claim('awayc', 'away', '[[1000, "awayp"]]', 'Paid', 'away1');
select pg_temp.buy('awayopenp', 'awayopen'), pg_temp.claim('awayopenc', 'awayopen', '[[1000, "awayopenp"]]', 'Approved');
select pg_temp.buy('awayorgp', 'awayorg', 1000), pg_temp.claim('awayorgc', 'awayorg', '[[1000, "awayorgp"]]', 'Paid', 'awayorg1');
set local role authenticated;
select is(pg_temp.cost('away') || ' ' || pg_temp.wo('away'), '1000 1000', 'before the move: the spending counts once');
select is(pg_temp.used('awayopen'), 'project 1000, line 1000', 'before the move: the open order carries the claim');
reset role;
update procurements set project_id = pg_temp.u('dest') where id in (pg_temp.u('awayp'), pg_temp.u('awayopenp'));
update procurements set org_id = pg_temp.u('org2') where id = pg_temp.u('awayorgp');
select is((select count(*)::int from claim_line_purchases(pg_temp.u('org'), array[pg_temp.u('away'), pg_temp.u('awayopen'), pg_temp.u('dest')])), 0, 'a purchase that is on another project now gives no link, on either project');
select is((select count(*)::int from claim_line_purchases(pg_temp.u('org'), array[pg_temp.u('awayorg')])), 0, 'a purchase of another organisation: the claim keeps its cost');
set local role authenticated;
select is(pg_temp.cost('away') || ' ' || pg_temp.wo('away') || ' ' || pg_temp.record('away', 'awayc'), '1000 1000 counted 1000', 'a purchase that is on another project now: the claim keeps its cost');
select is(pg_temp.cost('dest'), '1000', 'a purchase that is on another project now: that project has the cost of the purchase');
select is(pg_temp.used('awayopen'), 'project 1000, line 1000', 'an order that is on another project now: the claim keeps its amount in the approval figures');

-- ── goods in stock, categories and years ────────────────────────────────────────────────────────────
reset role;
select pg_temp.buy('stockp', 'stock'), pg_temp.claim('stockc', 'stock', '[[1000, "stockp"]]', 'Paid', 'stock1');
select pg_temp.buy('nocatp', 'nocat', 1000, 'nocat1'), pg_temp.claim('nocatc', 'nocat', '[[1000, "nocatp"]]', 'Paid', 'nocat1', cat => null);
select pg_temp.buy('yearp', 'year', 1000, 'year1', day => '2025-05-10'), pg_temp.claim('yearc', 'year', '[[1000, "yearp"]]', 'Paid', 'year1');
-- one posted stock document of one line. wo: an issue, a return or a count of that work order. src: the issue that a return cites
create function pg_temp.stock(k text, kind text, item text, qty numeric, val numeric, after_qty numeric, prj text default null, wo text default null, buy text default null,
                              day date default '2026-05-14', wh text default 'wh', src text default null) returns void language sql as $$
  insert into stock_documents (id, org_id, number, kind, status, warehouse_id, to_warehouse_id, project_id, work_order_id, procurement_id, occurred_on, created_by, posted_by, posted_at)
  values (pg_temp.u(k), pg_temp.u('org'), k, kind, 'Posted', pg_temp.u(wh), case when kind = 'transfer' then pg_temp.u('wh2') end, pg_temp.u(prj), pg_temp.u(wo), pg_temp.u(buy), day, pg_temp.u('fin'), pg_temp.u('fin'), now());
  insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, project_id, source_line_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
  select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(k || 'l'), pg_temp.u(item), pg_temp.u(wh), pg_temp.u(prj), pg_temp.u(src || 'l'), kind, qty, val, after_qty, 0, day, pg_temp.u('fin');
  insert into stock_ledger (org_id, document_id, line_id, item_id, warehouse_id, kind, qty_delta, value_delta, qty_after, value_after, occurred_on, posted_by)
  select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(k || 'l'), pg_temp.u(item), pg_temp.u('wh2'), kind, -qty, -val, -qty, 0, day, pg_temp.u('fin') where kind = 'transfer' $$;
select pg_temp.stock('rcv', 'receive', 'item', 1, 1000, 1, buy => 'stockp', day => '2026-05-12'), pg_temp.stock('iss', 'issue', 'item', -1, -1000, 0, 'stock', 'stock1');
set local role authenticated;
select is(pg_temp.cost('stock') || ' ' || pg_temp.wo('stock'), '1000 1000', 'goods in stock: the issue carries the purchase and the line adds nothing');
select is((select count(*)::int from project_finance_actuals(pg_temp.u('nocat')) where category is null), 0, 'a claim that adds nothing leaves every category known');
select is((select trim_scale(actuals_to_date) from project_finance_actuals(pg_temp.u('nocat')) where category = 'Materials'), 1000::numeric, 'the category of the purchase holds the cost');
select is((select coalesce(sum(amount), 0) from project_pmo_paid_by_category(pg_temp.u('year'), '2025-01-01', '2025-12-31')), 1000::numeric, 'the year of the purchase holds the cost');
select is((select coalesce(sum(amount), 0) from project_pmo_paid_by_category(pg_temp.u('year'), '2026-01-01', '2026-12-31')), 0::numeric, 'the year of the claim holds no second cost');

-- Goods in stock cost when they are issued. A work order counts the purchase only when its goods went to a work order of the project.
reset role;
select pg_temp.project(k) from unnest(array['sfree','swait','sother','sret','sgone','smove','splace','sleft']) k;
select pg_temp.buy(k || 'p', k), pg_temp.claim(k || 'c', k, format('[[1000, "%sp"]]', k)::jsonb, 'Paid', k || '1'), pg_temp.stock(k || 'r', 'receive', k, 1, 1000, 1, buy => k || 'p', day => '2026-05-12')
  from unnest(array['sfree','swait','sother','sret','sgone','smove','splace']) k;
select pg_temp.stock('sfreei', 'issue', 'sfree', -1, -1000, 0, 'sfree');
select pg_temp.stock('sotheri', 'issue', 'sother', -1, -1000, 0, 'sother', 'sother2');
select pg_temp.stock('sreti', 'issue', 'sret', -1, -1000, 0, 'sret', 'sret1');
select pg_temp.stock('sretb', 'return', 'sret', 1, 1000, 1, 'sret', 'sret1', src => 'sreti');
select pg_temp.stock('sgonei', 'issue', 'sgone', -1, -1000, 0, 'sgone');
select pg_temp.stock('sgoner2', 'receive', 'sgone', 1, 300, 1);
select pg_temp.stock('sgonei2', 'issue', 'sgone', -1, -300, 0, 'sgone', 'sgone1');
select pg_temp.stock('smovet', 'transfer', 'smove', -1, -1000, 0);
select pg_temp.stock('smovei', 'issue', 'smove', -1, -1000, 0, 'smove', 'smove1', wh => 'wh2');
select pg_temp.stock('splacer2', 'receive', 'splace', 1, 300, 1, wh => 'wh2');
select pg_temp.stock('splacei', 'issue', 'splace', -1, -300, 0, 'splace', 'splace1', wh => 'wh2');
select pg_temp.buy('sleftp', 'sleft'), pg_temp.claim('sleftc', 'sleft', '[[1000, "sleftp"]]', 'Submitted', 'sleft1'), pg_temp.stock('sleftr', 'receive', 'sleft', 1, 1000, 1, buy => 'sleftp', day => '2026-05-12');
create function pg_temp.waiting(k text) returns text language sql as $$
  select coalesce((select e ->> 'total' from jsonb_array_elements(work_order_cost_left_out(pg_temp.u(k)) -> 'items') e where e ->> 'kind' = 'unapproved_claim'), 'none') $$;
set local role authenticated;
select is(pg_temp.wo('sfree') || ', ' || pg_temp.record('sfree', 'sfreec'), '1000, counted 1000', 'goods issued without a work order: the work order keeps the claim');
select is(pg_temp.cost('sfree') || ', ' || pg_temp.page('sfree'), '1000, 1000, no work order 0', 'goods issued without a work order: the project and the page count the spending once');
select is(pg_temp.wo('swait') || ', ' || pg_temp.record('swait', 'swaitc'), '1000, counted 1000', 'goods received and not issued: the work order keeps the claim');
select is(pg_temp.cost('swait') || ', ' || pg_temp.page('swait'), '0, 0, no work order -1000', 'goods received and not issued: project cost keeps its own stock rule, and the page agrees with it');
select is(pg_temp.wo('sother', 1) || ' ' || pg_temp.wo('sother', 2), '0 1000', 'goods issued to another work order: that order has the cost and this one has none');
select is(pg_temp.wo('sret'), '1000', 'goods issued and returned: the purchase costs nothing there, so the line counts');
select is(pg_temp.wo('sgone'), '1300', 'goods used up before: the later goods of the same item carry another purchase');
select is(pg_temp.wo('smove'), '1000', 'goods moved to another warehouse: the issue carries the purchase');
select is(pg_temp.wo('splace'), '1300', 'the same item from another warehouse: the goods of this purchase stay there, so the line counts');
select is(pg_temp.waiting('sleft1'), '1000.00', 'left out: a waiting claim on goods that are not issued brings its cost');
reset role; select pg_temp.stock('slefti', 'issue', 'sleft', -1, -1000, 0, 'sleft', 'sleft2'); set local role authenticated;
select is(pg_temp.waiting('sleft1'), 'none', 'left out: a waiting claim on goods that a work order has brings no cost');

-- ── performance on a day before the purchase ────────────────────────────────────────────────────────
-- The claim is 1,200 on 10 January and the purchase is 1,000 on 10 February, so each figure shows which of the two counts.
create function pg_temp.ac(prj text, day date, n int default 1) returns text language sql as $$
  select string_agg(distinct concat_ws(' ', trim_scale((e ->> 'ac')::numeric), e ->> 'ac_status'), ' / ')
    from (select get_work_order_performance(pg_temp.u(prj), day) union all select work_order_cost_tab_bundle(pg_temp.u(prj), false, true, day) -> 'performance' -> 'data') f(d), jsonb_array_elements(f.d -> 'rows') e
   where e ->> 'work_order_id' = pg_temp.u(prj || n)::text $$;
reset role;
select pg_temp.project(k) from unnest(array['day','daymix','dayshut','dayshut2','daystock']) k;
select pg_temp.buy('dayp', 'day', 1000, 'day1', day => '2026-02-10'), pg_temp.claim('dayc', 'day', '[[1200, "dayp"]]', 'Paid', 'day1', '2026-01-10');
select pg_temp.buy('daymixp', 'daymix', 1000, 'daymix1', day => '2026-02-10'), pg_temp.claim('daymixc', 'daymix', '[[1200, "daymixp"], [50, null]]', 'Approved', 'daymix1', '2026-01-10');
select pg_temp.buy('dayshutp', 'dayshut', 1000, 'dayshut1', day => '2026-02-10'), pg_temp.claim('dayshutc', 'dayshut', '[[1200, "dayshutp"]]', 'Paid', 'dayshut1', '2026-01-10');
select pg_temp.buy('dayshut2p', 'dayshut2', 1000, 'dayshut22', day => '2026-02-10'), pg_temp.claim('dayshut2c', 'dayshut2', '[[1200, "dayshut2p"]]', 'Paid', 'dayshut21', '2026-01-10');
update work_orders set status = 'Closed', closed_at = '2026-01-20 08:00+00' where id in (pg_temp.u('dayshut1'), pg_temp.u('dayshut22'));
select pg_temp.buy('daystockp', 'daystock'), pg_temp.claim('daystockc', 'daystock', '[[1200, "daystockp"]]', 'Paid', 'daystock1', '2026-01-10'),
       pg_temp.stock('daystockr', 'receive', 'daystock', 1, 1000, 1, buy => 'daystockp', day => '2026-01-05');
select pg_temp.stock('daystocki', 'issue', 'daystock', -1, -1000, 0, 'daystock', 'daystock1', day => '2026-02-10');
set local role authenticated;
select is(pg_temp.ac('day', '2026-01-09'), '0 complete', 'performance, before the claim: nothing counts');
select is(pg_temp.ac('day', '2026-01-31'), '1200 complete', 'performance, before the purchase: the line counts');
select is(pg_temp.ac('day', '2026-02-10'), '1000 complete', 'performance, from the day of the purchase: the line adds nothing');
select is(pg_temp.ac('daymix', '2026-01-31') || ', ' || pg_temp.ac('daymix', '2026-02-10'), '1250 complete, 1050 complete', 'performance, a claim with a free line: the free line counts on both days');
select is(pg_temp.ac('dayshut', '2026-06-30'), '1200 complete', 'performance, a work order closed before the purchase: the line counts');
select is(pg_temp.ac('dayshut2', '2026-06-30'), '1200 complete', 'performance, the purchase is on a work order that closed before it: the line counts');
select is(pg_temp.ac('daystock', '2026-01-31') || ', ' || pg_temp.ac('daystock', '2026-02-10'), '1200 complete, 1000 complete', 'performance, goods in stock: the line counts until the day of the issue');
select pg_temp.act_as('pm');
select is(pg_temp.ac('day', '2026-01-31') || ', ' || pg_temp.ac('day', '2026-02-10'), '1200 complete, 1000 complete', 'performance: the Project Manager reads the same figures');
select pg_temp.act_as('fin');

-- ── a purchase of another work order, or of none ────────────────────────────────────────────────────
reset role;
select pg_temp.buy('order2p', 'order2', 1000, 'order22'), pg_temp.claim('order2c', 'order2', '[[1000, "order2p"]]', 'Paid', 'order21');
select pg_temp.buy('nonep', 'none', 1000), pg_temp.claim('nonec', 'none', '[[1000, "nonep"]]', 'Paid', 'none1');
select pg_temp.buy('nonewaitp', 'nonewait', 1000), pg_temp.claim('nonewaitc', 'nonewait', '[[1000, "nonewaitp"]]', 'Approved', 'nonewait1');
select pg_temp.buy('nonemorep', 'nonemore', 1000), pg_temp.claim('nonemorec', 'nonemore', '[[1200, "nonemorep"]]', 'Paid', 'nonemore1');
select pg_temp.buy('nonepartp', 'nonepart', 600), pg_temp.buy('nonepartq', 'nonepart', 200, 'nonepart2'),
       pg_temp.claim('nonepartc', 'nonepart', '[[600, "nonepartp"], [200, "nonepartq"], [40, null]]', 'Approved', 'nonepart1');
select pg_temp.buy('nobillp', 'nobill'), pg_temp.claim('nobillc', 'nobill', '[[1000, "nobillp"]]', 'Paid', 'nobill1');
insert into purchase_orders (id, org_id, procurement_id, po_number, status, currency, work_order_id) values (pg_temp.u('nobillo'), pg_temp.u('org'), pg_temp.u('nobillp'), 'CL-PO', 'Draft', 'IDR', pg_temp.u('nobill2'));
insert into payments (org_id, procurement_id, status, date, amount, currency) values (pg_temp.u('org'), pg_temp.u('nobillp'), 'Paid', '2026-05-10', 1000, 'IDR');
set local role authenticated;
-- A payment without a bill has no date in the cost rows, so the performance indices call the cost of that work order unknown, with or without a claim.
select is(pg_temp.cost('nobill') || ' ' || pg_temp.wo('nobill', 1) || ' ' || pg_temp.wo('nobill', 2), '1000 0 1000 / unknown', 'a purchase paid without a bill: its order names the work order, and the line adds nothing');
select is(pg_temp.page('nobill'), '1000, no work order 0', 'a purchase paid without a bill: the page counts the spending once');
select is(pg_temp.cost('order2') || ' ' || pg_temp.wo('order2', 1) || ' ' || pg_temp.wo('order2', 2), '1000 0 1000', 'a purchase of another work order: that order has the cost and this one has none');
select is(pg_temp.page('order2'), '1000, no work order 0', 'a purchase of another work order: the page counts the spending once');
select is(pg_temp.cost('none') || ' ' || pg_temp.wo('none'), '1000 1000', 'a purchase of no work order: the work order counts the line');
select is(pg_temp.page('none'), '1000, no work order 0', 'a purchase of no work order: the page counts the spending once');
select is(pg_temp.cost('nonewait') || ' ' || pg_temp.wo('nonewait') || ' ' || pg_temp.page('nonewait'), '1000 1000 1000, no work order 0', 'an approved claim on a purchase of no work order: the page counts the spending once');
select is(pg_temp.cost('nonemore') || ' ' || pg_temp.wo('nonemore') || ' ' || pg_temp.page('nonemore'), '1000 1200 1000, no work order -200', 'a higher claim on a purchase of no work order: the work order has the claim, the project has the purchase');
select is(pg_temp.cost('nonepart') || ' ' || pg_temp.wo('nonepart', 1) || ' ' || pg_temp.wo('nonepart', 2), '800 640 200', 'an approved claim on several purchases: each line asks its own purchase');
select is(pg_temp.page('nonepart'), '840, no work order 0', 'an approved claim on several purchases: the page adds only the line without a purchase');

-- ── budget used and budget left: spending and open orders together ──────────────────────────────────
-- The budget is 9,000. The order counts in these figures before it is paid, so its claim adds nothing there. Spending alone keeps the claim until the purchase is paid.
create function pg_temp.budget(prj text) returns text language sql as $$
  select 'spent ' || trim_scale(b.spent::numeric) || ', used ' || trim_scale(b.consumption::numeric) || ', left ' || trim_scale(-b.consumption_variance::numeric) from project_budget_positions(array[pg_temp.u(prj)]) b $$;
reset role;
select pg_temp.project(k) from unnest(array['b0','b1','b2','b3','b4','b5','b6','b7','b8','b9','bfree','brisk','bcat']) k;
select pg_temp.buy('b1p', 'b1'), pg_temp.claim('b1c', 'b1', '[[1000, "b1p"]]');
select pg_temp.buy('b2p', 'b2', 400), pg_temp.claim('b2c', 'b2', '[[1000, "b2p"]]');
select pg_temp.buy('b3p', 'b3', 1000), pg_temp.claim('b3c', 'b3', '[[1000, "b3p"]]');
select pg_temp.buy('b4p', 'b4', st => 'Cancelled'), pg_temp.claim('b4c', 'b4', '[[1000, "b4p"]]');
select pg_temp.buy('b5p', 'b5'), pg_temp.claim('b5c', 'b5', '[[1200, "b5p"]]');
select pg_temp.buy('b6p', 'b6'), pg_temp.claim('b6c', 'b6', '[[700, "b6p"]]');
select pg_temp.buy('b7p', 'b7'), pg_temp.claim('b7c', 'b7', '[[1000, "b7p"]]', 'Approved');
select pg_temp.buy('b8p', 'b8', st => 'Approved'), pg_temp.claim('b8c', 'b8', '[[1000, "b8p"]]');
select pg_temp.buy('b9p', 'b9'), pg_temp.claim('b9c', 'b9', '[[600, "b9p"], [50, null]]'), pg_temp.claim('b9d', 'b9', '[[400, "b9p"]]');
select pg_temp.buy('bfreep', 'bfree'), pg_temp.claim('bfreec', 'bfree', '[[1000, null]]');
select pg_temp.buy('bcatp', 'bcat'), pg_temp.claim('bcatc', 'bcat', '[[1000, "bcatp"], [25, null]]', cat => 'Subcontractors');
select pg_temp.buy('briskp', 'brisk', total => 8000), pg_temp.claim('briskc', 'brisk', '[[8000, "briskp"]]');
set local role authenticated;
select is(pg_temp.budget('b0'), 'spent 0, used 0, left 9000', 'budget used: a project without cost');
select is(pg_temp.budget('b1'), 'spent 1000, used 1000, left 8000', 'budget used: an unpaid order carries its paid claim');
select is(pg_temp.budget('b2'), 'spent 400, used 1000, left 8000', 'budget used: an order that is partly paid carries its claim');
select is(pg_temp.budget('b3'), 'spent 1000, used 1000, left 8000', 'budget used: a paid order carries its claim');
select is(pg_temp.budget('b4'), 'spent 1000, used 1000, left 8000', 'budget used: a cancelled order does not count, so the claim counts');
select is(pg_temp.budget('b5'), 'spent 1200, used 1000, left 8000', 'budget used: a claim higher than the order: the amount of the order counts');
select is(pg_temp.budget('b6'), 'spent 700, used 1000, left 8000', 'budget used: a claim lower than the order: the amount of the order counts');
select is(pg_temp.budget('b7'), 'spent 0, used 1000, left 8000', 'budget used: an approved claim is in no spending, so nothing is taken off');
select is(pg_temp.budget('b8'), 'spent 1000, used 1000, left 8000', 'budget used: an approved request is no open order, so the claim counts');
select is(pg_temp.budget('b9'), 'spent 1050, used 1050, left 7950', 'budget used: two claims on one order, and the line without a purchase counts');
select is(pg_temp.budget('bfree'), 'spent 1000, used 2000, left 7000', 'budget used: a claim without a purchase counts beside the order');
select is(pg_temp.budget('brisk'), 'spent 8000, used 8000, left 1000', 'budget used: a large order and its claim');
select is(project_list_health() -> pg_temp.u('brisk')::text ->> 'at_risk', 'false', 'the list of projects: the order and its claim put no project at risk');
select is((get_executive_dashboard() ->> 'projects_at_risk')::int, 0, 'the company dashboard: the order and its claim put no project at risk');
select is((select round((e ->> 'budget_used_ratio')::numeric, 3) from json_array_elements(get_executive_dashboard() -> 'attention_projects') e where e ->> 'id' = pg_temp.u('brisk')::text), 0.889, 'the company dashboard: the share of the budget holds the order once');
-- One budget category: what a screen adds back after it takes the spending and the open orders of the category off its budget. The claim is in the spending of its own category.
create function pg_temp.added_back(prj text) returns text language sql as $$
  select coalesce(string_agg((c ->> 'category') || ' ' || trim_scale((c ->> 'claims_on_orders')::numeric), ', ' order by c ->> 'category'), 'none')
    from jsonb_array_elements(get_project_finances(pg_temp.u(prj)) -> 'actuals' -> 'categories') c where c ? 'claims_on_orders' $$;
select is(pg_temp.added_back('b1'), 'Materials 1000', 'budget left by category: an unpaid order carries its paid claim');
select is(pg_temp.added_back('b2') || '; ' || pg_temp.added_back('b3') || '; ' || pg_temp.added_back('b4'), 'none; none; none', 'budget left by category: a purchase that is in the spending, or that does not count, adds nothing back');
select is(pg_temp.added_back('b5') || '; ' || pg_temp.added_back('b6') || '; ' || pg_temp.added_back('b9'), 'Materials 1200; Materials 700; Materials 1000', 'budget left by category: the amount of the claim lines on the order');
select is(pg_temp.added_back('bfree'), 'none', 'budget left by category: a claim without a purchase adds nothing back');
select is(pg_temp.added_back('bcat'), 'Subcontractors 1000', 'budget left by category: the claim is added back in its own category');
select is(pg_temp.budget('bcat'), 'spent 1025, used 1025, left 7975', 'budget used: a claim and its order in two categories count once');
select is((select bool_and(f.spent + o.amount - f.back = b.consumption::numeric) from unnest(array['b0','b1','b2','b3','b4','b5','b6','b7','b8','b9','bfree','brisk','bcat']) k
            cross join lateral project_budget_positions(array[pg_temp.u(k)]) b cross join lateral (select b.open_commitment::numeric as amount) o
            cross join lateral (select coalesce(sum((c ->> 'amount')::numeric), 0) as spent, coalesce(sum((c ->> 'claims_on_orders')::numeric), 0) as back
                                  from jsonb_array_elements(coalesce(nullif(get_project_finances(pg_temp.u(k)) -> 'actuals' -> 'categories', 'null'), '[]')) c) f), true, 'the categories of every project add up to the budget used of the project');
select pg_temp.act_as('pm');
select is(pg_temp.added_back('b1'), 'Materials 1000', 'budget left by category: the Project Manager reads the same figure');
select is(pg_temp.budget('b1'), 'spent 1000, used 1000, left 8000', 'budget used: the Project Manager reads the same figures');
select pg_temp.act_as('fin');
reset role; select pg_temp.pay('b1p', 1000); set local role authenticated;
select is(pg_temp.budget('b1'), 'spent 1000, used 1000, left 8000', 'budget used: the payment of the order changes nothing');

-- ── the approval figures ────────────────────────────────────────────────────────────────────────────
reset role;
select pg_temp.buy('openp', 'open'), pg_temp.claim('openc', 'open', '[[1000, "openp"], [60, null]]', 'Approved');
select pg_temp.buy('holdp', 'hold', st => 'Approved'), pg_temp.claim('holdc', 'hold', '[[1000, "holdp"]]', 'Approved');
select pg_temp.buy('draftp', 'draft', st => 'Draft'), pg_temp.claim('draftc', 'draft', '[[1000, "draftp"]]', 'Approved');
set local role authenticated;
select is(pg_temp.used('open'), 'project 1060, line 1060', 'approval: an open order carries an approved claim');
select is((select trim_scale((figures ->> 'other_used')::numeric) from spend_approval_line_figures(array[pg_temp.u('open')]) where category = 'Materials'), 1060::numeric, 'approval, budget line: an open order carries an approved claim');
reset role; select pg_temp.step('openc', 'Paid'); set local role authenticated;
select is(pg_temp.used('open'), 'project 1060, line 1060', 'approval: an open order carries a paid claim');
reset role; select pg_temp.pay('openp', 1000); set local role authenticated;
select is(pg_temp.used('open'), 'project 1060, line 1060', 'approval: the paid purchase carries the claim');
select is(pg_temp.used('hold'), 'project 1000, line 1000', 'approval: an approved request carries the claim');
reset role; select pg_temp.step('holdc', 'Paid'); set local role authenticated;
select is(pg_temp.used('hold'), 'project 1000, line 1000', 'approval: an approved request carries a paid claim');
select is(pg_temp.used('draft'), 'project 1000, line 1000', 'approval: a draft purchase does not count, so the claim counts');
select is(pg_temp.used('free'), 'project 2000, line 2000', 'approval: a claim without a purchase counts beside it');
select pg_temp.act_as('pm');
select is(pg_temp.used('open') || '; ' || pg_temp.used('hold'), 'project 1060, line 1060; project 1000, line 1000', 'approval: the Project Manager reads the same figures');

-- A budget line counts the purchases of its own category. A purchase of no category or of another one takes nothing off the claims of this line.
select pg_temp.act_as('fin');
reset role;
select pg_temp.project(k) from unnest(array['lnull','lother','lheld','lpaid','lstock']) k;
select pg_temp.buy('lnullp', 'lnull', cat => null), pg_temp.claim('lnullc', 'lnull', '[[1000, "lnullp"]]', 'Approved');
select pg_temp.buy('lotherp', 'lother', cat => 'Labor'), pg_temp.claim('lotherc', 'lother', '[[1000, "lotherp"], [60, null]]', 'Approved');
select pg_temp.buy('lheldp', 'lheld', st => 'Approved', cat => null), pg_temp.claim('lheldc', 'lheld', '[[1000, "lheldp"]]', 'Approved');
select pg_temp.buy('lpaidp', 'lpaid', 1000, cat => 'Equipment'), pg_temp.claim('lpaidc', 'lpaid', '[[1200, "lpaidp"]]');
select pg_temp.buy('lstockp', 'lstock', 1000, cat => 'Labor'), pg_temp.claim('lstockc', 'lstock', '[[1200, "lstockp"]]', 'Approved'),
       pg_temp.stock('lstockr', 'receive', 'lstock', 1, 1000, 1, buy => 'lstockp', day => '2026-05-12');
select pg_temp.stock('lstocki', 'issue', 'lstock', -1, -1000, 0, 'lstock');
set local role authenticated;
select is(pg_temp.used('lnull'), 'project 1000, line 1000', 'approval, budget line: an open order without a category takes nothing off');
select is(pg_temp.used('lother'), 'project 1060, line 1060', 'approval, budget line: an open order of another category takes nothing off');
select is(pg_temp.used('lheld'), 'project 1000, line 1000', 'approval, budget line: an approved request without a category takes nothing off');
select is(pg_temp.used('lpaid'), 'project 1000, line 1200', 'approval, budget line: a paid purchase of another category takes nothing off');
select is(pg_temp.used('lstock'), 'project 1000, line 1000', 'approval, budget line: goods in stock are spent on Materials and carry the claim there');
reset role; select pg_temp.step(k, 'Paid') from unnest(array['lnullc','lotherc','lheldc','lstockc']) k; set local role authenticated;
select is(concat_ws('; ', pg_temp.used('lnull'), pg_temp.used('lother'), pg_temp.used('lheld'), pg_temp.used('lstock')),
          'project 1000, line 1000; project 1060, line 1060; project 1000, line 1000; project 1000, line 1000', 'approval, budget line: the payment of the claim changes nothing');
select pg_temp.act_as('pm');
select is(pg_temp.used('lnull') || '; ' || pg_temp.used('lstock'), 'project 1000, line 1000; project 1000, line 1000', 'approval, budget line: the Project Manager reads the same figures');

-- ── the cost that is left out, and the salary check ─────────────────────────────────────────────────
reset role;
select pg_temp.buy('leftp', 'left', 1000, 'left2'), pg_temp.buy('leftq', 'left'), pg_temp.claim('leftc', 'left', '[[1000, "leftp"]]', 'Submitted', 'left1'),
       pg_temp.claim('leftd', 'left', '[[20, "leftp"], [30, "leftq"], [7, null]]', 'Submitted', 'left1');
select pg_temp.buy('labourp', 'labour', 1000, 'labour1', cat => 'Labor'), pg_temp.claim('labourc', 'labour', '[[1000, "labourp"]]', 'Paid', 'labour1', cat => 'Labor'), pg_temp.claim('labourd', 'labour', '[[80, null]]', 'Paid', cat => 'Labor');
set local role authenticated; select pg_temp.act_as('fin');
select is((select e - 'kind' from jsonb_array_elements(work_order_cost_left_out(pg_temp.u('left1')) -> 'items') e where e ->> 'kind' = 'unapproved_claim'),
          '{"count": 1, "total": "37.00", "currency": "IDR"}'::jsonb, 'left out: a waiting claim on a counted purchase brings no cost');
select is((select labour_count_double_check('2026-01-01') ->> 'total'), '1080.00', 'the salary check adds a claim that adds nothing as zero');
select is((select (labour_count_double_check('2026-01-01') ->> 'count')::int), 3, 'the salary check counts every record of its list');
select is((select string_agg(concat_ws(' ', e ->> 'title', e ->> 'amount', e ->> 'counted_with_purchase'), ', ' order by e ->> 'title') from jsonb_array_elements(labour_count_double_check('2026-01-01') -> 'rows') e),
          'labourc 0.00 true, labourd 80.00 false, labourp 1000.00 false', 'the salary check still lists the claim that adds nothing, and says why');
-- The list holds Labor purchases paid from the start date that do not cost as stock. Only those take a claim off.
reset role;
select pg_temp.buy('paym', 'labour', 1000), pg_temp.claim('paymc', 'labour', '[[1000, "paym"]]', cat => 'Labor');
select pg_temp.buy('payd', 'labour', 1000, day => '2025-05-10', cat => 'Labor'), pg_temp.claim('paydc', 'labour', '[[1000, "payd"]]', cat => 'Labor');
select pg_temp.buy('pays', 'labour', 1000, cat => 'Labor'), pg_temp.claim('paysc', 'labour', '[[1000, "pays"]]', cat => 'Labor'), pg_temp.stock('paysr', 'receive', 'pays', 1, 1000, 1, buy => 'pays', day => '2026-05-12');
create function pg_temp.salary(start date) returns text language sql as $$
  select string_agg(concat_ws(' ', e ->> 'title', e ->> 'amount', e ->> 'counted_with_purchase'), ', ' order by e ->> 'title') from jsonb_array_elements(labour_count_double_check(start) -> 'rows') e where e ->> 'title' like 'pay%' $$;
set local role authenticated;
select is(pg_temp.salary('2026-01-01'), 'paydc 1000.00 false, paymc 1000.00 false, paysc 1000.00 false', 'the salary check: a purchase of another category or of an earlier day takes nothing off');
select is(labour_count_double_check('2026-01-01') ->> 'total', '4080.00', 'the salary check: the total holds those claims');
select is(pg_temp.salary('2025-01-01'), 'payd 1000.00 false, paydc 0.00 true, paymc 1000.00 false, paysc 1000.00 false', 'the salary check from an earlier day: the purchase is in the list and takes its claim off');
select is(pg_temp.cost('labour'), '3080', 'project cost keeps its own rule for those purchases');

-- ── who reads what ──────────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from claim_lines_in_spend_approval(array[pg_temp.u('link')])), 1, 'Finance reads which line its purchase carries');
select pg_temp.act_as('eng');
select is((select count(*)::int from claim_lines_in_spend_approval(array[pg_temp.u('link')])), 0, 'a person without approval authority reads no line');
select throws_ok(format('select * from project_finance_actuals(%L)', pg_temp.u('link')), '42501', null, 'an Engineer still reads no project cost');
select throws_ok(format('select * from work_order_cost_amounts(%L)', pg_temp.u('link')), '42501', null, 'an Engineer still reads no work order cost');
select pg_temp.act_as('other');
select is((select count(*)::int from claim_lines_in_spend_approval(array[pg_temp.u('link')])), 0, 'another organisation reads no line');
select is((select count(*)::int from claims_on_open_orders(array[pg_temp.u('b2')])), 0, 'another organisation reads no claim on an order');
select pg_temp.act_as('pm2');
select is((select count(*)::int from project_pmo_positions(array[pg_temp.u('link')])), 0, 'a Project Manager still reads no cost of a project they do not manage');
select pg_temp.act_as('pm');
select is(pg_temp.cost('link'), '1000', 'the Project Manager reads the same project cost');
reset role;
select is((select string_agg(f::regprocedure::text, ', ') from unnest(array['claim_line_purchases(uuid,uuid[])', 'claim_lines_in_project_cost(uuid[],text[])', 'claim_lines_in_work_order_cost(uuid,uuid[],uuid[])']) f
            where has_function_privilege('authenticated', f::regprocedure, 'execute') or has_function_privilege('anon', f::regprocedure, 'execute')), null, 'no client calls the inner functions');
select ok(not has_function_privilege('anon', 'public.claim_lines_in_spend_approval(uuid[])', 'execute'), 'a visitor calls none of them');
select ok(not has_function_privilege('anon', 'public.claims_on_open_orders(uuid[])', 'execute'), 'a visitor reads no claim on an order');

-- ── the reason names no purchase that the reader cannot open ────────────────────────────────────────
-- The engineer works on work order 1 and not on 2. They open their own purchases only. The cost is the same for every reader.
update organizations set built_in_roles_enabled = true where id = pg_temp.u('org');
insert into auth.users (id, email) values (pg_temp.u('field'), 'cl3306-field@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values (pg_temp.u('field'), pg_temp.u('org'), 'Made-up Field Engineer', 'cl3306-field@example.invalid', 'Engineer', 'active', 'engineer');
select pg_temp.project('field');
update work_orders set responsible_person_id = pg_temp.u('field') where id = pg_temp.u('field1');
select pg_temp.buy('hidp', 'field', 1000, 'field2'), pg_temp.claim('hidc', 'field', '[[1000, "hidp"]]', 'Paid', 'field1');
select pg_temp.buy('ownp', 'field', 100, 'field2'), pg_temp.claim('ownc', 'field', '[[100, "ownp"]]', 'Paid', 'field1');
select pg_temp.buy('herep', 'field', 10, 'field1'), pg_temp.claim('herec', 'field', '[[10, "herep"]]', 'Paid', 'field1');
select pg_temp.buy('balp', 'field'), pg_temp.claim('balc', 'field', '[[1, "balp"]]', 'Paid', 'field1');
select pg_temp.claim('mixc', 'field', '[[3, "ownp"], [4, "hidp"]]', 'Paid', 'field1');
insert into purchase_orders (id, org_id, procurement_id, po_number, status, currency, work_order_id) values (pg_temp.u('balo'), pg_temp.u('org'), pg_temp.u('balp'), 'CL-BAL', 'Draft', 'IDR', pg_temp.u('field1'));
insert into payments (org_id, procurement_id, status, date, amount, currency) values (pg_temp.u('org'), pg_temp.u('balp'), 'Paid', '2026-05-10', 1, 'IDR');
update procurements set requested_by_id = pg_temp.u(case when id = pg_temp.u('ownp') then 'field' else 'fin' end) where project_id = pg_temp.u('field');
create function pg_temp.order_cost() returns numeric language sql as $$
  select trim_scale(sum(amount::numeric)) from work_order_cost_amounts(pg_temp.u('field')) where work_order_id = pg_temp.u('field1') and reason = 'counted' $$;
set local role authenticated; select pg_temp.act_as('field');
select is((select count(*)::int from procurements where id = pg_temp.u('hidp')) || ' ' || (select count(*)::int from work_order_cost_amounts(pg_temp.u('field')) where work_order_id = pg_temp.u('field2')), '0 0', 'the engineer opens neither the purchase nor the cost of its work order');
select is(pg_temp.record('field', 'hidc'), 'outside-basis no amount', 'an engineer reads no purchase reason for a purchase that they cannot open');
select is(pg_temp.record('field', 'mixc'), 'outside-basis no amount', 'one purchase of the claim that the engineer cannot open is enough for the neutral reason');
select is(pg_temp.record('field', 'ownc'), 'counted-with-purchase no amount', 'a purchase that the engineer asked for: the reason names it');
select is(pg_temp.record('field', 'herec'), 'counted-with-purchase no amount', 'a purchase with its bill on a work order of the engineer: the reason names it');
select is(pg_temp.record('field', 'balc'), 'counted-with-purchase no amount', 'a purchase paid without a bill on a work order of the engineer: the reason names it');
select is(pg_temp.order_cost(), 11::numeric, 'the engineer reads the cost of the work order without the claims that add nothing');
select pg_temp.act_as('fin');
select is(pg_temp.record('field', 'hidc') || ', ' || pg_temp.order_cost(), 'counted-with-purchase no amount, 11', 'Finance reads the reason of the purchase and the same cost');
reset role;
update organizations set built_in_roles_enabled = false where id = pg_temp.u('org');

-- ── an accounting system that holds the ledger ──────────────────────────────────────────────────────
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status) values (pg_temp.u('org'), 'erpnext', 'https://ledger.invalid', 'MADE_UP_NAME', 'active');
select is(org_reads_erp_ledger(), true, 'the accounting system holds the ledger now');
set local role authenticated; select pg_temp.act_as('fin');
select is(pg_temp.record('link', 'linkc'), 'not-posted no amount', 'with a ledger: the work order counts a claim when its posting is there, as before');
select is((select (figures ->> 'proj_spent') from spend_approval_project_figures(array[pg_temp.u('link')])), null, 'with a ledger: no synced figure stays unknown, as before');
select is((select count(*)::int from claim_lines_in_spend_approval(array[pg_temp.u('link')])), 0, 'with a ledger: the ledger decides, and the link removes nothing');
reset role;

select * from finish();
rollback;
