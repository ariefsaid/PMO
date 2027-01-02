-- 3253_payment_list_reads.test.sql. Migration under test: 3253_payment_list_reads.sql.
-- The picker, the page of lists and one list with its lines, totals and rights. MUTATION NOTES (break the tagged line in 3253; restore):
--   mut:read_payable_channel ..... 'and so is the channel of each line'
--   mut:read_on_list ............. 'the picker names the decided list that holds the rest of a bill'
--   mut:read_line_open ........... 'a paid line keeps its amount and its day, and a part-paid line shows what is left'
--   mut:read_sibling ............. 'the picker says which bill is held and which waits for a held bill'
--   mut:read_removed ............. 'a removed line is in no read'
--   mut:read_amount .............. 'a Not now line keeps its amount and a part-paid line its full amount'
--   mut:read_currency ............ 'totals are for each currency and never added'
--   mut:read_channels ............ 'channel totals are absent when the organisation uses no channels'
--   mut:read_cand_role / list .... 'only Finance opens the picker'
--   mut:read_cand_taken .......... 'a bill on another open list is not offered'
--   mut:read_cand_state .......... 'a purchase that waits for approval is not offered'
--   mut:read_cand_page ........... 'the pages hold every bill once'
--   mut:read_postponed ........... 'the picker names the list that postponed a bill'
--   mut:read_index_role / org .... 'a page holds the lists that the person reads'
--   mut:read_index_opm ........... 'an Operational Manager sees no list, also not one that they decided in an earlier role'
--   mut:pl_read_opm (3251) ....... 'an Operational Manager opens no list'
--   mut:read_detail_reader ....... 'only a reader opens a list'
--   mut:read_detail_refusal ...... 'the line says why this person may not pay it'
--   mut:read_detail_claim ....... 'a claim line says why this person may not pay it'
--   mut:read_paid_count ......... 'the rest of a bill that moved to another list is not counted as paid'
--   mut:read_handling ........... 'a line shows that it is urgent, or that it came by the fast track with its tax still open'
--   mut:read_detail_order ........ 'the lines stand in the order of the list'
--   mut:read_detail_choices ...... 'the deciders to choose from'
--   mut:read_detail_remove ... 'only Finance takes a line off a decided list'. The read_*_billing lines are in 3250_payment_list_billing_officer.
--   mut:owed_open ................ 'a purchase with the status Paid owes the open amount of its bills'
--   mut:owed_state ............... 'a cancelled purchase owes nothing'
--   mut:owed_linked .............. 'a purchase with only a linked bill owes the outstanding amount of that bill'
--   mut:owed_mixed ............... 'a linked bill of the accounting system is owed beside the bills of PMO'
--   mut:pl_open_linked (3235) .... 'a linked payment of the accounting system is taken off the oldest bill first ...'
--   mut:owed_list ................ the same assertions: their list figure
--   mut:hold_named ............... 'the hold of a purchase names the bill on hold and not the bill that waits for it'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32530000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, with the code of a payment request refusal, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;

