-- 3252_payment_list_record_payment.test.sql. Migration under test: 3252_payment_list_record_payment.sql.
-- Finance or an Admin pays a decided list bill by bill. MUTATION NOTES (break the tagged line in 3252; the named assertion must go red; restore):
--   mut:pay_role ........... 'only Finance and an Admin record a payment'
--   mut:pay_amount ......... 'a payment needs a date and an amount above zero with two decimals'
--   mut:pay_reader ......... 'a person from whom prices are hidden finds no line'
--   mut:pay_lock ........... 'the purchase is locked before the open amount is read'
--   mut:pay_undecided ...... 'a sent list is not paid'
--   mut:pay_not_now ........ 'a Not now line is not paid'
--   mut:pay_state .......... 'a paid line takes no second payment'
--   mut:pay_over / pay_claim_full .... 'a claim is paid in full and no more'
--   mut:pay_refusal, and pr_pay_payer in 3243 .. 'the requester of a request does not pay it'
--   mut:pr_pay_gate / pr_pay_allowed in 3243 ... 'a purchase that is not ready for payment is refused'
--   mut:pr_pay_approver in 3243 ....... 'the person who approved the amount does not pay, also not a second bill'
--   mut:pr_pay_currency in 3243 ....... 'a bill in another currency than its purchase is refused'
--   mut:pr_pay_ceiling in 3243 ........ 'bills above the approved amount stop every payment'
--   mut:pay_over ........... 'a payment above the open amount is refused'
--   mut:pl_finish_line in 3251 ......... 'a part-paid line stays on the list'
--   mut:pay_claim_refusal .. 'the claimant does not pay their own claim' and 'the person who approved a claim does not pay it'
--   mut:pay_claim_acting ... 'the person for whom a stand-in approved a claim does not pay it'
--   mut:pay_recorder ....... 'a payment of a list stores the person who recorded it'
--   mut:pay_day ............ 'a claim line keeps the day that the person entered'
--   mut:pay_notice_once .... 'a payment that was paid before sends no second notice'
--   mut:pay_of_bill ........ 'a payment of another bill of the purchase sends no notice'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32520000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, with the code of a payment request refusal, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;

-- ── people, organisations, purchases, bills and claims ─────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PL Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'PL Other', 'IDR', 'UTC', true);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('000a'), pg_temp.i('000b'));
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl3252-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i('00' || k), pg_temp.i(o), n, 'pl3252-' || k || '@example.com', r::user_role, s::profile_status, b from (values
  ('a1', '000a', 'Admin',           'Admin',           'active',   null), ('a2', '000a', 'Executive',   'Executive', 'active',   null),
  ('a3', '000a', 'Project Manager', 'Project Manager', 'active',   null), ('a4', '000a', 'Finance',     'Finance',   'active',   null),
  ('a5', '000a', 'Requester',       'Engineer',        'active',   null), ('a6', '000a', 'Finance two', 'Finance',   'active',   null),
  ('a7', '000a', 'Executive two',   'Executive',       'active',   null), ('a8', '000a', 'Field',       'Engineer',  'active',   'field_user'),
  ('a9', '000a', 'Finance left',    'Finance',         'disabled', null), ('b1', '000b', 'Other',       'Finance',   'active',   null)) x(k, o, n, r, s, b);
