-- 3251_payment_list_functions.test.sql. Migration under test: 3251_payment_list_functions.sql.
-- A list is built from purchases, bills and claims, sent to one decider, recalled until the decision, and decided line by line.
-- MUTATION NOTES (break the tagged line in 3251; the named assertion must go red; restore):
--   mut:pl_rest_event ...... 'Mark the rest Pay writes one event for each line with its amount'
--   mut:pl_rest_mark ....... 'and one event that says how many lines it marked'
--   mut:pl_recall_lock ..... 'a recall takes the lock of an addition'
--   mut:pl_add_number ...... 'the answer names the number of each bill that was not added'
--   mut:pl_plan_state ...... 'a sent list takes no change: payment_list_set_planned_date'
--   mut:pl_add_rest_event .. 'the first list tells to which list the rest of a bill went'
--   mut:pl_addp_keys ....... 'the answer of adding purchases has the keys of its type' (3269)
--   mut:pl_open_* is in 3235. gross / withheld / deduction / live / paid_only / fifo / unnamed ... 'the open amount of each bill'
--   mut:pl_facts_bill_org / claim_org / add_foreign / addp_org ....... 'a bill, claim or purchase of another organisation is not found'
--   mut:pl_facts_live / nothing / claim / add_state .................. 'the answer names each bill that was not added and why'
--   mut:pl_facts_requester / decider_requester ....................... 'the requester of a line may not decide, and the refusal names the line'
--   mut:pl_facts_advance ............................................. 'a claim is open for its amount less the open advance'
--   mut:pl_lock_org .................................................. 'Finance of another organisation finds no list'
--   mut:pl_lock_state ................................................ 'a sent list takes no change'
--   mut:pl_finish_open / close_undecided ............................. 'the last decision makes the list ready'
--   mut:pl_decider_sender / role / light / active .................... 'the decider is an active Executive or Admin who did not send the list'
--   mut:pl_add_rest .................................................. 'the rest of a part-paid bill goes on the next list'
--   mut:pl_*_role .................................................... 'only Finance ...'
--   mut:pl_move_shift ................................................ 'a typed position moves the line and the others keep their order'
--   mut:pl_send_empty / send_decider / recall_state .................. the send and recall assertions
--   mut:pl_decide_reader / person / again / state / not_now .......... the decision assertions
--   mut:pl_rest_reader / person / again / state / empty_only ......... 'Mark the rest Pay fills only the empty lines'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32510000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, with the code of a payment request refusal, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;

-- ── people, organisations, purchases, bills and claims ─────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PL Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'PL Other', 'IDR', 'UTC', true);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('000a'), pg_temp.i('000b'));
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl3251-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i('00' || k), pg_temp.i(o), n, 'pl3251-' || k || '@example.com', r::user_role, s::profile_status, b from (values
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

-- ── the open amount ────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(right(i.id::text, 4) || '=' || coalesce(public.payment_request_bill_open_amount(i.id)::text, 'none'), ' ' order by i.id) from procurement_invoices i where i.org_id = pg_temp.i('000a')),
  '0e01=100.00 0e02=200.00 0e03=54.50 0e04=80.00 0e05=none 0e06=0.00 0e07=0.00 0e08=80.00 0e09=50.00',
  'the open amount of each bill: tax added, withheld tax and back-charges taken off, no voided bill, and a payment without a bill applies to the oldest bill first');
insert into payments (id, org_id, procurement_id, invoice_id, status, date, amount, currency) values
  (pg_temp.i('0d01'), pg_temp.i('000a'), pg_temp.i('0c01'), pg_temp.i('0e02'), 'Scheduled', '2026-01-10', 30, 'IDR');
select is(public.payment_request_bill_open_amount(pg_temp.i('0e02')), 200.00, 'a scheduled payment leaves the amount open');
set local session_replication_role = replica; delete from payments where id = pg_temp.i('0d01'); set local session_replication_role = origin;
set local session_replication_role = replica;
insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount, erp_docstatus, erp_cancelled_at) values
  (pg_temp.i('0e0c'), pg_temp.i('000a'), pg_temp.i('0c04'), 'Received', 30, 'IDR', 'inclusive', 0, 2, null), (pg_temp.i('0e0d'), pg_temp.i('000a'), pg_temp.i('0c04'), 'Received', 30, 'IDR', 'inclusive', 0, 1, now());