-- ── people, organisations, purchases, bills and claims ─────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PL Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'PL Other', 'IDR', 'UTC', true);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('000a'), pg_temp.i('000b'));
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl3253-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i('00' || k), pg_temp.i(o), n, 'pl3253-' || k || '@example.com', r::user_role, s::profile_status, b from (values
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

insert into org_payment_channel_settings (org_id, enabled, enabled_at, updated_by) values (pg_temp.i('000a'), true, now(), pg_temp.i('00a1'))
  on conflict (org_id) do update set enabled = true, enabled_at = now();
create function pg_temp.cand(l text, find text default null) returns jsonb language sql volatile as $$ select pg_temp.run('00a4', format('select payment_list_candidates(%L, %L)', pg_temp.m(l), find))::jsonb $$;
create function pg_temp.ids(j jsonb) returns text language sql as $$ select string_agg(right(r ->> 'source_id', 4) || '=' || (r ->> 'open_amount'), ' ' order by n) from jsonb_array_elements(j -> 'rows') with ordinality x(r, n) $$;

-- ── the picker ─────────────────────────────────────────────────────────────────────────────────────
insert into made values ('L', pg_temp.run('00a4', $$ select payment_list_create('January') $$)::uuid), ('N', pg_temp.run('00a4', $$ select payment_list_create('Next') $$)::uuid);
select is(pg_temp.ids(pg_temp.cand('L')), '0e01=100.00 0801=40.00 0e02=200.00 0e03=54.50 0e04=80.00 0e08=80.00 0e09=50.00', 'the picker offers every open bill and approved claim, the oldest first');
select is(pg_temp.ids(pg_temp.cand('L', f)), w, 'the picker finds by ' || f) from (values ('two BILLS', '0e01=100.00 0e02=200.00'), ('inv-0e03', '0e03=54.50'), ('req-1', '0e04=80.00'), ('taxi', '0801=40.00'), ('100%', null)) x(f, w);
select is((select r - 'source_id' - 'procurement_id' - 'project_id' - 'request_id' - 'payment_channel_id' from jsonb_array_elements(pg_temp.cand('L', 'req-1') -> 'rows') r),
  '{"source_kind": "bill", "procurement_code": "PL-0c03", "title": "From a request", "invoice_number": "INV-0e04", "payee_name": "Supplier Alpha", "project_name": "Site 3", "payment_channel_name": null, "currency": "IDR", "open_amount": 80.00,
    "invoice_date": "2026-01-04", "request_number": "REQ-1", "urgent": false, "fast_track": false, "tax_open": false, "hold": null, "postponed_by": null, "on_list_title": null}'::jsonb, 'a row says what the bill is');
create function pg_temp.handled(h text, confirmed boolean) returns text language plpgsql as $$
declare r text; begin
  set local session_replication_role = replica;
  update payment_requests set handling = h, handling_reason = 'Site stops', tax_confirmed_at = case when confirmed then now() end where id = pg_temp.i('0901');
  set local session_replication_role = origin;
  select concat_ws(' ', x ->> 'urgent', x ->> 'fast_track', x ->> 'tax_open') into r from jsonb_array_elements(pg_temp.cand('L', 'req-1') -> 'rows') x; raise exception using errcode = 'ZZ001', message = r;
exception when sqlstate 'ZZ001' then return sqlerrm; end $$;
select is(pg_temp.handled(h, c), w, 'a line shows that it is urgent, or that it came by the fast track with its tax still open: ' || h || ' ' || c) from (values
  ('urgent', false, 'true false false'), ('fast_track', false, 'false true true'), ('fast_track', true, 'false true false'), ('normal', false, 'false false false')) x(h, c, w);
select is(pg_temp.run(u, format('select payment_list_candidates(%L)', pg_temp.m('L'))), w, 'only Finance opens the picker: not ' || u) from (values
  ('00a1', '42501'), ('00a2', '42501'), ('00a3', '42501'), ('00a5', '42501'), ('00a8', '42501'), ('00a9', '42501'), ('00b1', 'P0002')) x(u, w);
set local session_replication_role = replica;
update procurements set status = 'Requested' where id = pg_temp.i('0c02');
select is(pg_temp.ids(pg_temp.cand('L', 'dollars')), null, 'a purchase that waits for approval is not offered');
update procurements set status = 'Vendor Invoiced' where id = pg_temp.i('0c02');
set local session_replication_role = origin;

-- The three-way match holds e01; e02 has its lines and waits for e01.
insert into org_three_way_match_settings (org_id, enabled, enabled_at, quantity_tolerance_pct, amount_tolerance_pct, updated_by) values (pg_temp.i('000a'), true, now() - interval '1 day', 0, 0, pg_temp.i('00a1'));
set local session_replication_role = replica;
update procurement_invoices set created_at = now() - interval '2 days' where org_id = pg_temp.i('000a') and id <> pg_temp.i('0e01');
set local session_replication_role = origin;
select is((select string_agg(right(r ->> 'source_id', 4) || ' ' || coalesce(r ->> 'hold', '-'), ', ' order by r ->> 'source_id') from jsonb_array_elements(pg_temp.cand('L', 'inv-0e0') -> 'rows') r),
  '0e01 held, 0e02 sibling_held, 0e03 -, 0e04 -, 0e08 -, 0e09 -', 'the picker says which bill is held and which waits for a held bill');
-- The purchase names the bill on hold.
create function pg_temp.held(p text) returns text language sql volatile as $$
  select pg_temp.run('00a4', format('select has_held_bill || %L || coalesce(held_bill, %L) from payables_bill_hold(array[%L]::uuid[])', ' ', '-', pg_temp.i(p))) $$;
select is(pg_temp.held('0c01'), 'true INV-0e01', 'the hold of a purchase names the bill on hold and not the bill that waits for it');
select is(pg_temp.held('0c02'), 'false -', 'a purchase without a hold names no bill');
set local session_replication_role = replica;
update procurement_invoices set reference_number = ' ', vi_number = 'VI-01' where id = pg_temp.i('0e01');
set local session_replication_role = origin;
select is(pg_temp.held('0c01'), 'true VI-01', 'a bill without a number of the supplier has its PMO number');
set local session_replication_role = replica;
update procurement_invoices set reference_number = 'INV-0e01' where id = pg_temp.i('0e01');
set local session_replication_role = origin;

-- ── one list with three projects, two currencies and two channels ──────────────────────────────────
select pg_temp.run('00a4', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0c01'), pg_temp.i('0c02'), pg_temp.i('0c03'), pg_temp.i('0c05'), pg_temp.i('0c06')]));
select pg_temp.run('00a4', format('select payment_list_add_items(%L, %L)', pg_temp.m('L'), jsonb_build_array(jsonb_build_object('source_kind', 'claim', 'source_id', pg_temp.i('0801')))));
select pg_temp.run('00a4', format('select payment_list_remove(%L)', pg_temp.line('L', '0e08')));
select pg_temp.run('00a4', format('select payment_list_move(%L, 1)', pg_temp.line('L', '0e04')));
create function pg_temp.det(u text, l text) returns jsonb language plpgsql as $$ declare r text := pg_temp.run(u, format('select payment_list_detail(%L)', pg_temp.m(l))); begin return r::jsonb; exception when others then return to_jsonb(r); end $$;
create function pg_temp.lines(j jsonb, k text) returns text language sql as $$ select string_agg(right(r ->> 'source_id', 4) || ' ' || coalesce(r ->> k, '-'), ', ' order by n) from jsonb_array_elements(j -> 'lines') with ordinality x(r, n) $$;
create function pg_temp.sums(j jsonb, grp text, label text) returns text language sql as $$
  select string_agg(concat_ws(' ', r ->> label, r ->> 'currency', (r ->> 'amount')::numeric::int, (r ->> 'paid')::numeric::int), ', ' order by n)
    from jsonb_array_elements(j -> 'totals' -> grp) with ordinality x(r, n) $$;
select is(pg_temp.lines(pg_temp.det('00a4', 'L'), 'position'), '0e04 1, 0e01 2, 0e02 3, 0e03 4, 0e09 5, 0801 6', 'the lines stand in the order of the list, and a removed line is in no read');
select is(pg_temp.lines(pg_temp.det('00a4', 'L'), 'hold'), '0e04 -, 0e01 held, 0e02 sibling_held, 0e03 -, 0e09 -, 0801 -', 'the list says which bill is held');
select is(pg_temp.sums(pg_temp.det('00a4', 'L'), 'currencies', null), 'IDR 470 0, USD 55 0', 'totals are for each currency and never added');
select is(pg_temp.sums(pg_temp.det('00a4', 'L'), 'projects', 'project_name'), 'Site 1 IDR 340, Site 2 USD 55, Site 3 IDR 80, IDR 50', 'totals are for each project and currency');
select is(pg_temp.sums(pg_temp.det('00a4', 'L'), 'channels', 'payment_channel_name'), 'Bank one IDR 300, Bank two IDR 50, Bank two USD 55, IDR 120', 'totals are for each channel and currency');
update org_payment_channel_settings set enabled = false where org_id = pg_temp.i('000a');
select is(pg_temp.det('00a4', 'L') -> 'totals' -> 'channels', 'null', 'channel totals are absent when the organisation uses no channels');
select is((select count(*)::int from jsonb_array_elements(pg_temp.det('00a4', 'L') -> 'lines') r where coalesce(r ->> 'payment_channel_id', r ->> 'payment_channel_name') is not null), 0, 'and so is the channel of each line');
update org_payment_channel_settings set enabled = true where org_id = pg_temp.i('000a');

-- ── who opens it, and what they may do ─────────────────────────────────────────────────────────────
select is(pg_temp.det(u, 'L') #>> '{}', w, 'only a reader opens a list: not ' || u) from (values ('00a3', 'P0002'), ('00a5', 'P0002'), ('00a8', '42501'), ('00a9', '42501'), ('00b1', 'P0002')) x(u, w);
select is(pg_temp.run('00a4', format('select payment_list_detail(%L)', pg_temp.i('0fff'))), 'P0002', 'an unknown list is not found');
select is(pg_temp.det('00a4', 'L') -> 'may', '{"edit": true, "send": true, "recall": false, "decide": false, "pay": false, "remove_line": true}', 'Finance edits and sends a draft');
select is(pg_temp.det('00a4', 'N') -> 'may' -> 'send', 'false', 'an empty list is not sent');
select is(pg_temp.det('00a2', 'L') -> 'may', '{"edit": false, "send": false, "recall": false, "decide": false, "pay": false, "remove_line": false}', 'an Executive reads a draft');
select is((select string_agg(c ->> 'name', ', ') from jsonb_array_elements(pg_temp.det('00a4', 'L') -> 'decider_choices') c), 'Admin, Executive', 'the deciders to choose from: not the requester of a line');
select is(pg_temp.det('00a2', 'L') -> 'decider_choices', '[]', 'a person who does not send gets no choices');
update organizations set payment_requests_enabled = false where id = pg_temp.i('000a');
select is(pg_temp.det('00a4', 'L') -> 'may' -> 'edit', 'false', 'a list is read and not changed while payment requests are off');
select is(pg_temp.det('00a4', 'L') ->> 'paused' || ' ' || (pg_temp.run('00a4', 'select payment_list_index()')::jsonb ->> 'paused'), 'true true', 'the list and the lists say that nothing can be changed');
update organizations set payment_requests_enabled = true where id = pg_temp.i('000a');
delete from org_three_way_match_settings where org_id = pg_temp.i('000a');

select pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('L'), pg_temp.i('00a2')));
select is(pg_temp.det('00a2', 'L') -> 'may' -> 'decide', 'true', 'the decider may decide');
select is(pg_temp.det(u, 'L') -> 'may' ->> 'decide', 'false', 'nobody else may: ' || u) from unnest(array['00a1', '00a4', '00a7']) u;
select is(pg_temp.det('00a6', 'L') -> 'may' -> 'recall', 'true', 'Finance may recall');
select pg_temp.run('00a2', format('select payment_list_decide(%L, %L, %L)', pg_temp.line('L', '0e02'), 'not_now', 'Later'));
select is(pg_temp.sums(pg_temp.det('00a4', 'L'), 'currencies', null), 'IDR 470 0, USD 55 0', 'a Not now line keeps its amount');
select pg_temp.run('00a2', format('select payment_list_mark_rest_pay(%L)', pg_temp.m('L')));
select is(pg_temp.lines(pg_temp.det('00a4', 'L'), 'decision'), '0e04 pay, 0e01 pay, 0e02 not_now, 0e03 pay, 0e09 pay, 0801 pay', 'every line shows its decision');
set local session_replication_role = replica;
update payment_requests set requester_id = pg_temp.i('00a6') where id = pg_temp.i('0901');
set local session_replication_role = origin;
select is(split_part(pg_temp.lines(pg_temp.det('00a6', 'L'), 'pay_refusal'), ',', 1), '0e04 PR_PAYER_REQUESTER', 'the line says why this person may not pay it');
select is(split_part(pg_temp.lines(pg_temp.det('00a4', 'L'), 'pay_refusal'), ',', 1), '0e04 -', 'another Finance person may pay it');
create function pg_temp.claim_as(u text, claimant text, approver text) returns text language plpgsql as $$
declare r text; begin
  set local session_replication_role = replica;
  update expense_claims set claimant_id = pg_temp.i(claimant), approved_by_id = pg_temp.i(approver) where id = pg_temp.i('0801');
  set local session_replication_role = origin;
  select coalesce(x ->> 'pay_refusal', '-') into r from jsonb_array_elements(pg_temp.det(u, 'L') -> 'lines') x where x ->> 'source_kind' = 'claim'; raise exception using errcode = 'ZZ001', message = r;
exception when sqlstate 'ZZ001' then return sqlerrm; end $$;
select is(pg_temp.claim_as(u, c, a), w, 'a claim line says why this person may not pay it: ' || w) from (values
  ('00a6', '00a6', '00a3', 'PR_PAYER_REQUESTER'), ('00a6', '00a5', '00a6', 'PR_PAYER_APPROVER'), ('00a4', '00a5', '00a6', '-'), ('00a2', '00a2', '00a3', '-')) x(u, c, a, w);
select is((pg_temp.det('00a4', 'L') -> 'list' ->> 'decider_role'), 'Executive', 'the list names the job role of its decider');
select is(pg_temp.det('00a2', 'L') -> 'may' -> 'pay', 'false', 'the decider does not pay');
select is((select string_agg(u || ' ' || (pg_temp.det(u, 'L') -> 'may' ->> 'remove_line'), ', ' order by u) from unnest(array['00a1', '00a2', '00a4']) u), '00a1 false, 00a2 false, 00a4 true', 'only Finance takes a line off a decided list');
set local session_replication_role = replica;
update payment_requests set requester_id = pg_temp.i('00a7') where id = pg_temp.i('0901');
set local session_replication_role = origin;
select is(split_part(pg_temp.lines(pg_temp.det('00a7', 'L'), 'pay_refusal'), ',', 1), '0e04 -', 'a person who never pays gets no payer answer');
select pg_temp.run('00a4', format('select payment_list_record_payment(%L, %L, %L, %L, %L)', pg_temp.line('L', '0e01'), '2026-02-01', 'T-1', 30, 100));
select pg_temp.run('00a4', format('select payment_list_record_payment(%L, %L, %L, %L, %L)', pg_temp.line('L', '0e04'), '2026-02-02', 'T-2', 80, 80));
select is((select string_agg(right(r ->> 'source_id', 4) || ' ' || concat_ws('/', r ->> 'paid_amount', r ->> 'open_amount', case when r ->> 'paid_at' is not null then 'has a day' end, r ->> 'reference', r ->> 'active'), ', ' order by n)
             from jsonb_array_elements(pg_temp.det('00a4', 'L') -> 'lines') with ordinality x(r, n) where r ->> 'source_id' in (pg_temp.i('0e01')::text, pg_temp.i('0e02')::text, pg_temp.i('0e04')::text)),
  '0e04 80/0/has a day/T-2/false, 0e01 30/70.00/T-1/true, 0e02 0/200.00/false', 'a paid line keeps its amount and its day, and a part-paid line shows what is left');
select is(pg_temp.sums(pg_temp.det('00a4', 'L'), 'currencies', null), 'IDR 470 110, USD 55 0', 'the totals follow the payments');

-- The picker after the decision.
select is(pg_temp.ids(pg_temp.cand('N')), '0e01=70.00 0e02=200.00 0e08=80.00', 'the picker offers the rest of a part-paid bill and the Not now bill, and no bill that is still on another list');
select is((select string_agg(right(r ->> 'source_id', 4) || ' ' || coalesce(r ->> 'postponed_by', '-'), ', ' order by r ->> 'source_id') from jsonb_array_elements(pg_temp.cand('N') -> 'rows') r),
  '0e01 -, 0e02 January, 0e08 -', 'the picker names the list that postponed a bill');
select is((select string_agg(right(r ->> 'source_id', 4) || ' ' || coalesce(r ->> 'on_list_title', '-'), ', ' order by r ->> 'source_id') from jsonb_array_elements(pg_temp.cand('N') -> 'rows') r),
  '0e01 January, 0e02 -, 0e08 -', 'the picker names the decided list that holds the rest of a bill');
insert into made values ('K', pg_temp.run('00a4', $$ select payment_list_create('February') $$)::uuid);
select pg_temp.run('00a4', format('select payment_list_add_items(%L, %L)', pg_temp.m('K'), jsonb_build_array(jsonb_build_object('source_kind', 'bill', 'source_id', pg_temp.i('0e02')))));
select pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('K'), pg_temp.i('00a2')));
update payment_lists set sent_at = now() + interval '1 day' where id = pg_temp.m('K');
select pg_temp.run('00a2', format('select payment_list_decide(%L, %L)', pg_temp.line('K', '0e02'), 'not_now'));
select is((pg_temp.cand('N', 'inv-0e02') -> 'rows' -> 0 ->> 'postponed_by'), 'February', 'the picker names the last list that postponed a bill');
delete from payment_lists where id = pg_temp.m('K');
select is((select string_agg(e ->> 'kind' || ' ' || (e ->> 'actor_name'), ', ') from (select e from jsonb_array_elements(pg_temp.det('00a4', 'L') -> 'events') with ordinality x(e, n) where e ->> 'kind' in ('sent', 'decided') order by n) z),
  'sent Finance, decided Executive', 'the history names the person of each step');