insert into projects (id, org_id, name, code, status) select pg_temp.i('0a0' || n), pg_temp.i('000a'), 'Site ' || n, 'P-' || n, 'Ongoing Project' from generate_series(1, 3) n;
insert into companies (id, org_id, name, type) values (pg_temp.i('0f01'), pg_temp.i('000a'), 'Supplier Alpha', 'Vendor');
insert into org_payment_channels (id, org_id, name, sort_order) values (pg_temp.i('0b01'), pg_temp.i('000a'), 'Bank one', 1), (pg_temp.i('0b02'), pg_temp.i('000a'), 'Bank two', 2);
set local session_replication_role = replica;
insert into procurements (id, org_id, code, title, requested_by_id, project_id, vendor_id, payment_channel_id, status, total_value, approved_total_value, approved_by_id, pr_number, currency)
select pg_temp.i(k), pg_temp.i(o), 'PL-' || k, t, pg_temp.i('00a5'), case when j is not null then pg_temp.i(j) end, case when o = '000a' then pg_temp.i('0f01') end,
       case when ch is not null then pg_temp.i(ch) end, s::procurement_status, v, v, pg_temp.i('00a3'), 'PR-' || k, c from (values
  ('0c01', '000a', 'Two bills',      '0a01', '0b01', 'Vendor Invoiced', 300, 'IDR'), ('0c02', '000a', 'In dollars',    '0a02', '0b02', 'Vendor Invoiced', 60,  'USD'),
  ('0c03', '000a', 'From a request', '0a03', null,   'Vendor Invoiced', 80,  'IDR'), ('0c04', '000a', 'Closed bills',  '0a01', null,   'Paid',            300, 'IDR'),
  ('0c05', '000a', 'Paid in part',   '0a01', '0b01', 'Paid',            200, 'IDR'), ('0c06', '000a', 'No project',    null,   '0b02', 'Vendor Invoiced', 70,  'IDR'),
  ('0c0b', '000b', 'Other',          null,   null,   'Vendor Invoiced', 100, 'IDR')) x(k, o, t, j, ch, s, v, c);
insert into payment_requests (id, org_id, number, status, origin, requester_id, procurement_id, project_id, supplier_id, doc_kind, amount, tax_treatment, tax_amount, currency, description,
                              handling, round, bill_id, sent_at, purchase_made_by_request)
values (pg_temp.i('0901'), pg_temp.i('000a'), 'REQ-1', 'approved', 'native', pg_temp.i('00a7'), pg_temp.i('0c03'), pg_temp.i('0a03'), pg_temp.i('0f01'), 'goods', 80, 'inclusive', 0, 'IDR', 'A pump',
        'normal', 1, pg_temp.i('0e04'), now(), false);
insert into procurement_invoices (id, org_id, procurement_id, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount, withheld_amount, deduction_amount, voided_at, erp_cancelled_at, void_reason, voided_by, payment_request_id)
select pg_temp.i(k), pg_temp.i(o), pg_temp.i(p), 'INV-' || k, 'Received', d::date, a, c, tt, t, w, dd, case when vo then now() end, case when vo then now() end, case when vo then 'Wrong bill' end, case when vo then pg_temp.i('00a4') end, case when rq then pg_temp.i('0901') end from (values
  ('0e01', '000a', '0c01', '2026-01-01', 100, 'IDR', 'inclusive', 0,   0, 0,  false, false), ('0e02', '000a', '0c01', '2026-01-02', 200, 'IDR', 'inclusive', 0, 0, 0, false, false),
  ('0e03', '000a', '0c02', '2026-01-03', 50,  'USD', 'exclusive', 5.5, 1, 0,  false, false), ('0e04', '000a', '0c03', '2026-01-04', 80,  'IDR', 'inclusive', 0, 0, 0, false, true),
  ('0e05', '000a', '0c04', '2026-01-05', 90,  'IDR', 'inclusive', 0,   0, 0,  true,  false), ('0e06', '000a', '0c04', '2026-01-06', 10,  'IDR', 'inclusive', 0, 0, 0, false, false),
  ('0e07', '000a', '0c05', '2026-01-07', 100, 'IDR', 'inclusive', 0,   0, 0,  false, false), ('0e08', '000a', '0c05', '2026-01-08', 100, 'IDR', 'inclusive', 0, 0, 0, false, false),
  ('0e09', '000a', '0c06', '2026-01-09', 70,  'IDR', 'inclusive', 0,   0, 20, false, false), ('0e0b', '000b', '0c0b', '2026-01-01', 100, 'IDR', 'inclusive', 0, 0, 0, false, false)
  ) x(k, o, p, d, a, c, tt, t, w, dd, vo, rq);
