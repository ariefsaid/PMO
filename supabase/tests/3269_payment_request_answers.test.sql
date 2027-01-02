-- 3269_payment_request_answers.test.sql. The answer of every payment request function has the keys of its type in
-- pmo-portal/src/lib/paymentRequests/contract.ts: no key is missing, no other key is there, and each value has the kind that the type gives.
-- A type is written here as 'key kind' pairs: s text, n number, b boolean, a list, o object, x anything. A question mark says that the value may be null.
-- A row type of a table is read from the table itself. Change a type here only together with contract.ts.
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3232_payment_request_fixture.inc

-- What differs between a value and a type: '' when nothing does.
create function pg_temp.differs(j jsonb, spec text) returns text language sql as $$
  with want as (select split_part(btrim(p), ' ', 1) as k, split_part(btrim(p), ' ', 2) as t from unnest(string_to_array(spec, ',')) p),
  have as (select key as k, left(jsonb_typeof(value), 1) as t, jsonb_typeof(value) = 'null' as no_value from jsonb_each(case when jsonb_typeof(j) = 'object' then j else '{}' end))
  select concat_ws('; ', case when jsonb_typeof(j) is distinct from 'object' then 'no object' end,
    (select 'missing ' || string_agg(w.k, ' ' order by w.k) from want w where not exists (select 1 from have h where h.k = w.k)),
    (select 'extra ' || string_agg(h.k, ' ' order by h.k) from have h where not exists (select 1 from want w where w.k = h.k)),
    (select 'kind ' || string_agg(h.k || '=' || h.t || '/' || w.t, ' ' order by h.k) from have h join want w on w.k = h.k
      where left(w.t, 1) <> 'x' and case when h.no_value then right(w.t, 1) <> '?' when h.t = 'a' then left(w.t, 1) <> 'a' else h.t <> left(w.t, 1) end)) $$;
-- The same for a list: at least one row, and the first row that differs.
create function pg_temp.rows_differ(j jsonb, spec text) returns text language sql as $$
  select case when jsonb_typeof(j) is distinct from 'array' then 'no list' when j = '[]' then 'no row to compare'
              else coalesce((select d from jsonb_array_elements(j) e cross join lateral pg_temp.differs(e, spec) d where d <> '' limit 1), '') end $$;
-- The row type of a table.
create function pg_temp.cols(t text) returns text language sql as $$
  select string_agg(a.attname || ' ' || case when a.atttypid::regtype::text in ('numeric', 'integer', 'bigint', 'smallint') then 'n' when a.atttypid = 'boolean'::regtype then 'b'
                      when a.atttypid = 'jsonb'::regtype then 'x' when a.atttypid::regtype::text like '%[]' then 'a' else 's' end || case when a.attnotnull then '' else '?' end, ',' order by a.attnum)
    from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped $$;
-- The answer of a call by one person.
create function pg_temp.call(u text, q text, variadic args text[] default '{}') returns jsonb language plpgsql as $$
declare v text := pg_temp.as(u, format('select ' || q, variadic args)); begin return v::jsonb; exception when others then raise exception '% answered %', q, v; end $$;
-- One assertion for an object and one for a list.
create function pg_temp.fits(j jsonb, spec text, what text) returns text language sql as $$ select is(pg_temp.differs(j, spec), '', what || ' has the keys of its type') $$;
create function pg_temp.rows_fit(j jsonb, spec text, what text) returns text language sql as $$ select is(pg_temp.rows_differ(j, spec), '', what || ' has the keys of its type') $$;