insert into procurements (id, org_id, title, requested_by_id, status, total_value, currency) values (pg_temp.i('0c0c'), pg_temp.i('000b'), 'Other without a bill', pg_temp.i('00b1'), 'Approved', 1, 'IDR');
set local session_replication_role = origin;
select is(public.payment_request_bill_open_amount(pg_temp.i(b)), null, 'a bill that is cancelled in the connected system has no open amount: ' || b) from unnest(array['0e0c', '0e0d']) b;
set local session_replication_role = replica; delete from procurement_invoices where id in (pg_temp.i('0e0c'), pg_temp.i('0e0d')); set local session_replication_role = origin;
select is((select has_function_privilege(r, 'public.payment_request_bill_open_amount(uuid)', 'execute')), false, r || ' cannot call the open amount') from unnest(array['anon', 'authenticated']) r;

-- ── a recall and an addition ───────────────────────────────────────────────────────────────────────
-- Nothing was added in this transaction yet, so the lock that is found is the lock of the recall.
create function pg_temp.add_lock() returns boolean language sql as $$
  select exists (select 1 from pg_locks k where k.locktype = 'advisory' and k.pid = pg_backend_pid() and k.granted
                    and (k.classid::bigint << 32 | k.objid::bigint) = hashtextextended('payment-list-add:' || pg_temp.i('000a')::text, 0)) $$;
insert into payment_lists (id, org_id, title, status, created_by, sender_id, decider_id, sent_at) values (pg_temp.i('0701'), pg_temp.i('000a'), 'Sent before', 'sent', pg_temp.i('00a4'), pg_temp.i('00a4'), pg_temp.i('00a7'), now());
select is(pg_temp.add_lock(), false, 'no addition ran in this transaction yet');
select pg_temp.run('00a4', format('select payment_list_recall(%L)', pg_temp.i('0701')));
select is(pg_temp.add_lock(), true, 'a recall takes the lock of an addition');
select ok((select position('payment_list_lock(' in prosrc) between 1 and position('payment_list_add_lock(' in prosrc) and position('payment_list_add_lock(' in prosrc) < position('from public.payment_list_lines' in prosrc)
             from pg_proc where oid = 'public.payment_list_recall(uuid)'::regprocedure), 'a recall locks the list first, then the additions, and then reads the lines, as an addition does');
delete from payment_lists where id = pg_temp.i('0701');

-- ── a list is built ────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.run(u, $$ select 'made' from payment_list_create('A list') $$), w, 'only Finance makes a list: ' || u) from (values
  ('00a1', '42501'), ('00a2', '42501'), ('00a3', '42501'), ('00a5', '42501'), ('00a8', '42501'), ('00a9', '42501'), ('00b1', 'made'), ('00a4', 'made')) x(u, w);
select is(pg_temp.run('00a4', $$ select 'made' from payment_list_create('  ') $$), '22023', 'a list needs a title');
insert into made values ('L', pg_temp.run('00a4', $$ select payment_list_create(' January ', '2026-01-31') $$)::uuid), ('M', pg_temp.run('00a6', $$ select payment_list_create('February') $$)::uuid);
select is((select title || ' ' || planned_date || ' ' || status || ' ' || (created_by = pg_temp.i('00a4')) from payment_lists where id = pg_temp.m('L')), 'January 2026-01-31 draft true', 'a new list is a draft with its title and date');