insert into payments (id, org_id, procurement_id, invoice_id, status, date, amount, currency) values
  (pg_temp.i('0d06'), pg_temp.i('000a'), pg_temp.i('0c04'), pg_temp.i('0e06'), 'Paid', '2026-01-10', 10, 'IDR'),
  (pg_temp.i('0d07'), pg_temp.i('000a'), pg_temp.i('0c05'), null, 'Paid', '2026-01-10', 120, 'IDR');
insert into expense_claims (id, org_id, claimant_id, title, claim_number, currency, amount, status, project_id, approved_by_id, submitted_at) values
  (pg_temp.i('0801'), pg_temp.i('000a'), pg_temp.i('00a5'), 'Taxi',       'EXP-1', 'IDR', 40, 'Approved',  pg_temp.i('0a01'), pg_temp.i('00a3'), '2026-01-02'),
  (pg_temp.i('0802'), pg_temp.i('000a'), pg_temp.i('00a5'), 'Lunch',      'EXP-2', 'IDR', 15, 'Submitted', null,              null,              '2026-01-02');
set local session_replication_role = origin;

-- A statement of a person, as the client role. The answer of a function is kept as text.
create function pg_temp.run(u text, q text) returns text language plpgsql as $$
declare r text; begin
  perform pg_temp.act(u); set local role authenticated;
  begin execute q into r; exception when others then r := sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end;
  reset role; return r; end $$;
create function pg_temp.why(u text, q text) returns text language plpgsql as $$
declare d text; begin perform pg_temp.act(u); set local role authenticated; execute q; reset role; return 'ok';
exception when others then get stacked diagnostics d = pg_exception_detail; reset role; return d; end $$;
create temp table made (k text primary key, id uuid);
create function pg_temp.m(k text) returns uuid language sql as $$ select id from made where made.k = m.k $$;
create function pg_temp.line(l text, s text) returns uuid language sql as $$ select x.id from payment_list_lines x where x.list_id = pg_temp.m(l) and x.source_id = pg_temp.i(s) order by x.active desc, x.created_at desc limit 1 $$;
create function pg_temp.shape(l text) returns text language sql as $$
  select string_agg(right(x.source_id::text, 4) || ':' || x.position || coalesce(':' || x.decision, '') || case when x.active then '' else ':off' end, ' ' order by x.position, x.source_id)
    from payment_list_lines x where x.list_id = pg_temp.m(l) and (x.active or x.decision is not null) $$;
create function pg_temp.status(l text) returns text language sql as $$ select status from payment_lists where id = pg_temp.m(l) $$;
create function pg_temp.notes(u text) returns text language sql as $$ select string_agg(title || ' / ' || (metadata #>> '{entity,type}'), '; ' order by created_at, title) from notifications where owner_id = pg_temp.i(u) $$;

-- What is left to pay of a line, as the page shows it. A payment names it, or the amount that the person saw before.
create function pg_temp.left_to_pay(l text, s text) returns numeric language sql as $$
  select payment_list_line_rest(x, f.open_amount) from payment_list_lines x cross join lateral payment_list_item_facts(x.org_id, array[x.source_id], array[x.source_id]) f where x.id = pg_temp.line(l, s) $$;
create function pg_temp.pay(u text, l text, s text, amount numeric, d date default '2026-01-20', r text default 'TRX-1', seen numeric default null) returns text language sql volatile as $$
  select pg_temp.run(u, format('select payment_list_record_payment(%L, %L, %L, %L, %L)', pg_temp.line(l, s), d, r, amount, coalesce(seen, pg_temp.left_to_pay(l, s)))) $$;
create function pg_temp.ready(k text, purchases text[], items text default null) returns void language plpgsql as $$
begin
  insert into made values (k, pg_temp.run('00a4', format('select payment_list_create(%L)', k))::uuid);
  if purchases is not null then perform pg_temp.run('00a4', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m(k), array(select pg_temp.i(p) from unnest(purchases) p))); end if;
  if items is not null then perform pg_temp.run('00a4', format('select payment_list_add_items(%L, %L)', pg_temp.m(k), jsonb_build_array(jsonb_build_object('source_kind', 'claim', 'source_id', pg_temp.i(items))))); end if;
  perform pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m(k), pg_temp.i('00a2')));
  perform pg_temp.run('00a2', format('select payment_list_mark_rest_pay(%L)', pg_temp.m(k)));