-- ── the lists ──────────────────────────────────────────────────────────────────────────────────────
update payment_lists set created_at = now() - interval '1 day' where id = pg_temp.m('L');
create function pg_temp.idx(u text, c jsonb default null, n integer default 200) returns jsonb language plpgsql as $$ declare r text := pg_temp.run(u, format('select payment_list_index(%L, %L)', c, n)); begin return r::jsonb; exception when others then return to_jsonb(r); end $$;
create function pg_temp.titles(j jsonb) returns text language sql as $$ select string_agg(r ->> 'title', ',' order by n) from jsonb_array_elements(j -> 'rows') with ordinality x(r, n) $$;
select is(pg_temp.titles(pg_temp.idx(u)), 'Next,January', 'Finance, Executive and Admin see every list, the newest first: ' || u) from unnest(array['00a1', '00a2', '00a4', '00a7']) u;
select is(coalesce(pg_temp.titles(pg_temp.idx(u)), pg_temp.idx(u) ->> 0, 'none'), w, 'a page holds the lists that the person reads: ' || u) from (values ('00a3', 'none'), ('00a5', 'none'), ('00a8', '42501'), ('00a9', '42501'), ('00b1', 'none')) x(u, w);
update profiles set role = 'Engineer' where id = pg_temp.i('00a2');
select is(pg_temp.titles(pg_temp.idx('00a2')), 'January', 'a former Executive sees the list that they decided');
select set_config('request.jwt.claims', '', true);
update profiles set role = 'Project Manager', built_in_role = 'operational_manager' where id = pg_temp.i('00a2');
select is(coalesce(pg_temp.titles(pg_temp.idx('00a2')), 'none'), 'none', 'an Operational Manager sees no list, also not one that they decided in an earlier role');
select is(pg_temp.run('00a2', format('select payment_list_detail(%L)', pg_temp.m('L'))), 'P0002', 'an Operational Manager opens no list');
select set_config('request.jwt.claims', '', true);
update profiles set role = 'Executive', built_in_role = null where id = pg_temp.i('00a2');
select is(pg_temp.titles(pg_temp.idx('00a4', null, 1)) || ' then ' || pg_temp.titles(pg_temp.idx('00a4', pg_temp.idx('00a4', null, 1) -> 'next_cursor', 1)), 'Next then January', 'the pages hold every list once');
select is(pg_temp.idx('00a4') -> 'next_cursor', 'null', 'the last page has no cursor');
select is((select r ->> 'decider_role' from jsonb_array_elements(pg_temp.idx('00a4') -> 'rows') r where r ->> 'title' = 'Next'), null, 'a list without a decider has no job role');
select is((select r - 'id' - 'created_at' - 'sent_at' - 'decided_at' - 'planned_date' from jsonb_array_elements(pg_temp.idx('00a4') -> 'rows') r where r ->> 'title' = 'January'),
  '{"title": "January", "status": "ready", "sender_name": "Finance", "created_by_name": "Finance", "decider_name": "Executive", "decider_role": "Executive", "line_count": 6, "paid_count": 1,
    "totals": [{"currency": "IDR", "amount": 470.00}, {"currency": "USD", "amount": 54.50}]}'::jsonb, 'a list shows its people, its lines and its amount for each currency');