select is(pg_temp.run('00a4', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0c02'), pg_temp.i('0c01'), pg_temp.i('0c04'), pg_temp.i('0c02')]))::jsonb #- '{skipped}',
  '{"added": 3, "purchases": 2}', 'every open bill of the purchases is added once, in the order of the purchases');
select is(pg_temp.shape('L'), '0e03:1 0e01:2 0e02:3', 'the lines stand in the order of the purchases, the oldest bill first');
select is((select string_agg((s ->> 'reason') || ' ' || (s ->> 'title') || ' ' || (s ->> 'number') || ' ' || right(s ->> 'invoice_id', 4), ', ' order by s ->> 'invoice_id')
            from jsonb_array_elements(pg_temp.run('00a4', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0c04'), pg_temp.i('0c05')]))::jsonb -> 'skipped') s),
  'not_live Closed bills INV-0e05 0e05, nothing_open Closed bills INV-0e06 0e06, nothing_open Paid in part INV-0e07 0e07', 'the answer names each bill that was not added, its number and why');
select is(pg_temp.shape('L'), '0e03:1 0e01:2 0e02:3 0e08:4', 'the open bill of a purchase that was paid in part is added');
select is(pg_temp.run('00a6', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('M'), array[pg_temp.i('0c01'), pg_temp.i('0c03')]))::jsonb,
  jsonb_build_object('added', 1, 'purchases', 1, 'skipped', jsonb_build_array(
    jsonb_build_object('invoice_id', pg_temp.i('0e01'), 'procurement_id', pg_temp.i('0c01'), 'title', 'Two bills', 'number', 'INV-0e01', 'reason', 'on_other_list', 'list_title', 'January'),
    jsonb_build_object('invoice_id', pg_temp.i('0e02'), 'procurement_id', pg_temp.i('0c01'), 'title', 'Two bills', 'number', 'INV-0e02', 'reason', 'on_other_list', 'list_title', 'January'))),
  'a bill on another open list is skipped and the answer names that list');
select is(pg_temp.run('00a4', format('select payment_list_add_items(%L, %L)', pg_temp.m('L'), jsonb_build_array(
    jsonb_build_object('source_kind', 'claim', 'source_id', pg_temp.i('0801')), jsonb_build_object('source_kind', 'claim', 'source_id', pg_temp.i('0802')))))::jsonb #- '{skipped,0,source_id}',
  '{"added": 1, "skipped": [{"source_kind": "claim", "title": "Lunch", "number": "EXP-2", "reason": "not_live", "list_title": null}]}', 'an approved claim is added and a submitted claim is not');
select is(pg_temp.run('00a4', q), 'P0002', 'a bill, claim or purchase of another organisation is not found') from (values
  (format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0c0b')])), (format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0fff')])),
  (format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0c0c')])),
  (format('select payment_list_add_items(%L, %L)', pg_temp.m('L'), jsonb_build_array(jsonb_build_object('source_kind', 'bill', 'source_id', pg_temp.i('0e0b')))))) x(q);
select is(pg_temp.run('00a4', format('select payment_list_add_items(%L, %L)', pg_temp.m('L'), j)), '22023', 'a wrong choice is refused: ' || j)
  from unnest(array['[]', '{}', '[{"source_kind":"order","source_id":"32510000-0000-0000-0000-000000000e01"}]', '[{"source_kind":"bill"}]']) j;
select is((select count(*)::int from payment_list_item_facts(pg_temp.i('000a'), array[pg_temp.i('0e0b')], null)) + (select count(*)::int from payment_list_item_facts(pg_temp.i('000b'), null, array[pg_temp.i('0801')])), 0,
  'the facts of a bill or claim stay in its organisation');

-- A claim that an open advance covers in part.
set local session_replication_role = replica;
insert into expense_claims (id, org_id, claimant_id, kind, title, currency, amount, status, advance_id, paid_on) values
  (pg_temp.i('0803'), pg_temp.i('000a'), pg_temp.i('00a5'), 'advance', 'Advance', 'IDR', 25, 'Paid', null, '2026-01-01'),
  (pg_temp.i('0804'), pg_temp.i('000a'), pg_temp.i('00a5'), 'claim', 'Hotel', 'IDR', 60, 'Approved', pg_temp.i('0803'), null),
  (pg_temp.i('0805'), pg_temp.i('000a'), pg_temp.i('00a5'), 'claim', 'Snack', 'IDR', 20, 'Approved', pg_temp.i('0803'), null);
set local session_replication_role = origin;
select is((select string_agg(title || ' ' || open_amount || ' ' || state, ', ' order by title) from payment_list_item_facts(pg_temp.i('000a'), null, array[pg_temp.i('0804'), pg_temp.i('0805')])),
  'Hotel 35.00 live, Snack 0.00 nothing_open', 'a claim is open for its amount less the open advance');

-- Order, date and removal.
select is(pg_temp.run('00a4', format('select payment_list_move(%L, 1)', pg_temp.line('L', '0e08'))), '', 'Finance moves a line');
select is(pg_temp.shape('L'), '0e08:1 0e03:2 0e01:3 0e02:4 0801:5', 'a typed position moves the line and the others keep their order');
select pg_temp.run('00a4', format('select payment_list_move(%L, 3)', pg_temp.line('L', '0e08')));
select is(pg_temp.shape('L'), '0e03:1 0e01:2 0e08:3 0e02:4 0801:5', 'a line moves down');
select pg_temp.run('00a4', format('select payment_list_move(%L, 99)', pg_temp.line('L', '0e03')));
select is(pg_temp.shape('L'), '0e01:1 0e08:2 0e02:3 0801:4 0e03:5', 'a position after the last line is the last place');
select is(pg_temp.run('00a4', format('select payment_list_move(%L, 0)', pg_temp.line('L', '0e03'))), '22023', 'a position is 1 or higher');
select is(pg_temp.run('00a4', format('select payment_list_set_date(%L, %L)', pg_temp.line('L', '0e01'), '2026-02-02')), '', 'Finance sets the day of a line');
select is((select planned_date from payment_list_lines where id = pg_temp.line('L', '0e01')), '2026-02-02', 'the line keeps its own day');
select is(pg_temp.run('00a4', format('select payment_list_set_planned_date(%L, %L)', pg_temp.m('L'), '2026-02-05')), '', 'Finance changes the planned date of a list');
select is((select planned_date from payment_lists where id = pg_temp.m('L')), '2026-02-05', 'the list has the new date');
select is((select string_agg(e.kind || ' ' || (e.data ->> 'planned_date') || ' ' || (e.line_id is null), ', ' order by e.at, e.id) from payment_list_events e where e.list_id = pg_temp.m('L') and e.data ? 'planned_date'),
  'line_dated 2026-02-02 false, date_set 2026-02-05 true', 'the history tells the date of a line from the date of the list');
select is(pg_temp.run('00a4', format('select payment_list_set_planned_date(%L, null)', pg_temp.m('M'))), '', 'the planned date is cleared');
select is((select planned_date from payment_lists where id = pg_temp.m('M')), null, 'and the list has no date');
select is(pg_temp.run('00a4', format('select payment_list_remove(%L)', pg_temp.line('L', '0e08'))), '', 'Finance removes a line');
select is(pg_temp.shape('L'), '0e01:1 0e02:2 0801:3 0e03:4', 'a removed line leaves no gap');
select is(pg_temp.run('00a4', format('select payment_list_remove(%L)', pg_temp.line('L', '0e08'))), 'P0002', 'a removed line is gone');
select is(pg_temp.run('00a4', format('select payment_list_move(%L, 1)', pg_temp.line('L', '0e08'))), 'P0002', 'a removed line does not move');
select is((pg_temp.run('00a6', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('M'), array[pg_temp.i('0c05')]))::jsonb ->> 'added'), '1', 'a removed bill can go on another list');