end $$;
create function pg_temp.paid(s text) returns text language sql as $$
  select coalesce(string_agg(status || ' ' || amount || ' ' || currency || ' ' || date || ' ' || coalesce(reference_number, '-'), ', ' order by created_at, amount), 'none') from payments where invoice_id = pg_temp.i(s) $$;

-- ── before the decision ────────────────────────────────────────────────────────────────────────────
insert into made values ('L', pg_temp.run('00a4', $$ select payment_list_create('L') $$)::uuid);
select pg_temp.run('00a4', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0c01'), pg_temp.i('0c06')]));
select pg_temp.run('00a4', format('select payment_list_add_items(%L, %L)', pg_temp.m('L'), jsonb_build_array(jsonb_build_object('source_kind', 'claim', 'source_id', pg_temp.i('0801')))));
select is(pg_temp.pay('00a6', 'L', '0e01', 100), '23514 PR_LIST_NOT_DECIDED', 'a draft list is not paid');
select pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('L'), pg_temp.i('00a2')));
select pg_temp.run('00a2', format('select payment_list_decide(%L, %L)', pg_temp.line('L', '0e01'), 'pay'));
select is(pg_temp.pay('00a6', 'L', '0e01', 100), '23514 PR_LIST_NOT_DECIDED', 'a sent list is not paid, also not a line that is decided');
select pg_temp.run('00a2', format('select payment_list_decide(%L, %L)', pg_temp.line('L', '0e09'), 'not_now'));
select pg_temp.run('00a2', format('select payment_list_mark_rest_pay(%L)', pg_temp.m('L')));

-- ── who pays, and with which values ────────────────────────────────────────────────────────────────
select is(pg_temp.pay(u, 'L', '0e01', 10), w, 'only Finance and an Admin record a payment: not ' || u) from (values
  ('00a2', '42501'), ('00a3', '42501'), ('00a5', '42501'), ('00a8', '42501'), ('00a9', '42501'), ('00b1', 'P0002')) x(u, w);
select is(pg_temp.pay('00a6', 'L', '0e01', a, d), '22023', 'a payment needs a date and an amount above zero with two decimals: ' || coalesce(a::text, 'no amount')) from (values
  (0::numeric, '2026-01-20'::date), (-5, '2026-01-20'), (null, '2026-01-20'), (1.005, '2026-01-20'), ('Infinity', '2026-01-20'), ('NaN', '2026-01-20'), (10, null)) x(a, d);
select is(pg_temp.pay('00a6', 'L', '0e01', 10, '2026-01-20', repeat('x', 201)), '22023', 'a reference has at most 200 characters');
select is(pg_temp.pay('00a6', 'L', '0e09', 50), '23514 PR_LIST_NOT_PAY', 'a Not now line is not paid');
update organizations set payment_requests_enabled = false where id = pg_temp.i('000a');
select is(pg_temp.pay('00a6', 'L', '0e01', 10), 'P0001 PR_OFF', 'nothing is paid from a list while payment requests are off');
update organizations set payment_requests_enabled = true where id = pg_temp.i('000a');

-- Finance is never in the group from whom prices are hidden, so the reader rule is shown with the function that answers it.
create or replace function pg_temp.hidden() returns text language plpgsql as $$
declare r text; begin
  create or replace function public.actor_may_see_prices_now() returns boolean language sql stable security definer set search_path = public, pg_temp as 'select false';
  r := pg_temp.pay('00a6', 'L', '0e01', 10); raise exception using errcode = 'ZZ001', message = r;
exception when sqlstate 'ZZ001' then return sqlerrm; end $$;
select is(pg_temp.hidden(), 'P0002', 'a person from whom prices are hidden finds no line');