select pg_temp.run('00a4', format('select payment_list_add_items(%L, %L)', pg_temp.m('N'), jsonb_build_array(jsonb_build_object('source_kind', 'bill', 'source_id', pg_temp.i('0e01')))));
select is((select r ->> 'paid_count' from jsonb_array_elements(pg_temp.idx('00a4') -> 'rows') r where r ->> 'title' = 'January'), '1', 'the rest of a bill that moved to another list is not counted as paid');

-- ── more bills than one page ───────────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into procurement_invoices (org_id, procurement_id, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount)
select pg_temp.i('000a'), pg_temp.i('0c05'), 'MANY-' || n, 'Received', case when n % 3 > 0 then '2026-03-01'::date end, 1, 'IDR', 'inclusive', 0 from generate_series(1, 450) n;
set local session_replication_role = origin;
create function pg_temp.walk() returns text language plpgsql as $$
declare c jsonb; j jsonb; ids text[] := '{}'; pages int := 0; begin
  loop
    j := pg_temp.run('00a4', format('select payment_list_candidates(%L, %L, %L)', pg_temp.m('N'), 'many-', c))::jsonb;
    ids := ids || array(select r ->> 'source_id' from jsonb_array_elements(j -> 'rows') r); pages := pages + 1; c := nullif(j -> 'next_cursor', 'null'); exit when c is null or pages > 9;
  end loop;
  return format('%s pages, %s rows, %s bills', pages, cardinality(ids), (select count(distinct u) from unnest(ids) u)); end $$;