create temp table t (k text primary key, spec text);
insert into t values
  ('name', 'id s, name s'), ('required', 'id s, kind s, name s, min_amount n?, note s?, tax_document b, sort n'),
  ('settings', 'enabled b, ready b, erp_owned b, erp_ready b, number_prefix s, number_width n, next_number n, number_used n?, skip_project_approval b, documents_check_on b, tax_check_on b, fast_track_enabled b, required_documents a, step_people o'),
  ('waiting', 'step s, opened_at s, holders a'),
  ('list row', 'id s, number s?, status s, origin s, handling s, description s?, doc_kind s?, invoice_number s?, supplier_id s?, supplier_name s?, project_id s?, project_name s?, procurement_id s?, requester_id s?, requester_name s?, amount n?, currency s?, sent_at s?, created_at s, wanted_payment_date s?, waiting a, stuck b, payment_state s?'),
  ('purchase', 'id s, code s?, title s, status s, project_id s?, project_name s?, supplier_id s?, supplier_name s?, currency s, payment_channel_id s?, budget_category s?, approved_total n?, billed_total n?'),
  ('context', 'purchase o?, required_documents a, channels a?, fast_track_enabled b, subcontract_capture_required b, default_currency s, paused b'),
  ('detail', 'request o, steps a, documents a, files a, events a, holders a, match_lines a, received_items a, similar_bills a, order_comparison o?, bill_push o?, tax_choice o?, received_value_missing b, paid_amount n, paused b, stuck b, references o, may o'),
  ('may', 'edit b, send b, cancel b, decide_step_id s?, fast_track_blocked s?, record_match_lines b, take_over b, link_order b, move_route b, set_first_payment_tax b, set_reference b'),
  ('payable', 'source_kind s, source_id s, title s, payee_name s?, procurement_id s?, procurement_code s?, project_id s?, project_name s?, payment_channel_id s?, payment_channel_name s?, invoice_number s?, invoice_date s?, request_id s?, request_number s?, open_amount n, currency s, hold s?, urgent b, fast_track b, tax_open b'),
  ('export', 'route s, entity s, id s, number s?, date s?, project_name s?, supplier_name s?, procurement_code s?, request_number s?, invoice_number s?, description s?, amount n?, tax_amount n?, withheld_amount n?, currency s?, status s, requester_name s?, recorded_by_name s?, payment_channel_name s?, accounting_reference s?, supplier_tax_number s?, budget_category s?, file_names a'),
  ('history row', 'n n, case s, reason s?, warning s?'), ('reference row', 'n n, case s, reason s?');
create function pg_temp.t(k text) returns text language sql as $$ select spec from t where t.k = $1 $$;