-- ── one bill, in parts ─────────────────────────────────────────────────────────────────────────────
select is(pg_temp.pay('00a6', 'L', '0e02', 200.01), '23514 PR_BILL_OVER_OPEN', 'a payment above the open amount is refused, also while the other bill has room');
select is(pg_temp.paid('0e02'), 'none', 'a refused payment leaves no row');
select is(pg_temp.pay('00a6', 'L', '0e02', 50)::jsonb - 'payment_id', '{"line_open_amount": 150, "list_status": "ready"}', 'a part is paid');
select is(pg_temp.paid('0e02') || ' | ' || pg_temp.paid('0e01'), 'Paid 50.00 IDR 2026-01-20 TRX-1 | none', 'only the chosen bill is paid');
select is((select active || ' ' || (paid_at is null) || ' ' || (payment_id is not null) from payment_list_lines where id = pg_temp.line('L', '0e02')), 'true true true', 'a part-paid line stays on the list');
select is((select recorded_by_id from payments where invoice_id = pg_temp.i('0e02')), pg_temp.i('00a6'), 'a payment of a list stores the person who recorded it');
select is(pg_temp.pay('00a6', 'L', '0e02', 150.01), '23514 PR_BILL_OVER_OPEN', 'the next payment stops at what is left');
select is(pg_temp.pay('00a6', 'L', '0e02', 150, '2026-01-21', 'TRX-2')::jsonb - 'payment_id', '{"line_open_amount": 0, "list_status": "ready"}', 'the rest is paid');
select is((select active || ' ' || (paid_at at time zone 'Asia/Jakarta')::date || ' ' || reference || ' ' || (payment_id = (select id from payments where reference_number = 'TRX-2' and org_id = pg_temp.i('000a'))) from payment_list_lines where id = pg_temp.line('L', '0e02')),
  'false 2026-01-21 TRX-2 true', 'a paid line keeps the day, the reference and the payment');
select is(pg_temp.pay('00a6', 'L', '0e02', 1), '23514 PR_LIST_STATE', 'a paid line takes no second payment');
select is((select count(*)::int from procurement_status_events where procurement_id = pg_temp.i('0c01') and notes not like 'Derived: %'), 0, 'the purchase is not moved by a Paid transition');
select is(pg_temp.notes('00a5'), null, 'a bill without a request sends no notice');

-- ── the claim, and the end of the list ─────────────────────────────────────────────────────────────
select is(pg_temp.pay('00a6', 'L', '0801', 41), '23514 PR_BILL_OVER_OPEN', 'a claim is paid in full and no more: not above');
select is(pg_temp.pay('00a6', 'L', '0801', 39), '22023', 'a claim is paid in full and no more: not in part');
create function pg_temp.claim_as(claimant text, approver text, stood_for text default null) returns text language plpgsql as $$
declare r text; begin
  set local session_replication_role = replica;
  update expense_claims set claimant_id = pg_temp.i(claimant), approved_by_id = pg_temp.i(approver) where id = pg_temp.i('0801');
  if stood_for is not null then
    insert into audit_events (org_id, actor_id, entity_id, action, detail) values (pg_temp.i('000a'), pg_temp.i(approver), pg_temp.i('0801'), 'expense_claim.approval_route', jsonb_build_object('acting_for', jsonb_build_array(pg_temp.i(stood_for))));
  end if;
  set local session_replication_role = origin;
  r := pg_temp.pay('00a6', 'L', '0801', 40); raise exception using errcode = 'ZZ001', message = r;