select is(pg_temp.walk(), '3 pages, 450 rows, 450 bills', 'the pages hold every bill once, also a bill without a date');

-- ── what is owed to a supplier ─────────────────────────────────────────────────────────────────────
-- The organisation already owes 100 on another purchase. This one has a bill of 100 and a bill of 200.
set local session_replication_role = replica;
insert into companies (id, org_id, name, type) values (pg_temp.i('0f02'), pg_temp.i('000b'), 'Supplier Beta', 'Vendor');
insert into procurements (id, org_id, code, title, requested_by_id, vendor_id, status, total_value, currency) values
  (pg_temp.i('0c20'), pg_temp.i('000b'), 'PL-0c20', 'Pumps', pg_temp.i('00b1'), pg_temp.i('0f02'), 'Vendor Invoiced', 300, 'IDR');
insert into procurement_invoices (id, org_id, procurement_id, reference_number, vi_number, status, invoice_date, amount, currency, tax_treatment, tax_amount) values
  (pg_temp.i('0e21'), pg_temp.i('000b'), pg_temp.i('0c20'), 'PUMP-1', 'VI-21', 'Received', '2026-01-01', 100, 'IDR', 'inclusive', 0),
  (pg_temp.i('0e22'), pg_temp.i('000b'), pg_temp.i('0c20'), null,     'VI-22', 'Received', '2026-02-01', 200, 'IDR', 'inclusive', 0);