-- ── settings ───────────────────────────────────────────────────────────────────────────────────────
select pg_temp.call('a1', 'to_jsonb(payment_required_document_save(''goods'', ''Delivery note''))');
insert into payment_request_step_people (org_id, step, user_id) values (pg_temp.i('0a'), 'tax', pg_temp.i('aa'));
create temp table r as select pg_temp.draft('a5', jsonb_build_object('procurement_id', pg_temp.i('c1'), 'invoice_number', 'A-1', 'description', 'Pump one')) as waiting, pg_temp.draft('a5', '{"invoice_number": "A-2"}') as draft, null::jsonb as sent;
select pg_temp.as('a5', format('select payment_request_attach(%L, %L, ''scan.pdf'', 1000, ''application/pdf'', array(select id from payment_request_documents where request_id = %1$L))', waiting, pg_temp.upload(waiting, '11111111-1111-1111-1111-111111111111'))) from r;
update r set sent = pg_temp.call('a5', 'payment_request_send(%L)', waiting::text);
create temp table a (k text primary key, j jsonb);
insert into a values ('settings', pg_temp.call('a1', 'payment_request_settings_read()')), ('saved', pg_temp.call('a1', 'set_payment_request_settings(p_number_width => 5)'));
select pg_temp.fits(j, pg_temp.t('settings'), 'the answer ' || k) from a where k in ('settings', 'saved');
select pg_temp.rows_fit(j -> 'required_documents', pg_temp.t('required'), 'a required document') from a where k = 'settings';
select pg_temp.fits(j -> 'step_people', 'documents a, tax a, finance a', 'the named people') from a where k = 'settings';
select pg_temp.rows_fit(j #> '{step_people,tax}', pg_temp.t('name'), 'a named person') from a where k = 'settings';
select is(j ->> 'number_used', '1', 'number_used is the highest counter value in use') from a where k = 'settings';
select is(pg_temp.call('b1', 'payment_request_settings_read()') ->> 'number_used', null, 'number_used is null while no request has a number');
select is(j ->> 'erp_owned' || ' ' || (j ->> 'erp_ready'), 'false true', 'erp_ready is true when no connected system owns purchases') from a where k = 'settings';

-- ── requests ───────────────────────────────────────────────────────────────────────────────────────
select pg_temp.fits(pg_temp.call('a5', 'payment_request_save_draft(%L)', '{"doc_kind": "goods"}'), 'id s, status s, updated_at s, documents a', 'the answer of a save');
select pg_temp.rows_fit(pg_temp.call('a5', 'payment_request_save_draft(%L)', '{"doc_kind": "goods"}') -> 'documents', 'id s, required_document_id s, name s, note s?, tax_document b, sort n', 'a document of a save');
select pg_temp.fits(sent, 'id s, number s, status s, round n, procurement_id s', 'the answer of a send') from r;
select pg_temp.fits(pg_temp.call('a5', 'payment_request_cancel(%L, ''No'')', pg_temp.draft('a5')::text), 'id s, status s, purchase s', 'the answer of a cancel');
insert into a values ('context', pg_temp.call('a4', 'payment_request_context(%L, null, ''goods'', 10)', pg_temp.i('c1')::text));
select pg_temp.fits(j, pg_temp.t('context'), 'the context') from a where k = 'context';
select pg_temp.fits(j -> 'purchase', pg_temp.t('purchase'), 'the purchase of the context') from a where k = 'context';
select pg_temp.rows_fit(j -> 'required_documents', pg_temp.t('required'), 'a required document of the context') from a where k = 'context';
insert into a values ('list', pg_temp.call('a4', 'payment_requests_list(''{}'', null, 1)')), ('all', pg_temp.call('a4', 'payment_requests_list()')),
  ('waiting', pg_temp.call('a4', 'payment_requests_list(''{"status": "waiting"}'')'));
select pg_temp.fits(j, 'rows a, counts o, paused b, next_cursor o?', 'the list') from a where k in ('list', 'all');
select pg_temp.fits(j -> 'counts', 'all n, mine n, waiting_for_me n, returned n, done n', 'the counts') from a where k = 'list';
select pg_temp.fits(j -> 'next_cursor', 'rank n, at s, id s', 'the cursor of the list') from a where k = 'list';
select pg_temp.rows_fit(j -> 'rows', pg_temp.t('list row'), 'a row of the list') from a where k = 'all';
select pg_temp.rows_fit(j -> 'rows' -> 0 -> 'waiting', pg_temp.t('waiting'), 'an open step of the list') from a where k = 'waiting';
select pg_temp.rows_fit(j #> '{rows,0,waiting,0,holders}', pg_temp.t('name'), 'a person of an open step') from a where k = 'waiting';
select is(jsonb_array_length(pg_temp.call('a4', 'payment_requests_list(%L)', jsonb_build_object(f, v)::text) -> 'rows'), 1, 'the list is filtered by ' || f) from r cross join (values
  ('search', 'PUMP ONE'), ('search', 'a-1'), ('status', 'waiting')) x(f, v);
select is(jsonb_array_length(pg_temp.call('a4', 'payment_requests_list(%L)', jsonb_build_object(f, v)::text) -> 'rows') > 0, w, 'the list is filtered by ' || f || ': ' || w) from (values ('project_id', pg_temp.i('81'), true), ('project_id', pg_temp.i('82'), false),
  ('supplier_id', pg_temp.i('d1'), true), ('supplier_id', pg_temp.i('d2'), false), ('requester_id', pg_temp.i('a5'), true), ('requester_id', pg_temp.i('a6'), false)) x(f, v, w);
select is(jsonb_array_length(pg_temp.call('a4', 'payment_requests_list(''{"handling": "urgent"}'')') -> 'rows'), 0, 'the list is filtered by handling');
insert into a select 'detail', pg_temp.call('a5', 'payment_request_detail(%L)', waiting::text) from r;
select pg_temp.fits(j, pg_temp.t('detail'), 'the detail') from a where k = 'detail';
select pg_temp.fits(j -> 'request', pg_temp.cols('payment_requests') || ', requester_name s?, project_name s?, supplier_name s?, supplier_has_tax_number b?, supplier_tax_number s?, payment_channel_name s?, procurement_code s?, procurement_title s?', 'the request of the detail') from a where k = 'detail';
select pg_temp.rows_fit(j -> 'steps', pg_temp.cols('payment_request_steps') || ', decided_by_name s?, seen s?', 'a step of the detail') from a where k = 'detail';
select pg_temp.rows_fit(j -> 'documents', pg_temp.cols('payment_request_documents') || ', file_ids a', 'a document of the detail') from a where k = 'detail';
select pg_temp.rows_fit(j -> 'files', pg_temp.cols('payment_request_files') || ', uploaded_by_name s?', 'a file of the detail') from a where k = 'detail';
select pg_temp.rows_fit(j -> 'events', pg_temp.cols('payment_request_events') || ', actor_name s?', 'an event of the detail') from a where k = 'detail';
select pg_temp.rows_fit(j -> 'holders', pg_temp.t('waiting'), 'a holder of the detail') from a where k = 'detail';
select pg_temp.fits(j -> 'references', 'request s?, bill s?, payments a, events a', 'the references of the detail') from a where k = 'detail';
select pg_temp.fits(j -> 'may', pg_temp.t('may'), 'what the caller may do') from a where k = 'detail';
select is(j #>> '{request,procurement_title}', 'Purchase c1', 'the detail names its purchase') from a where k = 'detail';

-- ── the checks ─────────────────────────────────────────────────────────────────────────────────────
-- A request on c1 with its documents, sent by the requester. Returns its id.
create function pg_temp.sent(c jsonb) returns uuid language plpgsql as $$
declare v uuid := pg_temp.draft('a5', jsonb_build_object('tax_amount', 0) || c);
begin
  perform pg_temp.as('a5', format('select payment_request_attach(%L, %L, ''scan.pdf'', 1000, ''application/pdf'', array(select id from payment_request_documents where request_id = %1$L))', v, pg_temp.upload(v, gen_random_uuid()::text)));
  perform pg_temp.call('a5', 'payment_request_send(%L)', v::text);
  return v;
end $$;
create function pg_temp.decide(u text, r uuid, p_step text, more text default '') returns jsonb language sql as $$
  select pg_temp.call(u, 'payment_request_decide(%L, ''approve'', %L' || more || ')', (select s.id from payment_request_steps s where s.request_id = r and s.step = p_step and s.status = 'waiting')::text, payment_request_step_seen(r, p_step)) $$;
create temp table d as select pg_temp.sent(jsonb_build_object('procurement_id', pg_temp.i('c1'), 'invoice_number', 'B-1')) as one, pg_temp.sent(jsonb_build_object('procurement_id', pg_temp.i('c1'), 'invoice_number', 'B-2')) as two,
  pg_temp.sent('{"invoice_number": "B-3"}') as three;
insert into a select 'decide project', pg_temp.decide('a3', one, 'project') from d;
set local session_replication_role = replica;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values (pg_temp.i('71'), pg_temp.i('0a'), pg_temp.i('c1'), 'Pump', 1, 100);
insert into procurement_invoices (id, org_id, procurement_id, vi_number, status, invoice_date, amount, currency, tax_treatment, tax_amount) values (pg_temp.i('e0'), pg_temp.i('0a'), pg_temp.i('c1'), 'VI-0', 'Received', '2027-01-02', 100, 'IDR', 'inclusive', 0);
set local session_replication_role = origin;
insert into payment_request_match_lines (org_id, request_id, item_id, quantity, rate, recorded_by) select pg_temp.i('0a'), one, pg_temp.i('71'), 1, 100, pg_temp.i('a4') from d;
insert into a select 'checks', pg_temp.call('a4', 'payment_request_detail(%L)', one::text) from d;
select pg_temp.rows_fit(j -> 'match_lines', pg_temp.cols('payment_request_match_lines'), 'an item line of the detail') from a where k = 'checks';
select pg_temp.rows_fit(j -> 'similar_bills', 'kind s, id s, procurement_id s?, number s?, supplier_name s?, invoice_number s?, invoice_date s?, amount n?, currency s?', 'a similar bill of the detail') from a where k = 'checks';
select pg_temp.fits(j -> 'order_comparison', 'approved_total n?, billed_total n, received_value n, this_request n, currency s', 'the order of the detail') from a where k = 'checks';
select is(j #>> '{may,decide_step_id}', (select s.id::text from payment_request_steps s, d where s.request_id = d.one and s.step = 'documents'), 'the detail names the step that the caller may decide') from a where k = 'checks';
insert into a values ('people', pg_temp.call('a1', 'payment_request_step_people_save(''finance'', %L)', array[pg_temp.i('a4')]::text)), ('refresh', pg_temp.call('a1', 'payment_request_refresh_holders()'));
select pg_temp.fits(j, 'step s, user_ids a, stuck_request_ids a', 'the answer of naming people') from a where k = 'people';
select pg_temp.fits(j, 'updated n, stuck_request_ids a', 'the answer of a refresh') from a where k = 'refresh';
insert into a select 'decide documents', pg_temp.decide('a4', one, 'documents') from d;
insert into a select 'decide tax', pg_temp.decide('aa', one, 'tax', ', ''No tax number'', ''pph23'', 2') from d;
insert into a select 'decide finance', pg_temp.decide('a4', one, 'finance') from d;
select pg_temp.fits(j, 'request_id s, status s, bill_id s?, bill_state s?, opened_steps a', 'the answer of: ' || k) from a where k like 'decide %';
select pg_temp.rows_fit(pg_temp.call('a4', 'payment_request_bill_files(%L)', pg_temp.i('c1')::text), 'invoice_id s, request_id s, number s, file_id s, path s, name s, size n, mime s, uploaded_at s', 'a file behind a bill');
select pg_temp.call('a1', 'set_payment_request_settings(p_fast_track_enabled => true)') is not null;
insert into a select 'move', pg_temp.call('a2', 'payment_request_move_route(%L, ''fast_track'', ''Site stops'')', two::text) from d;
select pg_temp.fits(j, 'request_id s, handling s, opened_steps a', 'the answer of a move') from a where k = 'move';
select pg_temp.fits(pg_temp.decide('a2', two, 'fast_track'), 'request_id s, status s, bill_id s?, bill_state s?, opened_steps a', 'the answer of a fast track check') from d;
select pg_temp.rows_fit(pg_temp.call('a4', 'payment_request_fast_track_bills()'), 'invoice_id s, procurement_id s, request_id s, number s, tax_confirmed b, estimated_withheld n?, estimated_withheld_type s?', 'a fast track bill');
select pg_temp.as('a4', format('select payment_request_set_first_payment_tax((select bill_id from payment_requests where id = %L), ''pph23'', 2)', two)) from d;
select pg_temp.fits(pg_temp.call('a4', 'payment_request_link_order(%L, %L)', three::text, pg_temp.i('c1')::text), 'request_id s, procurement_id s, previous_purchase s', 'the answer of linking an order') from d;

-- ── payment lists ──────────────────────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into org_payment_channel_settings (org_id, enabled, enabled_at, updated_by) values (pg_temp.i('0a'), true, now(), pg_temp.i('a1')) on conflict (org_id) do update set enabled = true;
insert into procurement_invoices (id, org_id, procurement_id, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount, payment_request_id)
select pg_temp.i(k), pg_temp.i('0a'), pg_temp.i(p), 'INV-' || k, 'Received', d::date, 100, 'IDR', 'inclusive', 0, case when k = 'e1' then r.waiting end
  from r cross join (values ('e1', 'c1', '2027-01-01'), ('e2', 'c1', '2027-01-02'), ('e3', 'c5', null), ('e4', 'c5', '2027-01-04')) x(k, p, d);
update payment_requests set status = 'approved', bill_id = pg_temp.i('e1'), bill_state = 'done', finance_approver_id = pg_temp.i('aa') where id = (select waiting from r);
update payment_request_steps set status = 'done' where request_id = (select waiting from r);
update procurements set status = 'Vendor Invoiced' where id in (pg_temp.i('c1'), pg_temp.i('c5'));
insert into procurement_receipts (org_id, procurement_id, status) select pg_temp.i('0a'), pg_temp.i(p), 'Complete' from unnest(array['c1', 'c5']) p;
set local session_replication_role = origin;
create temp table l as select (pg_temp.call('a4', 'to_jsonb(payment_list_create(''One''))') #>> '{}') as one, (pg_temp.call('a4', 'to_jsonb(payment_list_create(''Two''))') #>> '{}') as two;
insert into a select 'pick', pg_temp.call('a4', 'payment_list_candidates(%L)', one) from l;
select pg_temp.fits(j, 'rows a, next_cursor o?', 'the picker') from a where k = 'pick';
select pg_temp.rows_fit(j -> 'rows', pg_temp.t('payable') || ', postponed_by s?, on_list_title s?', 'a row of the picker') from a where k = 'pick';
insert into a select 'purchases', pg_temp.call('a4', 'payment_list_add_from_purchases(%L, %L)', one, array[pg_temp.i('c1')]::text) from l;
insert into a select 'again', pg_temp.call('a4', 'payment_list_add_from_purchases(%L, %L)', two, array[pg_temp.i('c1'), pg_temp.i('c5')]::text) from l;
insert into a select 'items', pg_temp.call('a4', 'payment_list_add_items(%L, %L)', two, jsonb_build_array(jsonb_build_object('source_kind', 'bill', 'source_id', pg_temp.i('e1')))::text) from l;
select pg_temp.fits(j, 'added n, purchases n, skipped a', 'the answer of adding purchases') from a where k in ('purchases', 'again');
select pg_temp.rows_fit(j -> 'skipped', 'invoice_id s, procurement_id s, title s, number s?, reason s, list_title s?', 'a skipped bill') from a where k = 'again';
select pg_temp.fits(j, 'added n, skipped a', 'the answer of adding bills') from a where k = 'items';
select pg_temp.rows_fit(j -> 'skipped', 'source_kind s, source_id s, title s, number s?, reason s, list_title s?', 'a skipped bill or claim') from a where k = 'items';
select pg_temp.as('a4', format('select payment_list_set_date(%L, ''2027-02-01'')', x.id)), pg_temp.as('a4', format('select payment_list_move(%L, 2)', x.id)) from payment_list_lines x where x.source_id = pg_temp.i('e1');
insert into a select 'send', pg_temp.call('a4', 'payment_list_send(%L, %L)', one, pg_temp.i('a2')::text) from l;
insert into a select 'send two', pg_temp.call('a4', 'payment_list_send(%L, %L)', two, pg_temp.i('a2')::text) from l;
insert into a select 'recall', pg_temp.call('a4', 'payment_list_recall(%L)', two) from l;
insert into a select 'decide', pg_temp.call('a2', 'payment_list_decide(%L, ''pay'')', x.id::text) from payment_list_lines x where x.source_id = pg_temp.i('e1') and x.active;
insert into a select 'rest', pg_temp.call('a2', 'payment_list_mark_rest_pay(%L)', one) from l;
select pg_temp.fits(j, 'list_id s, status s', 'the answer of: ' || k) from a where k in ('send', 'recall');
select pg_temp.fits(j, 'line_id s, list_id s, status s, undecided n', 'the answer of a decision') from a where k = 'decide';
select pg_temp.fits(j, 'list_id s, status s, marked n', 'the answer of Mark the rest Pay') from a where k = 'rest';
insert into a select 'paid', pg_temp.call('a4', 'payment_list_record_payment(%L, ''2027-01-05'', ''TRX'', 40, %L)', x.id::text, payment_request_bill_open_amount(x.source_id)::text) from payment_list_lines x where x.source_id = pg_temp.i('e1') and x.active;
select pg_temp.fits(j, 'payment_id s?, line_open_amount n, list_status s', 'the answer of a payment') from a where k = 'paid';
insert into a select 'one', pg_temp.call('a4', 'payment_list_detail(%L)', one) from l;
insert into a values ('index', pg_temp.call('a4', 'payment_list_index(null, 1)'));
select pg_temp.fits(j, 'rows a, paused b, next_cursor o?', 'the payment lists') from a where k = 'index';
select pg_temp.fits(j -> 'next_cursor', 'created_at s, id s', 'the cursor of the payment lists') from a where k = 'index';
select pg_temp.rows_fit(pg_temp.call('a4', 'payment_list_index()') -> 'rows', 'id s, title s, planned_date s?, status s, created_at s, sent_at s?, decided_at s?, line_count n, paid_count n, totals a, created_by_name s?, decider_name s?, decider_role s?, sender_name s?', 'a payment list');
select pg_temp.rows_fit(pg_temp.call('a4', 'payment_list_index()') #> '{rows,0,totals}', 'currency s, amount n', 'a total of a payment list');
select pg_temp.fits(j, 'list o, lines a, totals o, events a, decider_choices a, paused b, may o', 'one payment list') from a where k = 'one';
select pg_temp.fits(j -> 'list', pg_temp.cols('payment_lists') || ', created_by_name s?, decider_name s?, decider_role s?, sender_name s?', 'the list of one payment list') from a where k = 'one';
select pg_temp.rows_fit(j -> 'lines', pg_temp.t('payable') || ', id s, position n, planned_date s?, decision s?, comment s?, active b, paid_at s?, reference s?, paid_amount n, pay_refusal s?', 'a line') from a where k = 'one';
select pg_temp.fits(j -> 'totals', 'currencies a, projects a, channels a?', 'the totals') from a where k = 'one';
select pg_temp.rows_fit(j #> '{totals,currencies}', 'currency s, amount n, paid n', 'a total of a currency') from a where k = 'one';
select pg_temp.rows_fit(j #> '{totals,projects}', 'currency s, amount n, project_id s?, project_name s?', 'a total of a project') from a where k = 'one';
select pg_temp.rows_fit(j #> '{totals,channels}', 'currency s, amount n, payment_channel_id s?, payment_channel_name s?', 'a total of a channel') from a where k = 'one';
select pg_temp.rows_fit(j -> 'events', pg_temp.cols('payment_list_events') || ', actor_name s?', 'an event of a list') from a where k = 'one';
select pg_temp.fits(j -> 'may', 'edit b, send b, recall b, decide b, pay b, remove_line b', 'what the caller may do with a list') from a where k = 'one';
select pg_temp.rows_fit(pg_temp.call('a4', 'payment_list_detail(%L)', two) -> 'decider_choices', pg_temp.t('name'), 'a person who may decide') from l;
select is(pg_temp.call('a4', 'payment_request_detail(%L)', waiting::text) ->> 'paid_amount', '40.00', 'the detail shows what was paid') from r;
select is(pg_temp.call('a4', 'payment_requests_list(''{"search": "A-1"}'')') #>> '{rows,0,payment_state}', 'part_paid', 'the list shows a part payment');

-- ── references, export and counts ──────────────────────────────────────────────────────────────────
insert into a select f, pg_temp.call('a4', 'accounting_reference_import_' || f || '(%L)', '[{"n": 2, "request_number": "x", "accounting_reference": "GL"}]') from unnest(array['preview', 'save']) f;
select pg_temp.rows_fit(j, pg_temp.t('reference row'), 'a reference of an import: ' || k) from a where k in ('preview', 'save');
insert into a values ('export', pg_temp.call('a4', 'payment_export_rows(''2026-01-01'', ''2099-01-01'')')), ('counts', pg_temp.call('a4', 'payment_request_kr_counts(''2027-01-15'')'));
select pg_temp.fits(j, 'rows a, next_cursor o?', 'the export') from a where k = 'export';
select pg_temp.rows_fit(j -> 'rows', pg_temp.t('export'), 'a row of the export') from a where k = 'export';
select is((select string_agg(distinct e ->> 'entity', ' ') from jsonb_array_elements(j -> 'rows') e), 'bill payment request', 'the export was compared for each kind of record') from a where k = 'export';
set local session_replication_role = replica;
insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency, recorded_by_id) values (pg_temp.i('0a'), pg_temp.i('c5'), pg_temp.i('e4'), 'Paid', '2027-01-06', 5, 'IDR', pg_temp.i('a4'));
insert into procurement_invoices (org_id, procurement_id, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount)
select pg_temp.i('0a'), pg_temp.i('c5'), 'MANY-' || n, 'Received', '2030-01-01', 1, 'IDR', 'inclusive', 0 from generate_series(1, 1001) n;
set local session_replication_role = origin;
select pg_temp.fits(pg_temp.call('a4', 'payment_export_rows(''2030-01-01'', ''2030-01-01'')') -> 'next_cursor', 'date s, entity s, id s', 'the cursor of the export');
select pg_temp.fits(pg_temp.call('a4', 'payment_list_candidates(%L, ''many-'')', one) -> 'next_cursor', 'invoice_date s?, id s', 'the cursor of the picker') from l;
select pg_temp.fits(j, 'month s, from_request n, direct n, paid_without_document n, direct_payments a', 'the counts of a month') from a where k = 'counts';
select pg_temp.rows_fit(pg_temp.call('a4', 'payment_request_kr_counts(''2027-01-15'')') -> 'direct_payments', 'payment_id s, procurement_id s, recorded_by s?, job_role s?, paid_on s, amount n, currency s', 'a direct payment');

-- ── history import ─────────────────────────────────────────────────────────────────────────────────
create temp table f as select jsonb_build_array(
  '{"n": 2, "source_row_id": "H-1", "request_number": "OLD-1", "status": "Paid", "requested_on": "2026-03-02", "requester_name": "Person", "approver_names": ["One"], "supplier_name": "Supplier Alpha", "amount": "10", "currency": "IDR", "description": "Old",
    "document_links": ["https://files.example.test/a.pdf"]}'::jsonb, '{"n": 3, "source_row_id": "H-2"}'::jsonb) as rows;
insert into a select 'history preview', pg_temp.call('a1', 'payment_request_import_preview(%L)', rows::text) from f;
insert into a select 'history save', pg_temp.call('a1', 'payment_request_import_save(%L, %L)', rows::text, pg_temp.i('77')::text) from f;
update payment_request_import_links set state = 'not_reached', reason = 'timeout', checked_at = now();
insert into a values ('history result', pg_temp.call('a1', 'payment_request_import_result(%L)', pg_temp.i('77')::text));
select pg_temp.rows_fit(j, pg_temp.t('history row'), 'a row of the history preview') from a where k = 'history preview';
select pg_temp.fits(j, 'batch_id s, rows a', 'the history save') from a where k = 'history save';
select pg_temp.rows_fit(j -> 'rows', pg_temp.t('history row'), 'a row of the history save') from a where k = 'history save';
select pg_temp.fits(j, 'batch_id s, created_at s, created_by_name s?, rows a, links a, totals a', 'the history result') from a where k = 'history result';
select pg_temp.rows_fit(j -> 'rows', 'n n, source_row_id s?, outcome s, reason s?, request_id s?', 'a row of the history result') from a where k = 'history result';
select pg_temp.rows_fit(j -> 'links', 'request_id s, number s, url s, reason s', 'a link of the history result') from a where k = 'history result';
select pg_temp.rows_fit(j -> 'totals', 'project_code s?, currency s?, source_amount n, stored_amount n', 'a total of the history result') from a where k = 'history result';
select pg_temp.rows_fit(jsonb_agg(imported_people), 'approver_names a, decided_on s?, paid_on s?', 'the people of an imported request') from payment_requests where imported_people is not null;

-- ── a connected system ─────────────────────────────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('0a'), 'erpnext', 'procurement');
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, config) values (pg_temp.i('0a'), 'erpnext', 'https://erp.example.com', 'test', '{"company": "Demo Company"}');
update organizations set input_vat_account = 'Input VAT - DC', pph23_payable_account = 'PPh 23 - DC', pph4_2_payable_account = 'PPh 4(2) - DC' where id = pg_temp.i('0a');
update payment_requests set status = 'approved', bill_state = 'to_push', finance_approver_id = pg_temp.i('a4') where id = (select three from d);
set local session_replication_role = origin;
select operator_set_payment_request_erp_ready('erpnext', true);
select pg_temp.fits(pg_temp.call('a4', 'payment_request_erp_bill_facts(%L)', three::text), 'request_id s, procurement_id s, amount n, tax_treatment s, tax_amount n, withheld_type s?, withheld_amount n, invoice_number s?, invoice_date s?, currency s, description s, expense_account s?', 'the facts of a bill for a connected system') from d;

-- ── event kinds ────────────────────────────────────────────────────────────────────────────────────
-- The kinds of REQUEST_EVENT_KINDS and LIST_EVENT_KINDS. The source of each function is read, so a kind that this file does not reach is found too.
create temp table written as
  select case when p.prosrc ~ 'payment_list_log\(|payment_list_events' then 'list' else 'request' end as part, p.proname, m[1] as kind
    from pg_proc p cross join lateral regexp_matches(p.prosrc, $re$(?:payment_(?:request|list)_log\([^']*|insert into public\.payment_(?:request|list)_events[^']*(?:select|values)[^']*)'([a-z_]+)'$re$, 'g') m
   where p.pronamespace = 'public'::regnamespace and p.proname like any (array['payment\_%', 'set\_payment\_%']) and p.proname not in ('payment_request_log', 'payment_list_log')
  union select 'request', 'event', kind from payment_request_events union select 'list', 'event', kind from payment_list_events;
select is((select string_agg(distinct proname || ' ' || kind, ', ') from written where part = 'request' and kind <> all (array['created', 'sent', 'sent_again', 'file_added', 'file_replaced', 'file_unlinked', 'match_lines_recorded', 'step_approved',
  'step_returned', 'step_skipped', 'approved', 'bill_created', 'bill_linked', 'rejected', 'cancelled', 'holders_changed', 'taken_over', 'order_linked', 'route_changed', 'tax_chosen', 'direct_bill_recorded', 'paid', 'imported', 'bill_sent', 'bill_sent_again'])), null, 'each event of a request has a kind of the contract');
select is((select string_agg(distinct proname || ' ' || kind, ', ') from written where part = 'list' and kind <> all (array['created', 'line_added', 'line_removed', 'line_moved', 'date_set', 'sent', 'recalled', 'line_decided', 'decided', 'line_paid',
  'done', 'cancelled', 'line_dated', 'rest_moved', 'rest_marked_pay'])), null, 'each event of a payment list has a kind of the contract');
select ok((select count(distinct kind) from written where part = 'request') >= 8 and (select count(distinct kind) from written where part = 'list') >= 9, 'the kinds were found');

select * from finish();
rollback;