exception when sqlstate 'ZZ001' then return sqlerrm; end $$;
select is(pg_temp.claim_as('00a6', '00a3'), '42501 PR_PAYER_REQUESTER', 'the claimant does not pay their own claim');
select is(pg_temp.claim_as('00a5', '00a6'), '42501 PR_PAYER_APPROVER', 'the person who approved a claim does not pay it');
select is(pg_temp.claim_as('00a5', '00a3', '00a6'), '42501 PR_PAYER_APPROVER', 'the person for whom a stand-in approved a claim does not pay it');
select is(pg_temp.pay('00a6', 'L', '0801', 40, '2026-01-20', 'TRX-3')::jsonb, '{"payment_id": null, "line_open_amount": 0, "list_status": "ready"}', 'a claim is paid by its own step');
select is((select status || ' ' || payment_reference || ' ' || (paid_by_id = pg_temp.i('00a6')) from expense_claims where id = pg_temp.i('0801')), 'Paid TRX-3 true', 'the claim is Paid with its reference');
select is((select (paid_at at time zone 'Asia/Jakarta')::date from payment_list_lines where id = pg_temp.line('L', '0801')), '2026-01-20', 'a claim line keeps the day that the person entered');
select is(pg_temp.pay('00a1', 'L', '0e01', 100)::jsonb ->> 'list_status', 'done', 'an Admin pays too, and the list is done when every Pay line is paid');
select is(pg_temp.pay('00a6', 'L', '0e01', 1), '23514 PR_LIST_STATE', 'a done list takes no payment');
select is((select string_agg(kind, ' ' order by at, id) from payment_list_events where list_id = pg_temp.m('L') and kind in ('line_paid', 'done')), 'line_paid line_paid line_paid line_paid done', 'every payment is in the history');

-- ── the payer ──────────────────────────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
update payment_requests set requester_id = pg_temp.i('00a6'), finance_approver_id = pg_temp.i('00a1') where id = pg_temp.i('0901');
set local session_replication_role = origin;
select pg_temp.ready('R', array['0c03']);
select is(pg_temp.pay('00a6', 'R', '0e04', 80), '42501 PR_PAYER_REQUESTER', 'the requester of a request does not pay it');
select is(pg_temp.pay('00a1', 'R', '0e04', 80), '42501 PR_PAYER_APPROVER', 'the Finance approver of a request does not pay it, also not as an Admin');
select is(pg_temp.pay('00a4', 'R', '0e04', 30)::jsonb ->> 'line_open_amount', '50.00', 'another Finance person pays a part');
select is(pg_temp.notes('00a6'), 'Your payment request was paid / payment_request', 'the requester hears of a part payment');
select is(pg_temp.pay('00a4', 'R', '0e04', 50)::jsonb ->> 'list_status', 'done', 'and then the rest');
select is(pg_temp.notes('00a6'), 'Your payment request was paid / payment_request; Your payment request was paid / payment_request', 'the requester of the request hears of each payment');
-- A payment outside a list. p_bill is the bill of the payment, or null for a payment of the purchase.
create function pg_temp.outside(p_bill text, p_then text default null) returns integer language plpgsql as $$
declare n integer; v uuid; before integer := (select count(*) from notifications where owner_id = pg_temp.i('00a6')); begin
  perform pg_temp.act('00a4');
  set local session_replication_role = replica;
  insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount) values (pg_temp.i('0e0f'), pg_temp.i('000a'), pg_temp.i('0c03'), 'Received', '2026-01-05', 5, 'IDR', 'inclusive', 0);
  delete from payments where procurement_id = pg_temp.i('0c03');
  set local session_replication_role = origin;
  insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values (pg_temp.i('000a'), pg_temp.i('0c03'), case when p_bill is not null then pg_temp.i(p_bill) end, 'Scheduled', '2026-01-22', 5, 'IDR') returning id into v;
  update payments set status = 'Paid' where id = v;
  if p_then is not null then execute format(p_then, v); end if;
  select count(*) - before into n from notifications where owner_id = pg_temp.i('00a6'); raise exception using errcode = 'ZZ001', message = n::text;
exception when sqlstate 'ZZ001' then return sqlerrm::integer; end $$;
select is(pg_temp.outside('0e04'), 1, 'a payment outside a list sends the notice too');
select is(pg_temp.outside(null), 1, 'a payment without a bill belongs to the oldest bill of a request');
select is(pg_temp.outside('0e0f'), 0, 'a payment of another bill of the purchase sends no notice');
select is(pg_temp.outside('0e04', 'update payments set status = status, amount = 4 where id = %L'), 1, 'a payment that was paid before sends no second notice');