set local session_replication_role = origin;
create function pg_temp.owed() returns text language sql volatile as $$
  select format('total %s, list %s, supplier %s, rows %s',
    pg_temp.run('00b1', $q$ select trim_scale(known_total) from get_supplier_payables_totals('2026-03-01') where currency = 'IDR' $q$),
    (select trim_scale(coalesce(sum((t ->> 'unpaid_known_amount')::numeric), 0)) from jsonb_array_elements(pg_temp.run('00b1', 'select purchase_list_page()')::jsonb -> 'totals') t),
    coalesce((select trim_scale((c ->> 'unpaid_amount')::numeric)::text from jsonb_array_elements(pg_temp.run('00b1', format('select vendor_supply_risk_suggestion(%L)', pg_temp.i('0f02')))::jsonb -> 'currencies') c), '-'),
    pg_temp.run('00b1', $q$ select string_agg(code, ' ' order by code) from supplier_payables() $q$)) $$;
select is(pg_temp.owed(), 'total 400, list 400, supplier 300, rows PL-0c0b PL-0c20', 'before a payment the two bills are owed in full');
set local session_replication_role = replica;
insert into payments (id, org_id, procurement_id, invoice_id, status, date, amount, currency) values (pg_temp.i('0d20'), pg_temp.i('000b'), pg_temp.i('0c20'), null, 'Paid', '2026-02-10', 40, 'IDR');
select is(pg_temp.owed(), 'total 360, list 360, supplier 260, rows PL-0c0b PL-0c20', 'bills of 100 and 200 with a payment of 40 still owe 260');
update procurements set status = 'Paid' where id = pg_temp.i('0c20');
select is(pg_temp.owed(), 'total 360, list 360, supplier 260, rows PL-0c0b PL-0c20', 'a purchase with the status Paid owes the open amount of its bills');
insert into erp_purchase_documents (id, org_id, erp_doctype, erp_name, currency, grand_total, outstanding_amount, erp_docstatus, erp_modified) values
  (pg_temp.i('0921'), pg_temp.i('000b'), 'Payment Entry', 'PE-1', 'IDR', 25, null, 1, '1'), (pg_temp.i('0922'), pg_temp.i('000b'), 'Payment Entry', 'PE-2', 'IDR', 7, null, 2, '1'),
  (pg_temp.i('0923'), pg_temp.i('000b'), 'Payment Entry', 'PE-3', 'IDR', 9, null, 1, '1'),  (pg_temp.i('0924'), pg_temp.i('000b'), 'Purchase Invoice', 'PINV-1', 'IDR', 50, 30, 1, '1');