-- Who may change a list: each function against each person.
create temp table calls (f text, q text, other text default 'P0002');
insert into calls values
  ('payment_list_add_from_purchases', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0c06')])),
  ('payment_list_add_items', format('select payment_list_add_items(%L, %L)', pg_temp.m('L'), jsonb_build_array(jsonb_build_object('source_kind', 'bill', 'source_id', pg_temp.i('0e09'))))),
  ('payment_list_remove', format('select payment_list_remove(%L)', pg_temp.line('L', '0e01'))), ('payment_list_move', format('select payment_list_move(%L, 1)', pg_temp.line('L', '0e02'))),
  ('payment_list_set_planned_date', format('select payment_list_set_planned_date(%L, null)', pg_temp.m('L'))),
  ('payment_list_set_date', format('select payment_list_set_date(%L, null)', pg_temp.line('L', '0e01'))), ('payment_list_send', format('select payment_list_send(%L, %L)', pg_temp.m('L'), pg_temp.i('00a2')));
select is(pg_temp.run(u, c.q), '42501', format('only Finance calls %s: not %s', c.f, u)) from calls c cross join unnest(array['00a1', '00a2', '00a3', '00a5', '00a8', '00a9']) u;
select is(pg_temp.run('00b1', c.q), 'P0002', 'Finance of another organisation finds no list: ' || c.f) from calls c;
update organizations set payment_requests_enabled = false where id = pg_temp.i('000a');
select is(pg_temp.run('00a4', c.q), 'P0001 PR_OFF', 'nothing changes while payment requests are off: ' || c.f) from calls c;
update organizations set payment_requests_enabled = true where id = pg_temp.i('000a');
select is(pg_temp.shape('L'), '0e01:1 0e02:2 0801:3 0e03:4', 'no refused call changed the list');

-- ── send ───────────────────────────────────────────────────────────────────────────────────────────
insert into made values ('E', pg_temp.run('00a4', $$ select payment_list_create('Empty') $$)::uuid);
select is(pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('E'), pg_temp.i('00a2'))), '23514 PR_LIST_EMPTY', 'an empty list is not sent');
select pg_temp.run('00a4', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('E'), array[pg_temp.i('0c06')]));
select pg_temp.run('00a4', format('select payment_list_remove(%L)', pg_temp.line('E', '0e09')));
select is(pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('E'), pg_temp.i('00a2'))), '23514 PR_LIST_EMPTY', 'a list whose lines were all removed is not sent');
select is(pg_temp.why('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('L'), pg_temp.i('00a4')))::jsonb, '{"reason": "sender"}', 'the refusal says that the sender does not decide');
update profiles set role = 'Admin', built_in_role = null where id = pg_temp.i('00a6');
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl-x' || k || '@example.com' from unnest(array['c1', 'c2']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  (pg_temp.i('00c1'), pg_temp.i('000a'), 'Executive left', 'pl-xc1@example.com', 'Executive', 'disabled', null);
set local session_replication_role = replica;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values (pg_temp.i('00c2'), pg_temp.i('000a'), 'Field Executive', 'pl-xc2@example.com', 'Executive', 'active', 'foreman');
set local session_replication_role = origin;
select is(pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('L'), d)), '42501 PR_LIST_DECIDER', 'the decider is an active Executive or Admin who did not send the list: not ' || n) from (values
  (pg_temp.i('00a4'), 'the sender'), (null, 'nobody'), (pg_temp.i('00a3'), 'a Project Manager'), (pg_temp.i('00b1'), 'a person of another organisation'), (pg_temp.i('00c1'), 'a disabled Executive'), (pg_temp.i('00c2'), 'a field account')) x(d, n);