-- The person who approved the amount never pays, also not a second bill of a purchase that is already Paid.
set local session_replication_role = replica;
update procurements set approved_by_id = pg_temp.i('00a4') where id = pg_temp.i('0c05');
set local session_replication_role = origin;
select pg_temp.ready('A', array['0c05', '0c02', '0c06']);
select is(pg_temp.pay('00a4', 'A', '0e08', 80), '42501 PR_PAYER_APPROVER', 'the person who approved the amount does not pay, also not a second bill');
select is(pg_temp.pay('00a6', 'A', '0e08', 80)::jsonb ->> 'line_open_amount', '0.00', 'another person pays the second bill');

-- ── the purchase ───────────────────────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
update procurements set status = 'Requested' where id = pg_temp.i('0c02');
select is(pg_temp.pay('00a6', 'A', '0e03', 54.5), '23514 PR_GATE', 'a purchase that is not ready for payment is refused: it waits for approval');
set local session_replication_role = replica;
update procurements set status = 'Vendor Invoiced', approved_total_value = null where id = pg_temp.i('0c02');
select is(pg_temp.pay('00a6', 'A', '0e03', 54.5), '23514 PR_GATE', 'a purchase that is not ready for payment is refused: its approved amount is missing');
update procurements set approved_total_value = 60, approved_by_id = null where id = pg_temp.i('0c02');
update organizations set procurement_gates = '{"approval_before_payment": true}' where id = pg_temp.i('000a');
select is(pg_temp.pay('00a6', 'A', '0e03', 54.5), '23514 PR_GATE', 'a purchase that is not ready for payment is refused: the organisation wants an approval before payment');
update organizations set procurement_gates = '{}' where id = pg_temp.i('000a');
update procurements set approved_total_value = 49, approved_by_id = pg_temp.i('00a3') where id = pg_temp.i('0c02');
select is(pg_temp.pay('00a6', 'A', '0e03', 1), '23514 PR_ABOVE_APPROVED', 'bills above the approved amount stop every payment, also a small one');
update procurements set approved_total_value = 60, currency = 'EUR' where id = pg_temp.i('0c02');
select is(pg_temp.pay('00a6', 'A', '0e03', 1), '23514 PR_CURRENCY', 'a bill in another currency than its purchase is refused');
update procurements set currency = 'USD' where id = pg_temp.i('0c02');
set local session_replication_role = origin;
select is(pg_temp.pay('00a6', 'A', '0e03', 54.5)::jsonb ->> 'line_open_amount', '0.00', 'a bill in dollars is paid in dollars, after its withheld tax');
select is(pg_temp.paid('0e03'), 'Paid 54.50 USD 2026-01-20 TRX-1', 'the payment has the currency of the bill');
-- The three-way match holds the bill: the trigger on payments answers, and nothing is stored.
insert into org_three_way_match_settings (org_id, enabled, enabled_at, quantity_tolerance_pct, amount_tolerance_pct, updated_by)
values (pg_temp.i('000a'), true, now() - interval '1 day', 0, 0, pg_temp.i('00a1'));
select is(pg_temp.pay('00a6', 'A', '0e09', 50), 'MH001', 'a held bill is not paid');
select is(pg_temp.paid('0e09'), 'none', 'and no payment row stays');
delete from org_three_way_match_settings where org_id = pg_temp.i('000a');
select is(pg_temp.pay('00a6', 'A', '0e09', 50)::jsonb ->> 'list_status', 'done', 'a bill with a back-charge is paid for the rest, and the list ends');

-- ── the lock ───────────────────────────────────────────────────────────────────────────────────────
select ok((select position('for update' in prosrc) between 1 and position('payment_list_item_facts' in prosrc) from pg_proc where oid = 'public.payment_list_record_payment(uuid,date,text,numeric,numeric)'::regprocedure),
  'the purchase is locked before the open amount is read');
select is(has_function_privilege(r, 'public.' || f, 'execute'), false, r || ' cannot call the internal part ' || f) from unnest(array['anon', 'authenticated']) r
 cross join unnest(array['payment_list_claim_refusal(uuid,uuid)', 'payment_request_of_payment(uuid,uuid)', 'payment_request_paid_notice()']) f;

select * from finish();
rollback;