update erp_purchase_documents set pmo_owned = true where id = pg_temp.i('0923');
insert into procurement_erp_links (org_id, procurement_id, erp_purchase_document_id) select pg_temp.i('000b'), pg_temp.i('0c20'), pg_temp.i(k) from unnest(array['0921', '0922', '0923']) k;
create function pg_temp.opens(o text, p text) returns text language sql as $$
  select string_agg(right(x.invoice_id::text, 4) || '=' || trim_scale(x.open_amount), ' ' order by x.invoice_id) from payment_list_open_amounts(pg_temp.i(o), array[pg_temp.i(p)]) x $$;
select is(pg_temp.opens('000b', '0c20'), '0e21=35 0e22=200', 'a linked payment of the accounting system is taken off the oldest bill first; a cancelled one and a copy of a PMO payment are not');
select is(pg_temp.owed(), 'total 335, list 335, supplier 235, rows PL-0c0b PL-0c20', 'a linked payment of the accounting system is taken off what is owed');
insert into procurement_erp_links (org_id, procurement_id, erp_purchase_document_id) values (pg_temp.i('000b'), pg_temp.i('0c20'), pg_temp.i('0924'));
select is(pg_temp.owed(), 'total 385, list 385, supplier 285, rows PL-0c0b PL-0c20', 'a linked bill of the accounting system is owed beside the bills of PMO');
update procurement_invoices set voided_at = now(), erp_cancelled_at = now(), void_reason = 'x', voided_by = pg_temp.i('00b1') where procurement_id = pg_temp.i('0c20');
select is(pg_temp.owed(), 'total 130, list 130, supplier 30, rows PL-0c0b PL-0c20', 'a purchase with only a linked bill owes the outstanding amount of that bill');
update procurement_invoices set voided_at = null, erp_cancelled_at = null, void_reason = null, voided_by = null where procurement_id = pg_temp.i('0c20');
update procurements set status = 'Cancelled' where id = pg_temp.i('0c20');
select is(pg_temp.owed(), 'total 100, list 100, supplier -, rows PL-0c0b', 'a cancelled purchase owes nothing');
update procurements set status = 'Paid' where id = pg_temp.i('0c20');
delete from procurement_erp_links where procurement_id = pg_temp.i('0c20');
insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values (pg_temp.i('000b'), pg_temp.i('0c20'), pg_temp.i('0e22'), 'Paid', '2026-02-11', 200, 'IDR'), (pg_temp.i('000b'), pg_temp.i('0c20'), pg_temp.i('0e21'), 'Paid', '2026-02-11', 60, 'IDR');
select is(pg_temp.owed(), 'total 100, list 100, supplier -, rows PL-0c0b', 'a purchase whose bills are paid in full owes nothing');
set local session_replication_role = origin;
select is((select string_agg(coalesce(b ->> 'tax_amount', '-') || ' ' || (b ->> 'withheld_amount') || ' ' || (b ->> 'deduction_amount'), ', ')
             from jsonb_array_elements(pg_temp.run('00a4', 'select purchase_list_page(null, null, ''{"q": "in dollars"}'')')::jsonb -> 'rows') r, jsonb_array_elements(r -> 'procurement_invoices') b),
  '5.50 1.00 0.00', 'a row of the purchase list carries the tax, the withheld tax and the back-charge of each bill');
select is(pg_temp.run('00a5', 'select count(*)::text from supplier_payables()'), pg_temp.run('00a5', $q$ select count(*)::text from procurements where status = 'Vendor Invoiced' $q$), 'a requester reads no more than the waiting purchases that they already see');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute') and not (select prosecdef from pg_proc where oid = f::regprocedure), 'the rows and prices of the caller decide the answer: ' || f)
  from unnest(array['public.supplier_open_balances(uuid)', 'public.supplier_payables()', 'public.payment_list_open_amounts(uuid,uuid[])', 'public.get_supplier_payables_totals(date)', 'public.vendor_supply_risk_suggestion(uuid)']) f;
select is((select reloptions from pg_class where oid = 'public.procurement_invoices_masked'::regclass), array['security_invoker=true'], 'the price view of bills reads with the rights of the caller');
update organizations set hide_prices_from_requesters = true where id = pg_temp.i('000a');
select is(pg_temp.run('00a4', format('select deduction_amount::text from procurement_invoices_masked where id = %L', pg_temp.i('0e09'))), '20.00', 'the back-charge of a bill is readable where prices are');

select * from finish();
rollback;