update profiles set role = 'Finance' where id = pg_temp.i('00a6');
select is(pg_temp.run('00a6', format('select payment_list_send(%L, %L)', pg_temp.m('M'), pg_temp.i('00a7'))), '42501 PR_LIST_DECIDER', 'the requester of a line may not decide');
select is(pg_temp.why('00a6', format('select payment_list_send(%L, %L)', pg_temp.m('M'), pg_temp.i('00a7')))::jsonb, '{"reason": "requester", "line": "INV-0e04 · From a request"}', 'the refusal names the line of the requester');
update profiles set role = 'Executive' where id = pg_temp.i('00a5');
select is(pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('L'), pg_temp.i('00a5'))), '42501 PR_LIST_DECIDER', 'the claimant of a claim and the requester of a purchase may not decide');
update profiles set role = 'Engineer' where id = pg_temp.i('00a5');
select is(pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('L'), pg_temp.i('00a2')))::jsonb, jsonb_build_object('list_id', pg_temp.m('L'), 'status', 'sent'), 'Finance sends the list');
select is(pg_temp.notes('00a2'), 'A payment list waits for your decision / payment_list', 'the decider gets a notice');
select is(pg_temp.run('00a4', c.q), '23514 PR_LIST_STATE', 'a sent list takes no change: ' || c.f) from calls c;

-- ── the decision ───────────────────────────────────────────────────────────────────────────────────
create function pg_temp.dec(u text, l text, s text, d text, c text default null) returns text language sql volatile as $$ select pg_temp.run(u, format('select payment_list_decide(%L, %L, %L)', pg_temp.line(l, s), d, c)) $$;
select is(pg_temp.dec(u, 'L', '0e01', 'pay'), w, 'only the decider decides: not ' || u) from (values
  ('00a1', '42501 PR_LIST_DECIDER'), ('00a7', '42501 PR_LIST_DECIDER'), ('00a4', '42501 PR_LIST_DECIDER'), ('00a3', 'P0002'), ('00a5', 'P0002'), ('00a8', '42501'), ('00a9', '42501'), ('00b1', 'P0002')) x(u, w);
select is(pg_temp.run(u, format('select payment_list_mark_rest_pay(%L)', pg_temp.m('L'))), w, 'only the decider marks the rest: not ' || u) from (values
  ('00a1', '42501 PR_LIST_DECIDER'), ('00a7', '42501 PR_LIST_DECIDER'), ('00a4', '42501 PR_LIST_DECIDER'), ('00a3', 'P0002'), ('00a5', 'P0002'), ('00a8', '42501'), ('00a9', '42501'), ('00b1', 'P0002')) x(u, w);
select is(pg_temp.dec('00a2', 'L', '0e01', d), '22023', 'a decision is pay or not_now: ' || coalesce(d, 'none')) from unnest(array['later', null]) d;
select is(pg_temp.dec('00a2', 'L', '0e01', 'not_now', ' Wait for the receipt ')::jsonb - 'line_id', jsonb_build_object('list_id', pg_temp.m('L'), 'status', 'sent', 'undecided', 3), 'a line is marked Not now with a comment');
select is((select comment || ' ' || active from payment_list_lines where id = pg_temp.line('L', '0e01')), 'Wait for the receipt false', 'the comment stays and the line is not active');
select is((pg_temp.dec('00a2', 'L', '0e02', 'pay')::jsonb ->> 'undecided'), '2', 'a second line is marked Pay');

-- ── recall ─────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.run(u, format('select payment_list_recall(%L)', pg_temp.m('L'))), w, 'only Finance recalls: not ' || u) from (values
  ('00a1', '42501'), ('00a2', '42501'), ('00a3', '42501'), ('00a5', '42501'), ('00a8', '42501'), ('00a9', '42501'), ('00b1', 'P0002')) x(u, w);
insert into made values ('N', pg_temp.run('00a6', $$ select payment_list_create('Next') $$)::uuid);
select is((pg_temp.run('00a6', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('N'), array[pg_temp.i('0c01')]))::jsonb ->> 'added'), '1', 'a Not now bill can go on a later list');
select is(pg_temp.dec('00a2', 'L', '0e01', 'pay'), '23514 PR_LIST_STATE', 'a bill that went on another list is not marked Pay here');
select is(pg_temp.run('00a4', format('select payment_list_recall(%L)', pg_temp.m('L')))::jsonb ->> 'status', 'recalled', 'Finance recalls a list that is not decided');
select is(pg_temp.notes('00a2'), 'A payment list waits for your decision / payment_list; A payment list was recalled / payment_list', 'the decider hears of the recall');
select is(pg_temp.shape('L'), '0e02:2 0801:3 0e03:4', 'a recall clears the decisions, and a bill that is on another list now stays off this one');
select pg_temp.run('00a6', format('select payment_list_remove(%L)', pg_temp.line('N', '0e01')));
select is(pg_temp.run('00a4', format('select payment_list_recall(%L)', pg_temp.m('L'))), '23514 PR_LIST_STATE', 'a list is recalled once');
select is(pg_temp.dec('00a2', 'L', '0e02', 'pay'), '23514 PR_LIST_STATE', 'a recalled list is not decided');
select is(pg_temp.run('00a2', format('select payment_list_mark_rest_pay(%L)', pg_temp.m('L'))), '23514 PR_LIST_STATE', 'the rest of a recalled list is not marked');
select is((pg_temp.run('00a4', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('L'), array[pg_temp.i('0c01')]))::jsonb ->> 'added'), '1', 'a recalled list is changed as a draft');
select is(pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('L'), pg_temp.i('00a2')))::jsonb ->> 'status', 'sent', 'and it is sent again');

-- ── the last decision ──────────────────────────────────────────────────────────────────────────────
update profiles set role = 'Project Manager' where id = pg_temp.i('00a2');
select is(pg_temp.dec('00a2', 'L', '0e02', 'pay'), '42501 PR_LIST_DECIDER', 'a decider who is no longer an Executive does not decide');
select is(pg_temp.run('00a2', format('select payment_list_mark_rest_pay(%L)', pg_temp.m('L'))), '42501 PR_LIST_DECIDER', 'and does not mark the rest');
update profiles set role = 'Executive' where id = pg_temp.i('00a2');
select pg_temp.dec('00a2', 'L', '0801', 'not_now', 'Later');
update organizations set payment_requests_enabled = false where id = pg_temp.i('000a');
select is(pg_temp.dec('00a2', 'L', '0e02', 'pay'), 'P0001 PR_OFF', 'no decision while payment requests are off');
select is(pg_temp.run('00a2', format('select payment_list_mark_rest_pay(%L)', pg_temp.m('L'))), 'P0001 PR_OFF', 'the rest is not marked while payment requests are off');
select is(pg_temp.run('00a4', format('select payment_list_recall(%L)', pg_temp.m('L'))), 'P0001 PR_OFF', 'no recall while payment requests are off');
select is(pg_temp.run('00a4', $$ select payment_list_create('X') $$), 'P0001 PR_OFF', 'no new list while payment requests are off');
update organizations set payment_requests_enabled = true where id = pg_temp.i('000a');
select is(pg_temp.run('00a2', format('select payment_list_mark_rest_pay(%L)', pg_temp.m('L')))::jsonb - 'list_id', '{"status": "ready", "marked": 3}', 'Mark the rest Pay fills only the empty lines, and the last decision makes the list ready');
select is(pg_temp.shape('L'), '0e02:2:pay 0801:3:not_now:off 0e03:4:pay 0e01:5:pay', 'the Not now line keeps its decision');
select is(pg_temp.notes('00a4'), 'A payment list was decided / payment_list', 'the sender hears of the decision');
select is((select decided_at is not null from payment_lists where id = pg_temp.m('L')), true, 'the list keeps the time of the decision');
select is(pg_temp.run('00a4', format('select payment_list_recall(%L)', pg_temp.m('L'))), '23514 PR_LIST_STATE', 'a decided list is not recalled');
select is(pg_temp.dec('00a2', 'L', '0e02', 'not_now'), '23514 PR_LIST_STATE', 'a decided list is not decided again');

-- A list on which every line is Not now has nothing to pay.
insert into made values ('Z', pg_temp.run('00a4', $$ select payment_list_create('Nothing now') $$)::uuid);
select pg_temp.run('00a4', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('Z'), array[pg_temp.i('0c06')]));
select pg_temp.run('00a4', format('select payment_list_send(%L, %L)', pg_temp.m('Z'), pg_temp.i('00a1')));
select is(pg_temp.dec('00a1', 'Z', '0e09', 'not_now')::jsonb - 'line_id' - 'list_id', '{"status": "done", "undecided": 0}', 'an Admin decides too, and a list with only Not now lines is done');

-- The rest of a part-paid bill.
update payment_list_lines set payment_id = pg_temp.i('0d06') where id = pg_temp.line('L', '0e03');
select is(pg_temp.run('00a6', format('select payment_list_add_from_purchases(%L, %L)', pg_temp.m('N'), array[pg_temp.i('0c02'), pg_temp.i('0c01')]))::jsonb - 'skipped', '{"added": 1, "purchases": 1}',
  'the rest of a part-paid bill goes on the next list, and a bill without a payment stays on the decided list');
select is(pg_temp.shape('L') || ' | ' || pg_temp.shape('N'), '0e02:2:pay 0801:3:not_now:off 0e03:4:pay:off 0e01:5:pay | 0e03:1', 'the first list keeps the line as history and the next list asks a new decision');
select is(pg_temp.status('L'), 'ready', 'the first list still has lines to pay');

-- Every step is in the history with the person.
select is((select jsonb_agg(e.data order by l.source_id) from payment_list_events e join payment_list_lines l on l.id = e.line_id where e.list_id = pg_temp.m('L') and e.kind = 'line_decided' and l.source_id = pg_temp.i('0e01') and e.data ->> 'decision' = 'pay'),
  '[{"decision": "pay", "amount": 100.00}]', 'Mark the rest Pay writes one event for each line with its amount');
select is((select string_agg(e.data ->> 'marked', ',') from payment_list_events e where e.list_id = pg_temp.m('L') and e.kind = 'rest_marked_pay' and e.line_id is null), '3', 'and one event that says how many lines it marked');
select is((select e.data ->> 'moved_to' from payment_list_events e where e.list_id = pg_temp.m('L') and e.kind = 'rest_moved'), pg_temp.m('N')::text, 'the first list tells to which list the rest of a bill went');
select is((select string_agg(kind, ' ' order by at, id) from payment_list_events where list_id = pg_temp.m('Z')), 'created line_added sent line_decided decided done', 'the history names every step');
select is((select count(*)::int from payment_list_events where org_id = pg_temp.i('000a') and actor_id is null), 0, 'every step has its person');
-- A direct write is refused.
select is(pg_temp.run('00a4', q), '42501', 'a direct write is refused: ' || q) from unnest(array['update payment_lists set status = ''ready'' returning 1', 'update payment_list_lines set decision = ''pay'' returning 1',
  'delete from payment_list_events returning 1', 'delete from payment_lists returning 1']) q;

select * from finish();
rollback;
