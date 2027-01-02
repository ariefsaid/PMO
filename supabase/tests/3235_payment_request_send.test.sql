-- 3235_payment_request_send.test.sql. Migration under test: 3235_payment_request_send.sql.
-- A member saves, sends, follows and cancels a payment request, and every wrong person is refused (REQ-03 to REQ-10, REQ-21 read, REQ-34, REQ-35,
-- INV-1, INV-6, INV-7, and the purchase state rule for every caller).
-- MUTATION NOTES: each tag in 3235 was broken once, and a named assertion of this file went red.
--   mut:list_search / list_paid / detail_purchase ... 'the list is filtered by search', 'the list shows a part payment', 'the detail names its purchase' (3269)
--   mut:skip_approved ........ 'received: an unapproved purchase skips nothing' (3241)
--   mut:save_lines ........... 'and loses them on another order'
--   mut:list_total ... 'the total of the list with the amounts ...'
--   mut:list_prices / detail_prices / detail_event_prices ... 'a reader who may not see prices gets null for each amount in the list, the detail and its events'
--   mut:context_prices ....... 'a person who may not see prices gets no billed_total'
--   mut:save_returned ........ 'a returned request is not saved ...', each with the refusal of the send
--   mut:document_leaves ...... 'an empty document that the amount no longer asks for leaves the request'
--   mut:document_with_file ... 'a document that holds a file stays'
--   mut:pr_returned_asked .... 'a returned approval is asked again and not skipped' (3241)
--   mut:rank / list_rank / list_cursor ... 'urgent first, fast track next, then the rest, each from the oldest', 'no row is left out ...'
--   mut:stuck_notice ......... 'the Admins are told, although the send is refused'
--   mut:send_erp_account ..... 'a category without a push account of the organisation is refused'
--   mut:erp_account_push ..... 'a category without a push account of the organisation is refused'
--   mut:send_erp_request ..... 'its purchase waits for approval with a number, and the connected system keeps its own purchase requests'
-- mut:save_retry and mut:live_bill have a second guard behind them: the unique client id, and the ERP cancel date that a void always sets.
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3232_payment_request_fixture.inc
create temp table m (k text primary key, v text);
create function pg_temp.g(p_k text) returns text language sql as $$ select v from m where k = p_k $$;
create function pg_temp.keep(p_k text, p_v text) returns text language sql as $$ insert into m values (p_k, p_v) on conflict (k) do update set v = excluded.v returning v $$;
create function pg_temp.on(c text, changes jsonb default '{}', u text default 'a5') returns uuid language sql as $$ select pg_temp.draft(u, jsonb_build_object('procurement_id', pg_temp.i(c)) || changes) $$;
-- The whole answer of a send, or its refusal.
create function pg_temp.answer(u text, r uuid) returns jsonb language plpgsql as $$ declare v text := pg_temp.as(u, format('select payment_request_send(%L)', r)); begin return v::jsonb; exception when others then return to_jsonb(v); end $$;
create function pg_temp.save(u text, r uuid, changes jsonb) returns text language sql as $$ select pg_temp.as(u, format('select payment_request_save_draft(%L, %L)->>''status''', changes, r)) $$;

-- ── who may call ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.keep('r0', pg_temp.draft('a5')::text);
create temp table call (f text primary key, q text, write boolean);
insert into call values
  ('payment_request_save_draft', 'select payment_request_save_draft(''{}'')->>''status''', true),
  ('payment_request_attach', format('select payment_request_attach(%L, ''x'', ''x'', 1, ''x'')::text', pg_temp.g('r0')), true),
  ('payment_request_detach_from_document', format('select ''x'' from payment_request_detach_from_document(%L, %L)', pg_temp.i('f1'), pg_temp.i('f1')), true),
  ('payment_request_send', format('select payment_request_send(%L)->>''number''', pg_temp.g('r0')), true),
  ('payment_request_cancel', format('select payment_request_cancel(%L)->>''status''', pg_temp.g('r0')), false),
  ('payment_requests_list', 'select (payment_requests_list() is not null)::text', false),
  ('payment_request_detail', format('select payment_request_detail(%L)->>''paused''', pg_temp.g('r0')), false),
  ('payment_request_context', 'select payment_request_context()->>''paused''', false);
select is(pg_temp.as(p.k, c.q), '42501 ' || case when p.job = 'field_user' then 'LIGHT_ACCOUNT:' else 'your' end, c.f || ' refuses: ' || p.name)
  from call c cross join who p where p.status <> 'active' or p.job = 'field_user' order by c.f, p.k;
insert into org_features (org_id, feature_key, enabled) values (pg_temp.i('0a'), 'procurement', false) on conflict (org_id, feature_key) do update set enabled = false;
select is(pg_temp.as('a5', c.q), 'P0001 feature_off', c.f || ' needs the purchasing feature') from call c order by c.f;
update org_features set enabled = true where org_id = pg_temp.i('0a');
update organizations set payment_requests_enabled = false where id = pg_temp.i('0a');
select is(pg_temp.as('a5', c.q), 'P0001 PR_OFF:', c.f || ' is refused while the switch is off') from call c where c.write order by c.f;
select is(pg_temp.as('a5', 'select payment_requests_list()->>''paused'''), 'true', 'the list answers while the switch is off, and says so');
select is(pg_temp.as('a5', format('select payment_request_detail(%L)->>''paused''', pg_temp.g('r0'))), 'true', 'a request stays readable while the switch is off');
select is(pg_temp.as('a5', format('select payment_request_detail(%L)->''may''->>''edit''', pg_temp.g('r0'))), 'false', 'nobody edits while the switch is off');
update organizations set payment_requests_enabled = true where id = pg_temp.i('0a');
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('0a'), 'erpnext', 'procurement');
select is(pg_temp.as('a5', c.q), 'P0001 PR_ERP_OWNED:', c.f || ' is refused while an ERP kind is not released') from call c where c.write order by c.f;
delete from external_domain_ownership where org_id = pg_temp.i('0a');
-- Only the requester changes a request. Everybody else gets the answer of a missing id, readers too.
select is(pg_temp.as(p.k, q), 'P0002 payment', format('only the requester: %s by %s', left(q, 34), p.name)) from who p
  cross join unnest(array[format('select payment_request_save_draft(''{"amount": 1}'', %L)->>''id''', pg_temp.g('r0')), format('select payment_request_send(%L)->>''number''', pg_temp.g('r0')),
    format('select payment_request_attach(%L, ''x'', ''x'', 1, ''x'')::text', pg_temp.g('r0'))]) q
 where p.status = 'active' and p.job is distinct from 'field_user' and p.k <> 'a5' order by q, p.k;

-- ── save a draft (REQ-03) ──────────────────────────────────────────────────────────────────────────
select is(pg_temp.as(p.k, 'select payment_request_save_draft(''{"amount": 5}'')->>''status'''), 'draft', 'a draft may be incomplete, saved by: ' || p.name)
  from who p where p.status = 'active' and p.job is distinct from 'field_user' order by p.k;
select is(pg_temp.as('a5', 'select payment_request_save_draft(''{"amount": 5, "status": "approved"}'')->>''status'''), '22023 unknown', 'a fact that the requester does not own cannot be saved');
select is(pg_temp.as('a5', 'select payment_request_save_draft(''[1]'')->>''status'''), '22023 unknown', 'the facts are an object');
select pg_temp.keep('c', pg_temp.as('a5', format('select payment_request_save_draft(''{"amount": 5}'', null, %L)->>''id''', pg_temp.i('77'))));
select is(pg_temp.as('a5', format('select payment_request_save_draft(''{"amount": 6}'', null, %L)->>''id''', pg_temp.i('77'))), pg_temp.g('c'), 'the same save again answers the same draft');
select is(pg_temp.as('a5', format('select payment_request_save_draft(%L, null, %L)->>''id''', jsonb_build_object('supplier_id', pg_temp.i('d3')), pg_temp.i('77'))), pg_temp.g('c'), 'and it does so before it looks at the facts');
select is(pg_temp.as('a6', format('select payment_request_save_draft(''{"amount": 6}'', null, %L)->>''id''', pg_temp.i('77'))), 'P0002 payment', 'the client id of another person answers as not found');
-- The client id belongs to the person who used it first. A retry by anybody else returns nothing and changes nothing.
select pg_temp.keep('c0', (select to_jsonb(x)::text from payment_requests x where x.id = pg_temp.g('c')::uuid));
select is(pg_temp.as(p.k, format('select payment_request_save_draft(''{"amount": 6, "description": "Mine"}'', null, %L)->>''id''', pg_temp.i('77'))), 'P0002 payment', 'the same client id is refused for: ' || p.name)
  from who p where p.status = 'active' and p.org = '0a' and p.job is distinct from 'field_user' and p.k <> 'a5' order by p.k;
select is((select to_jsonb(x)::text from payment_requests x where x.id = pg_temp.g('c')::uuid), pg_temp.g('c0'), 'and the draft of the first person did not change');
select is((select count(*)::int from payment_requests x where x.client_request_id = pg_temp.i('77')), 1, 'and no second draft exists');
select is(pg_temp.fact(pg_temp.g('c')::uuid, 'currency'), 'IDR', 'a draft starts with the currency of the organisation');
select is(pg_temp.as('a5', format('select payment_request_save_draft(%L)->>''id''', jsonb_build_object(k, pg_temp.i(x)))), 'P0002 ' || w, 'a record of the other organisation is not found: ' || k)
  from (values ('project_id', '82', 'supplier,'), ('supplier_id', 'd3', 'supplier,'), ('procurement_id', 'c4', 'purchase')) v(k, x, w);
select pg_temp.keep('on1', pg_temp.on('c1', jsonb_build_object('supplier_id', pg_temp.i('d2'), 'project_id', null))::text);
select is(pg_temp.fact(pg_temp.g('on1')::uuid, 'supplier_id'), pg_temp.i('d1')::text, 'the supplier comes from the purchase');
select is(pg_temp.fact(pg_temp.g('on1')::uuid, 'project_id'), pg_temp.i('81')::text, 'the project comes from the purchase');
select is(pg_temp.as('a5', format('select payment_request_save_draft(%L)->>''id''', jsonb_build_object('procurement_id', pg_temp.i('c7'), 'currency', 'IDR'))), '23514 PR_CURRENCY:', 'another currency than the purchase is refused');
select is(pg_temp.fact(pg_temp.as('a5', format('select payment_request_save_draft(%L)->>''id''', jsonb_build_object('procurement_id', pg_temp.i('c7'))))::uuid, 'currency'), 'USD', 'the currency comes from the purchase');
select is(pg_temp.as('ab', format('select payment_request_save_draft(%L)->>''id''', jsonb_build_object('procurement_id', pg_temp.i('c5')))), 'P0002 purchase', 'a purchase that the person does not read is not found');
-- The payment channel follows the switch of the organisation.
insert into org_payment_channels (id, org_id, name) values (pg_temp.i('e1'), pg_temp.i('0a'), 'PRQ bank'), (pg_temp.i('e2'), pg_temp.i('0b'), 'PRQ bank');
insert into org_payment_channel_settings (org_id, enabled) values (pg_temp.i('0a'), false) on conflict (org_id) do update set enabled = false;
select is(pg_temp.fact(pg_temp.draft('a5', jsonb_build_object('payment_channel_id', pg_temp.i('e1'))), 'payment_channel_id'), null, 'no channel is stored while channels are off');
select is(pg_temp.as('a5', 'select payment_request_context()->>''channels'''), null, 'the form gets no channels while channels are off');
update org_payment_channel_settings set enabled = true where org_id = pg_temp.i('0a');
select is(pg_temp.fact(pg_temp.draft('a5', jsonb_build_object('payment_channel_id', pg_temp.i('e1'))), 'payment_channel_id'), pg_temp.i('e1')::text, 'the channel is stored while channels are on');
select is(pg_temp.as('a5', format('select payment_request_save_draft(%L)->>''id''', jsonb_build_object('payment_channel_id', pg_temp.i('e2')))), 'P0002 supplier,', 'a channel of the other organisation is not found');

-- ── required documents and files (REQ-02, REQ-06, REQ-07) ──────────────────────────────────────────
insert into payment_required_documents (id, org_id, kind, name, min_amount, sort) values (pg_temp.i('f1'), pg_temp.i('0a'), 'service', 'Supplier invoice', null, 1),
  (pg_temp.i('f2'), pg_temp.i('0a'), 'service', 'Tax invoice', null, 2), (pg_temp.i('f3'), pg_temp.i('0a'), 'service', 'Hand-over record', 500, 3), (pg_temp.i('f4'), pg_temp.i('0b'), 'service', 'Of the other organisation', null, 1);
create function pg_temp.docs(r uuid) returns text language sql as $$ select string_agg(name, ', ' order by sort) from payment_request_documents where request_id = r $$;
create function pg_temp.doc(r uuid, n text) returns uuid language sql as $$ select id from payment_request_documents where request_id = r and name = n $$;
create function pg_temp.attach(r uuid, f text, docs uuid[] default '{}', replaces uuid default null, u text default 'a5') returns text language sql as $$
  select pg_temp.as(u, format('select payment_request_attach(%L, %L, ''scan.pdf'', 1, ''application/pdf'', %L, %L)::text', r, pg_temp.i('0a') || '/' || r || '/' || f || '/scan.pdf', docs, replaces)) $$;
create function pg_temp.live(r uuid) returns text language sql as $$
  select coalesce(string_agg(d.name || ': ' || split_part(f.path, '/', 3), ', ' order by d.sort), '') from payment_request_documents d join payment_request_document_files l on l.document_id = d.id and l.unlinked_at is null
    join payment_request_files f on f.id = l.file_id where d.request_id = r $$;
select pg_temp.keep('d', pg_temp.draft('a5', '{"doc_kind": "service", "amount": 499.99}')::text);
select is(pg_temp.docs(pg_temp.g('d')::uuid), 'Supplier invoice, Tax invoice', 'below the amount the document is not required');
select pg_temp.save('a5', pg_temp.g('d')::uuid, '{"amount": 500}');
select is(pg_temp.docs(pg_temp.g('d')::uuid), 'Supplier invoice, Tax invoice, Hand-over record', 'from the amount the document is required');
select pg_temp.save('a5', pg_temp.g('d')::uuid, '{"amount": 100}');
select is(pg_temp.docs(pg_temp.g('d')::uuid), 'Supplier invoice, Tax invoice', 'a draft follows the amount down too');
select is(pg_temp.send('a5', pg_temp.g('d')::uuid), '23514 PR_MISSING_DOCUMENT:', 'a send without a required document is refused');
select is(pg_temp.detail('a5', format('select payment_request_send(%L)', pg_temp.g('d'))), '{"document": "Supplier invoice"}', 'the refusal names the document');
select is(pg_temp.attach(pg_temp.g('d')::uuid, 'f0'), '23514 PR_FILE_PATH:', 'a file that was not uploaded is refused');
select pg_temp.upload(pg_temp.g('r0')::uuid, 'f0');
select is(pg_temp.as('a5', format('select payment_request_attach(%L, %L, ''a'', 1, ''b'')::text', pg_temp.g('d'), pg_temp.i('0a') || '/' || pg_temp.g('r0') || '/f0/scan.pdf')), '23514 PR_FILE_PATH:', 'a file of another request is refused');
select pg_temp.upload(pg_temp.g('d')::uuid, 'big', 10485761); select is(pg_temp.attach(pg_temp.g('d')::uuid, 'big'), '23514 PR_FILE_SIZE:', 'a file above the limit is refused, whatever the client says');
select pg_temp.upload(pg_temp.g('d')::uuid, 'one');
select pg_temp.keep('docs', array[pg_temp.doc(pg_temp.g('d')::uuid, 'Supplier invoice'), pg_temp.doc(pg_temp.g('d')::uuid, 'Tax invoice')]::text);
select pg_temp.keep('other', pg_temp.draft('a5', '{"doc_kind": "service"}')::text);
select is(pg_temp.attach(pg_temp.g('d')::uuid, 'one', array[pg_temp.doc(pg_temp.g('other')::uuid, 'Tax invoice')]), 'P0002 document', 'a document of another request is not found');
select pg_temp.keep('one', pg_temp.attach(pg_temp.g('d')::uuid, 'one', pg_temp.g('docs')::uuid[]));
select is(pg_temp.live(pg_temp.g('d')::uuid), 'Supplier invoice: one, Tax invoice: one', 'one file serves two documents');
select is((select size::text from payment_request_files where id = pg_temp.g('one')::uuid), '1000', 'the size comes from the stored object');
select pg_temp.upload(pg_temp.g('d')::uuid, 'two');
select pg_temp.keep('two', pg_temp.attach(pg_temp.g('d')::uuid, 'two', (pg_temp.g('docs')::uuid[])[2:2], pg_temp.g('one')::uuid));
select is(pg_temp.live(pg_temp.g('d')::uuid), 'Supplier invoice: one, Tax invoice: two', 'the file is replaced in the named document and stays in the other');
select is((select replaces_file_id::text from payment_request_files where id = pg_temp.g('two')::uuid), pg_temp.g('one'), 'the new file names the one it replaced, and the old one stays');
select is(pg_temp.attach(pg_temp.g('d')::uuid, 'two'), pg_temp.g('two'), 'the same file again answers the same record');
select is(pg_temp.as(p.k, format('select ''x'' from payment_request_detach_from_document(%L, %L)', (pg_temp.g('docs')::uuid[])[2], pg_temp.g('two'))), case when p.k = 'a5' then 'x' else 'P0002 payment' end,
  'a link ends by the requester only: ' || p.name) from who p where p.status = 'active' and p.job is distinct from 'field_user' order by p.k = 'a5', p.k;
select is(pg_temp.as('a5', format('select ''x'' from payment_request_detach_from_document(%L, %L)', (pg_temp.g('docs')::uuid[])[2], pg_temp.g('two'))), 'P0002 file', 'a link that ended is not found');
select is(pg_temp.detail('a5', format('select payment_request_send(%L)', pg_temp.g('d'))), '{"document": "Tax invoice"}', 'a document whose link ended is missing again');
select pg_temp.attach(pg_temp.g('d')::uuid, 'two', (pg_temp.g('docs')::uuid[])[2:2]);
select matches(pg_temp.send('a5', pg_temp.g('d')::uuid), '^[0-9]{4}$', 'with every document the request goes out');
select is(pg_temp.attach(pg_temp.g('d')::uuid, 'two'), '23514 PR_BAD_STATE:', 'no file is added to a request that waits');
-- After the send the documents are fixed. A higher amount adds the one it asks for.
update payment_required_documents set archived_at = now() where id = pg_temp.i('f2');
insert into payment_required_documents (org_id, kind, name, sort) values (pg_temp.i('0a'), 'service', 'Added later', 9);
select pg_temp.returned(pg_temp.g('d')::uuid);
select is(pg_temp.save('a5', pg_temp.g('d')::uuid, '{"amount": 110}'), 'returned', 'the requester changes a returned request');
select is(pg_temp.docs(pg_temp.g('d')::uuid), 'Supplier invoice, Tax invoice', 'the documents of a sent request do not follow the settings');
select pg_temp.save('a5', pg_temp.g('d')::uuid, '{"amount": 600}');
select is(pg_temp.docs(pg_temp.g('d')::uuid), 'Supplier invoice, Tax invoice, Hand-over record', 'a higher amount adds the document it asks for');
select pg_temp.save('a5', pg_temp.g('d')::uuid, '{"amount": 110}');
select is(pg_temp.docs(pg_temp.g('d')::uuid), 'Supplier invoice, Tax invoice', 'an empty document that the amount no longer asks for leaves the request');
select pg_temp.save('a5', pg_temp.g('d')::uuid, '{"amount": 600}');
select pg_temp.upload(pg_temp.g('d')::uuid, 'three');
select pg_temp.keep('three', pg_temp.attach(pg_temp.g('d')::uuid, 'three', array[pg_temp.doc(pg_temp.g('d')::uuid, 'Hand-over record')]));
select pg_temp.save('a5', pg_temp.g('d')::uuid, '{"amount": 110}');
select is(pg_temp.live(pg_temp.g('d')::uuid), 'Supplier invoice: one, Tax invoice: two, Hand-over record: three', 'a document that holds a file stays');
select pg_temp.as('a5', format('select ''x'' from payment_request_detach_from_document(%L, %L)', pg_temp.doc(pg_temp.g('d')::uuid, 'Hand-over record'), pg_temp.g('three')));
select pg_temp.as('a5', format('select ''x'' from payment_request_detach_from_document(%L, %L)', pg_temp.doc(pg_temp.g('d')::uuid, 'Tax invoice'), pg_temp.g('two')));
select pg_temp.save('a5', pg_temp.g('d')::uuid, '{"amount": 110}');
select is(pg_temp.docs(pg_temp.g('d')::uuid), 'Supplier invoice, Tax invoice', 'it leaves once it is empty, and an empty document without a minimum amount stays');

-- ── send: the facts (REQ-04, REQ-05, REQ-08) ───────────────────────────────────────────────────────
create temp table bad (why text primary key, changes jsonb, code text, det jsonb);
insert into bad values
  ('without a kind', '{"doc_kind": null}', 'PR_INCOMPLETE:', '{"field": "doc_kind"}'), ('without an amount', '{"amount": null}', 'PR_INCOMPLETE:', '{"field": "amount"}'),
  ('without a tax treatment', '{"tax_treatment": null}', 'PR_INCOMPLETE:', '{"field": "tax_treatment"}'), ('with tax as high as the amount', '{"tax_amount": 100}', 'PR_INCOMPLETE:', '{"field": "tax_amount"}'),
  ('with an amount that is all tax', '{"amount": 0.01, "tax_amount": 0.01}', 'PR_INCOMPLETE:', '{"field": "tax_amount"}'), ('with more tax in the amount than a rate of 100 percent gives', '{"tax_amount": 50.01}', 'PR_INCOMPLETE:', '{"field": "tax_amount"}'), ('with more tax on top than a rate of 100 percent gives', '{"tax_treatment": "exclusive", "tax_amount": 100.01}', 'PR_INCOMPLETE:', '{"field": "tax_amount"}'),
  ('without a description', '{"description": "  "}', 'PR_INCOMPLETE:', '{"field": "description"}'),
  ('without a number and without the kind of paper', '{"invoice_number": " "}', 'PR_INCOMPLETE:', '{"field": "no_number_kind"}'),
  ('without a number and without a date', '{"invoice_number": null, "no_number_kind": "receipt", "invoice_date": null}', 'PR_INCOMPLETE:', '{"field": "invoice_date"}'),
  ('without a supplier', '{"supplier_id": null}', 'PR_NEEDS_SUPPLIER:', null), ('urgent without a reason', '{"handling": "urgent"}', 'PR_REASON_REQUIRED:', null),
  ('fast track while it is off', '{"handling": "fast_track", "handling_reason": "Now"}', 'PR_FAST_OFF:', null);
select is(pg_temp.send('a5', pg_temp.draft('a5', b.changes)), '23514 ' || b.code, 'a send is refused ' || b.why) from bad b order by b.why;
select is(pg_temp.detail('a5', format('select payment_request_send(%L)', pg_temp.draft('a5', b.changes))), b.det, 'the refusal names the field: ' || b.why) from bad b where b.det is not null order by b.why;
select matches(pg_temp.send('a5', pg_temp.draft('a5', b.c)), '^[0-9]{4}$', 'a send is accepted ' || b.why) from (values
  ('without a number but with the kind of paper and its date', '{"invoice_number": null, "no_number_kind": "receipt"}'::jsonb), ('with a supplier that has no record yet', '{"supplier_id": null, "new_supplier_name": "Supplier New"}'),
  ('with tax on top of the amount', '{"tax_treatment": "exclusive", "tax_amount": 100}'), ('with half of the amount as tax', '{"tax_amount": 50}'), ('urgent with a reason', '{"handling": "urgent", "handling_reason": "The site stands still", "description": "Urgent pump"}')) b(why, c);
update payment_request_settings set fast_track_enabled = true where org_id = pg_temp.i('0a');
select pg_temp.keep('fast', pg_temp.draft('a5', '{"handling": "fast_track", "handling_reason": "Now"}')::text);
select matches(pg_temp.send('a5', pg_temp.g('fast')::uuid), '^[0-9]{4}$', 'the fast track is accepted while it is on');
select is((select string_agg(step || ' ' || status || ' ' || array_to_string(array(select right(h::text, 2) from unnest(holder_ids) h order by 1), ','), '; ') from payment_request_steps where request_id = pg_temp.g('fast')::uuid),
  'fast_track waiting a2,a4,aa', 'the fast track waits for one active Finance or Executive member');

-- ── send: the purchase (REQ-09, INV-6, purchase state rule) ────────────────────────────────────────
select pg_temp.keep('none', pg_temp.draft('a5', '{"description": "A crane", "amount": 750, "budget_category": "Labor"}')::text);
select pg_temp.keep('n', pg_temp.send('a5', pg_temp.g('none')::uuid));
select is((select string_agg(title || ' ' || status || ' ' || total_value || ' ' || right(requested_by_id::text, 2) || ' ' || right(vendor_id::text, 2) || ' ' || coalesce(approved_by_id::text, 'not approved'), '; ') from procurements where title = 'A crane'),
  'A crane Requested 750.00 a5 d1 not approved', 'a request without a purchase makes one purchase, and it waits for approval');
select is(pg_temp.fact(pg_temp.g('none')::uuid, 'purchase_made_by_request') || (pg_temp.fact(pg_temp.g('none')::uuid, 'procurement_id') = (select id::text from procurements where title = 'A crane')), 'truetrue', 'the request knows that it made it');
select is(pg_temp.as('a5', format('select (payment_request_detail(%L)->''holders'')::jsonb @> ''[{"step": "project", "holders": [{"name": "Manager of the project"}]}]''', pg_temp.g('none'))), 'true', 'the request names its approver');
select is(pg_temp.save('a5', pg_temp.g('none')::uuid, '{"amount": 1}'), '23514 PR_BAD_STATE:', 'a request that waits cannot be changed');
select is(pg_temp.send('a5', pg_temp.g('none')::uuid), '23514 PR_BAD_STATE:', 'a request that waits cannot be sent again');
-- A failure after the purchase was made leaves nothing.
create function pg_temp.fail() returns trigger language plpgsql as $$ begin raise exception 'stop' using errcode = 'P0001'; end $$;
create trigger prq_fail before insert on payment_request_steps for each row execute function pg_temp.fail();
select pg_temp.keep('next', (select next_number::text from payment_request_settings where org_id = pg_temp.i('0a')));
select pg_temp.keep('half', pg_temp.draft('a5', '{"description": "Half a crane"}')::text);
select is(pg_temp.send('a5', pg_temp.g('half')::uuid), 'P0001 stop', 'a failure in the middle of a send is an error');
drop trigger prq_fail on payment_request_steps;
select is((select count(*)::int from procurements where title = 'Half a crane'), 0, 'it leaves no purchase');
select is((select next_number::text from payment_request_settings where org_id = pg_temp.i('0a')) || pg_temp.fact(pg_temp.g('half')::uuid, 'status'), pg_temp.g('next') || 'draft', 'it leaves no number and the draft stays a draft');
-- The purchase that a request made has no supplier while the supplier has no record. It takes the supplier of the request at the next send.
select pg_temp.keep('ns', pg_temp.draft('a5', '{"supplier_id": null, "new_supplier_name": "Supplier New", "description": "A tower"}')::text);
select pg_temp.send('a5', pg_temp.g('ns')::uuid);
select is((select pg_temp.as('a3', format('select payment_request_decide(%L, ''approve'', %L)->>''status''', s.id, payment_request_step_seen(s.request_id, 'project'))) from payment_request_steps s where s.request_id = pg_temp.g('ns')::uuid), 'waiting', 'a purchase without a supplier is approved');
select pg_temp.returned(pg_temp.g('ns')::uuid);
select pg_temp.save('a5', pg_temp.g('ns')::uuid, jsonb_build_object('supplier_id', pg_temp.i('d1'), 'new_supplier_name', null));
select matches(pg_temp.send('a5', pg_temp.g('ns')::uuid), '^[0-9]{4}$', 'the request goes out again with the supplier');
select is((select string_agg(right(vendor_id::text, 2) || ' ' || status, '; ') from procurements where title = 'A tower'), 'd1 Approved', 'and its approved purchase has the supplier of the request');
-- The state of an existing purchase, for every caller.
select is(pg_temp.send('a5', pg_temp.on(c)), w, 'a send on ' || why) from (values ('c2', '23514 PR_GATE: awaiting_approval', 'a purchase that waits for approval'), ('c9', '23514 PR_GATE: purchase_closed', 'a rejected purchase'),
  ('c8', '23514 PR_GATE: awaiting_approval', 'an order without a recorded approval')) v(c, w, why);
create function pg_temp.try(u text, c text) returns text language plpgsql as $$
declare v text := pg_temp.as(u, format('select payment_request_save_draft(%L)->>''id''', jsonb_build_object('doc_kind', 'goods', 'amount', 1, 'tax_treatment', 'inclusive', 'description', 'A pump',
  'invoice_number', gen_random_uuid(), 'procurement_id', pg_temp.i(c))));
begin return case when v like '% %' then v else pg_temp.send(u, v::uuid) end; end $$;
update organizations set procurement_gates = '{"receipt_before_invoice": true}' where id = pg_temp.i('0a');
select is(pg_temp.try(p.k, 'c2'), case when p.k in ('a6', 'ae') then 'P0002 purchase' else '23514 PR_GATE: awaiting_approval' end, 'a purchase without approval refuses the send of: ' || p.name)
  from who p where p.status = 'active' and p.org = '0a' and p.job is distinct from 'field_user' and p.k <> 'ac' order by p.k;
select is(pg_temp.try(p.k, 'c1'), case when p.k in ('a6', 'ae') then 'P0002 purchase' else '23514 PR_GATE: gate_receipt_before_invoice' end, 'a purchase without a receipt refuses the send of: ' || p.name)
  from who p where p.status = 'active' and p.org = '0a' and p.job is distinct from 'field_user' and p.k <> 'ac' order by p.k;
create function pg_temp.state(u text, c text) returns text language plpgsql as $$ declare v text; begin
  perform pg_temp.act(pg_temp.i(u)); v := payment_request_purchase_state_refusal(pg_temp.i(c), 'Vendor Invoiced', pg_temp.i('0a')); perform pg_temp.act(null); return v; end $$;
create temp table state as select p.k, p.name, c, pg_temp.state(p.k, c) as answer
  from who p cross join unnest(array['c1', 'c2', 'c9']) c where p.status = 'active' and p.org = '0a' and p.job is distinct from 'field_user';
select is(s.answer, case s.c when 'c1' then 'PR_GATE: gate_receipt_before_invoice' when 'c2' then 'PR_GATE: awaiting_approval' else 'PR_GATE: purchase_closed' end, format('the purchase state rule on %s has one answer, asked by: %s', s.c, s.name)) from state s order by s.c, s.k;
update organizations set procurement_gates = '{}' where id = pg_temp.i('0a');
-- The approved amount, before tax.
select is(pg_temp.send('a5', pg_temp.on('c1', '{"amount": 1000.01}')), '23514 PR_ABOVE_APPROVED:', 'a request above the approved amount is refused');
select matches(pg_temp.send('a5', pg_temp.on('c1', '{"amount": 1110, "tax_amount": 110}')), '^[0-9]{4}$', 'the amount before tax counts: 1,110 with 110 tax is inside 1,000');
set local session_replication_role = replica;
insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount, voided_at, voided_by, void_reason, erp_docstatus, erp_cancelled_at) values
  (pg_temp.i('91'), pg_temp.i('0a'), pg_temp.i('c1'), 'Received', 600, 'IDR', 'inclusive', 0, null, null, null, null, null), (pg_temp.i('92'), pg_temp.i('0a'), pg_temp.i('c1'), 'Received', 900, 'IDR', 'inclusive', 0, now(), pg_temp.i('a4'), 'Entered twice', null, now()),
  (pg_temp.i('93'), pg_temp.i('0a'), pg_temp.i('c1'), 'Received', 900, 'IDR', 'inclusive', 0, null, null, null, 2, null);
set local session_replication_role = origin;
select is(pg_temp.send('a5', pg_temp.on('c1', '{"amount": 400.01}')), '23514 PR_ABOVE_APPROVED:', 'the live bills of the purchase count');
select matches(pg_temp.send('a5', pg_temp.on('c1', '{"amount": 400}')), '^[0-9]{4}$', 'voided and cancelled bills do not count');
select is(pg_temp.detail('a5', format('select payment_request_send(%L)', pg_temp.on('c1', '{"amount": 401}'))), jsonb_build_object('procurement_id', pg_temp.i('c1')), 'the refusal names the purchase');
select is(pg_temp.send('a5', pg_temp.on('c1', '{"amount": 5000, "doc_kind": "service"}')), '23514 PR_MISSING_DOCUMENT:', 'the documents are tested before the approved amount');
-- The supplier and the project follow the purchase at the send as well.
select pg_temp.keep('late', pg_temp.on('c3', jsonb_build_object('supplier_id', pg_temp.i('d2')), 'a4')::text);
set local session_replication_role = replica; update procurements set vendor_id = pg_temp.i('d1'), project_id = null where id = pg_temp.i('c3'); set local session_replication_role = origin;
select matches(pg_temp.send('a4', pg_temp.g('late')::uuid), '^[0-9]{4}$', 'a member sends on the purchase of another person');
select is(pg_temp.fact(pg_temp.g('late')::uuid, 'supplier_id') || coalesce(pg_temp.fact(pg_temp.g('late')::uuid, 'project_id'), ' no project'), pg_temp.i('d1') || ' no project', 'supplier and project of the purchase at the moment of the send');
-- A subcontract with a recorded scope goes through subcontract capture.
select is(pg_temp.as('a5', format('select payment_request_context(%L)->>''subcontract_capture_required''', pg_temp.i('c6'))), 'false', 'a subcontract without a recorded scope takes a request');
set local session_replication_role = replica;
insert into purchase_orders (id, org_id, procurement_id, currency) values (pg_temp.i('95'), pg_temp.i('0a'), pg_temp.i('c6'), 'IDR'), (pg_temp.i('97'), pg_temp.i('0a'), pg_temp.i('c5'), 'IDR');
insert into purchase_order_lines (id, org_id, po_id, revision, boq_item_id, quantity, rate, unit) values (pg_temp.i('96'), pg_temp.i('0a'), pg_temp.i('95'), 1, pg_temp.i('96'), 1, 1, 'm'), (pg_temp.i('98'), pg_temp.i('0a'), pg_temp.i('97'), 1, pg_temp.i('96'), 1, 1, 'm');
set local session_replication_role = origin;
select is(pg_temp.as('a5', format('select payment_request_context(%L)->>''subcontract_capture_required''', pg_temp.i(c))), w, why) from (values ('c6', 'true', 'the form tells that the subcontract needs capture'), ('c5', 'false', 'an order that is no subcontract takes a request')) v(c, w, why);
select is(pg_temp.send('a5', pg_temp.on('c6')), '23514 PR_SUBCONTRACT_CAPTURE:', 'a send on that subcontract is refused');
create function pg_temp.holders(r uuid) returns text language sql as $$
  select string_agg(step || ' ' || array_to_string(array(select right(h::text, 2) from unnest(holder_ids) h order by 1), ','), '; ' order by step) from payment_request_steps where request_id = r and status = 'waiting' $$;
-- An ERP purchase takes one bill.
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('0a'), 'erpnext', 'procurement');
update payment_request_erp_release set ready = true where kind = 'erpnext';
select is(pg_temp.send('a5', pg_temp.on('c1', '{"amount": 1}')), '23514 PR_ERP_ONE_BILL:', 'a purchase with a bill takes no second one while an ERP owns purchases');
select is(pg_temp.send('a4', pg_temp.on('c3', '{"amount": 1}', 'a4')), '23514 PR_ERP_ONE_BILL:', 'an open request on the purchase counts as its bill');
select is(pg_temp.send('a5', pg_temp.draft('a5', '{"handling": "fast_track", "handling_reason": "Now"}')), '23514 PR_FAST_OFF:', 'there is no fast track while an ERP owns purchases');
select is(pg_temp.as('a5', 'select payment_request_context()->>''fast_track_enabled'''), 'false', 'the form offers none');
-- A request without an order becomes one bill there, on the push account of its budget category.
create function pg_temp.direct(changes jsonb default '{}') returns uuid language sql as $$ select pg_temp.draft('a5', '{"description": "Direct bill", "budget_category": "Materials"}'::jsonb || changes) $$;
insert into budget_category_account_map (org_id, category, erp_account, is_push_target) values (pg_temp.i('0b'), 'Materials', 'Materials of the other organisation', true), (pg_temp.i('0a'), 'Materials', 'Read only account', false);
select is(pg_temp.send('a5', pg_temp.direct()), '23514 PR_ERP_NO_ACCOUNT:', 'a category without a push account of the organisation is refused');
select is(pg_temp.detail('a5', format('select payment_request_send(%L)', pg_temp.direct())), '{"category": "Materials"}'::jsonb, 'and the refusal names the category');
select is(pg_temp.send('a5', pg_temp.direct('{"budget_category": null}')), '23514 PR_ERP_NO_ACCOUNT:', 'a request without a category has no account');
select is((select count(*)::int from procurements where title = 'Direct bill'), 0, 'and a refusal leaves no purchase');
insert into budget_category_account_map (org_id, category, erp_account, is_push_target) values (pg_temp.i('0a'), 'Materials', 'Materials account', true);
select pg_temp.keep('direct', pg_temp.direct()::text);
select matches(pg_temp.send('a5', pg_temp.g('direct')::uuid), '^[0-9]{4}$', 'with the account the request is sent');
select is((select p.status || ' ' || (p.pr_number is not null) || ' ' || (select count(*) from purchase_requests x where x.procurement_id = p.id) from procurements p where p.id = pg_temp.fact(pg_temp.g('direct')::uuid, 'procurement_id')::uuid),
  'Requested true 0', 'its purchase waits for approval with a number, and the connected system keeps its own purchase requests');
select is((select string_agg(e.from_status || ' ' || e.to_status || ' ' || right(e.actor_id::text, 2), ', ') from procurement_status_events e where e.procurement_id = pg_temp.fact(pg_temp.g('direct')::uuid, 'procurement_id')::uuid),
  'Draft Requested a5', 'the history of the purchase names the requester');
select is(pg_temp.holders(pg_temp.g('direct')::uuid), 'project a3', 'the approval route of the purchase names its approver');
select pg_temp.act(pg_temp.i('a5'));
select throws_ok(format('insert into purchase_requests (procurement_id, pr_number, status) values (%L, ''PR-X'', ''Submitted'')', pg_temp.fact(pg_temp.g('direct')::uuid, 'procurement_id')), '42501', null, 'a person still writes no purchase request there');
select pg_temp.act(null);
delete from budget_category_account_map where org_id in (pg_temp.i('0a'), pg_temp.i('0b'));
delete from external_domain_ownership where org_id = pg_temp.i('0a');
update payment_request_erp_release set ready = false;

-- ── the supplier invoice once (REQ-10, INV-4) ──────────────────────────────────────────────────────
select pg_temp.keep('dup', pg_temp.send('a6', pg_temp.draft('a6', '{"invoice_number": "KW/Jan-7"}')));
select is(pg_temp.send('a5', pg_temp.draft('a5', '{"invoice_number": " kw/jan-7 "}')), '23514 PR_DUPLICATE_INVOICE:', 'the same number in other letters is refused');
select is(pg_temp.detail('a5', format('select payment_request_send(%L)', pg_temp.draft('a5', '{"invoice_number": "kw/jan-7"}'))), null, 'a person who may not read the other request gets no name of it');
select is(pg_temp.detail('a4', format('select payment_request_send(%L)', pg_temp.draft('a4', '{"invoice_number": "kw/jan-7"}'))), jsonb_build_object('number', pg_temp.g('dup')), 'a reader of the other request gets its number');
select matches(pg_temp.send('a5', pg_temp.draft('a5', jsonb_build_object('invoice_number', 'KW/Jan-7', 'supplier_id', pg_temp.i('d2')))), '^[0-9]{4}$', 'another supplier may use the same number');

-- A returned request keeps the facts of a sent one: a save that breaks them gets the refusal of the send.
select pg_temp.keep('back', pg_temp.draft('a6', '{"invoice_number": "KW/Jan-8"}')::text); select pg_temp.send('a6', pg_temp.g('back')::uuid); select pg_temp.returned(pg_temp.g('back')::uuid);
select pg_temp.keep('back0', (select to_jsonb(x)::text from payment_requests x where x.id = pg_temp.g('back')::uuid));
create temp table worse (why text primary key, changes jsonb, code text, det jsonb);
insert into worse values
  ('with an invoice number in use', '{"invoice_number": " kw/JAN-7 "}', 'PR_DUPLICATE_INVOICE:', jsonb_build_object('number', pg_temp.g('dup'))), ('without an amount', '{"amount": null}', 'PR_INCOMPLETE:', '{"field": "amount"}'),
  ('with an amount of zero', '{"amount": 0}', 'PR_INCOMPLETE:', '{"field": "amount"}'), ('without a kind', '{"doc_kind": null}', 'PR_INCOMPLETE:', '{"field": "doc_kind"}'),
  ('without a tax treatment', '{"tax_treatment": null}', 'PR_INCOMPLETE:', '{"field": "tax_treatment"}'), ('without a currency', '{"currency": null}', 'PR_INCOMPLETE:', '{"field": "currency"}'),
  ('without a description', '{"description": " "}', 'PR_INCOMPLETE:', '{"field": "description"}'), ('without a number and without the kind of paper', '{"invoice_number": null}', 'PR_INCOMPLETE:', '{"field": "no_number_kind"}');
select is(pg_temp.save('a6', pg_temp.g('back')::uuid, w.changes), '23514 ' || w.code, 'a returned request is not saved ' || w.why) from worse w order by w.why;
select is(pg_temp.detail('a6', format('select payment_request_save_draft(%L, %L)', w.changes, pg_temp.g('back'))), w.det, 'the refusal of the save names it: ' || w.why) from worse w order by w.why;
select is((select to_jsonb(x)::text from payment_requests x where x.id = pg_temp.g('back')::uuid), pg_temp.g('back0'), 'and the request did not change');
select is(pg_temp.save('a6', pg_temp.g('back')::uuid, '{"invoice_number": "kw/jan-8", "amount": 90}'), 'returned', 'a returned request keeps its own invoice number');
select is(pg_temp.save('a6', pg_temp.draft('a6'), '{"invoice_number": "KW/Jan-7", "amount": null}'), 'draft', 'a draft is saved with both');

-- ── steps, holders and notices (REQ-35, REQ-21 read) ───────────────────────────────────────────────
create function pg_temp.decided(r uuid, p_step text) returns text[] language sql as $$
  select array(select jsonb_array_elements_text(pg_temp.as(right(s.holder_ids[1]::text, 2), format('select payment_request_decide(%L, ''approve'', %L, ''Checked'')->>''opened_steps''', s.id, payment_request_step_seen(r, p_step)))::jsonb))
    from payment_request_steps s where s.request_id = r and s.step = p_step and s.status = 'waiting' $$;
select is(pg_temp.told('Payment request waiting for you', pg_temp.g('none')::uuid), 'a3', 'the approver gets a notice, and nobody else');
select is((select string_agg(right(user_id::text, 2) || ' ' || reason, ', ' order by user_id, reason) from payment_request_readers where request_id = pg_temp.g('none')::uuid), 'a3 holder, a3 project_manager, a5 requester', 'the requester, the approver and the project manager are readers');
select is(pg_temp.decided(pg_temp.g('none')::uuid, 'project'), array['documents', 'tax'], 'after the approval the documents and the tax are checked together');
select is(pg_temp.holders(pg_temp.g('none')::uuid), 'documents a4,aa; tax a4,aa', 'nobody is named for a check: the active Finance members hold it');
select is(pg_temp.decided(pg_temp.g('none')::uuid, 'documents'), '{}'::text[], 'one check alone opens nothing');
insert into payment_request_step_people (org_id, step, user_id) values (pg_temp.i('0a'), 'finance', pg_temp.i('a5')), (pg_temp.i('0a'), 'finance', pg_temp.i('a9')), (pg_temp.i('0a'), 'finance', pg_temp.i('aa')), (pg_temp.i('0a'), 'finance', pg_temp.i('a7'));
select is(pg_temp.decided(pg_temp.g('none')::uuid, 'tax'), array['finance'], 'after both checks Finance approves');
select is(pg_temp.holders(pg_temp.g('none')::uuid), (select 'finance ' || string_agg(right(x::text, 2), ',' order by x) from unnest(array[pg_temp.i('a9'), pg_temp.i('aa')]) x where payment_request_person_may_hold(x)),
  'the named persons hold the step, without the requester and without a person who left');
delete from payment_request_step_people where org_id = pg_temp.i('0a');
update payment_request_settings set documents_check_on = false, tax_check_on = true where org_id = pg_temp.i('0a');
select pg_temp.keep('s1', pg_temp.on('ca', '{"amount": 10}', 'a6')::text); select pg_temp.send('a6', pg_temp.g('s1')::uuid);
select is(pg_temp.decided(pg_temp.g('s1')::uuid, 'project'), array['tax'], 'a check that is off does not open');
-- A new send repeats only the steps whose facts changed.
select pg_temp.returned(pg_temp.g('s1')::uuid); select pg_temp.keep('s1n', pg_temp.fact(pg_temp.g('s1')::uuid, 'number'));
select is(pg_temp.send('a6', pg_temp.g('s1')::uuid), pg_temp.g('s1n'), 'a request keeps its number when it is sent again');
select is(pg_temp.fact(pg_temp.g('s1')::uuid, 'round') || ' ' || pg_temp.holders(pg_temp.g('s1')::uuid), '2 tax a4,aa', 'the approval stands because its facts did not change');
select pg_temp.returned(pg_temp.g('s1')::uuid); select pg_temp.save('a6', pg_temp.g('s1')::uuid, '{"invoice_number": "S1-B", "description": "Another text"}'); select pg_temp.send('a6', pg_temp.g('s1')::uuid);
select is(pg_temp.holders(pg_temp.g('s1')::uuid), 'tax a4,aa', 'a new invoice number does not ask the approval again');
select pg_temp.returned(pg_temp.g('s1')::uuid); select pg_temp.save('a6', pg_temp.g('s1')::uuid, '{"budget_category": "Materials"}'); select pg_temp.send('a6', pg_temp.g('s1')::uuid);
select matches(pg_temp.holders(pg_temp.g('s1')::uuid), '^project ', 'the approval is asked again because its facts changed');
-- The skip rule: the order is approved and the recorded receipt covers the request and what is open.
set local session_replication_role = replica;
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values (pg_temp.i('1a'), pg_temp.i('0a'), pg_temp.i('ca'), 'Pipe', 10, 50);
insert into procurement_receipts (id, org_id, procurement_id, status) values (pg_temp.i('2a'), pg_temp.i('0a'), pg_temp.i('ca'), 'Partial');
insert into procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) values (pg_temp.i('2a'), pg_temp.i('1a'), pg_temp.i('0a'), 2, pg_temp.i('a2'));
set local session_replication_role = origin;
create function pg_temp.opened(a numeric) returns text language plpgsql as $$ declare r uuid := pg_temp.on('ca', jsonb_build_object('amount', a), 'a6'); begin perform pg_temp.send('a6', r);
  return (select string_agg(step || ' ' || status, ', ' order by step) from payment_request_steps where request_id = r); end $$;
select is(pg_temp.opened(20), 'project waiting', 'without the skip rule the approval is asked');
update payment_request_settings set skip_project_approval = true where org_id = pg_temp.i('0a');
select is(pg_temp.opened(70), 'documents not_used, project skipped, tax waiting', 'the receipt covers the request: 100 received, 30 open, 70 asked');
select is(pg_temp.opened(0.01), 'project waiting', 'the other open requests use the receipt too');
-- A project step that its holder returned is decided by a person, also when the receipt covers the request by then.
update payment_request_settings set skip_project_approval = false where org_id = pg_temp.i('0a');
select pg_temp.keep('asked', pg_temp.on('ca', '{"amount": 30}', 'a6')::text); select pg_temp.send('a6', pg_temp.g('asked')::uuid); select pg_temp.returned(pg_temp.g('asked')::uuid);
update payment_request_settings set skip_project_approval = true where org_id = pg_temp.i('0a');
set local session_replication_role = replica; update procurement_receipt_lines set quantity = 10 where receipt_id = pg_temp.i('2a'); set local session_replication_role = origin;
create function pg_temp.newest(r uuid, p_step text) returns text language sql as $$ select status from payment_request_current_steps(r) where step = p_step $$;
select pg_temp.send('a6', pg_temp.g('asked')::uuid);
select is(pg_temp.newest(pg_temp.g('asked')::uuid, 'project'), 'waiting', 'a returned approval is asked again and not skipped');
select is(pg_temp.opened(1), 'documents not_used, project skipped, tax waiting', 'while the same receipt covers a new request');
select pg_temp.as('a4', format('select payment_request_move_route(%L, %L, ''Now'')->>''handling''', pg_temp.g('asked'), h)) from unnest(array['fast_track', 'normal']) h;
select is(pg_temp.newest(pg_temp.g('asked')::uuid, 'project'), 'waiting', 'a move to the fast track and back does not skip it either');
set local session_replication_role = replica; update procurement_receipt_lines set quantity = 2 where receipt_id = pg_temp.i('2a'); set local session_replication_role = origin;
update payment_request_settings set skip_project_approval = false, documents_check_on = true where org_id = pg_temp.i('0a');
-- Who approves.
create function pg_temp.approvers(u text, r uuid) returns text language plpgsql as $$ declare v uuid[]; begin perform pg_temp.act(pg_temp.i(u)); v := payment_request_project_holders(r); perform pg_temp.act(null);
  return (select string_agg(right(h::text, 2), ',' order by h) from unnest(v) h); end $$;
select is(pg_temp.approvers('a5', pg_temp.g('none')::uuid), 'a3', 'the approval route of the purchase names the approver');
update payment_requests set requester_id = pg_temp.i('a3') where id = pg_temp.g('late')::uuid;
select is(pg_temp.i('a3') = any (payment_request_project_holders(pg_temp.g('late')::uuid)), false, 'the requester never approves the own request, also as the approver of the purchase');
update profiles set status = 'disabled' where id = pg_temp.i('a3');
select is(pg_temp.i('a3') = any (payment_request_project_holders(pg_temp.g('fast')::uuid)), false, 'an approver who left holds no step');
select is(pg_temp.as('a5', format('select payment_request_detail(%L)->>''stuck''', r)), w, why) from (select id as r, 'true' as w, 'a request whose only approver left tells that it is stuck' as why from payment_requests r
  where r.org_id = pg_temp.i('0a') and r.status = 'waiting' and r.requester_id = pg_temp.i('a5') and pg_temp.holders(r.id) = 'project a3' order by r.created_at, r.number limit 1) x;
update profiles set status = 'active' where id = pg_temp.i('a3');
select is(pg_temp.as('a5', format('select payment_request_detail(%L)->>''stuck''', pg_temp.g('fast'))), 'false', 'a request with a holder is not stuck');
update profiles set status = 'disabled' where org_id = pg_temp.i('0a') and id <> pg_temp.i('a5');
select pg_temp.keep('alone', pg_temp.draft('a5', '{"description": "Alone"}')::text);
select is(pg_temp.answer('a5', pg_temp.g('alone')::uuid), '{"code": "23514", "message": "PR_NO_APPROVER: no other person can decide the step project", "details": "{\"step\": \"project\"}", "hint": null}'::jsonb, 'a request that nobody can decide is refused');
select is((select count(*)::int from procurements where title = 'Alone'), 0, 'and leaves no purchase');
-- The refusal is an answer, so the notice to the Admins stays.
update profiles set status = 'active' where id = pg_temp.i('a1');
select pg_temp.keep('next', (select next_number::text from payment_request_settings where org_id = pg_temp.i('0a')));
select pg_temp.keep('stuck', pg_temp.draft('a5', '{"description": "Stuck", "handling": "fast_track", "handling_reason": "Now"}')::text);
select is(pg_temp.answer('a5', pg_temp.g('stuck')::uuid) ->> 'message', 'PR_NO_APPROVER: no other person can decide the step fast_track', 'the refusal names the step');
select is(current_setting('response.status', true), '400', 'the client gets it as an error');
select is(pg_temp.told('Payment request has no approver', pg_temp.g('stuck')::uuid), 'a1', 'the Admins are told, although the send is refused');
select is((select concat_ws(' ', x.status, coalesce(x.number, '-'), x.round, coalesce(x.procurement_id::text, '-'), (select count(*) from payment_request_steps s where s.request_id = x.id), (select count(*) from procurements p where p.title = 'Stuck'),
  (select count(*) from payment_request_events e where e.request_id = x.id and e.kind = 'sent')) from payment_requests x where x.id = pg_temp.g('stuck')::uuid), 'draft - 0 - 0 0 0', 'the draft stays a draft without a number, a purchase, a step and a history of a send');
select is((select next_number::text from payment_request_settings where org_id = pg_temp.i('0a')), pg_temp.g('next'), 'and no number is used');
update profiles p set status = w.status::profile_status from who w where p.id = pg_temp.i(w.k);

-- An overhead request never waits for an Operational Manager, who does not read it.
select pg_temp.keep('over', pg_temp.draft('a5', '{"description": "Office rent", "project_id": null}')::text); select pg_temp.send('a5', pg_temp.g('over')::uuid);
select is(pg_temp.holders(pg_temp.g('over')::uuid), 'project a2,a3,a4,a9,aa', 'an overhead request waits for the persons who may approve overhead');
insert into payment_request_step_people (org_id, step, user_id) values (pg_temp.i('0a'), 'documents', pg_temp.i('ac')), (pg_temp.i('0a'), 'documents', pg_temp.i('a4'));
select is(array(select right(x::text, 2) from unnest(payment_request_step_holders(pg_temp.g(k)::uuid, 'documents')) x order by 1), w, why) from (values
  ('over', array['a4'], 'a named Operational Manager does not hold the check of an overhead request'), ('fast', array['a4', 'ac'], 'and holds it on a project')) v(k, w, why);
delete from payment_request_step_people where org_id = pg_temp.i('0a');
select matches(pg_temp.send('ac', pg_temp.draft('ac', '{"project_id": null}')), '^[0-9]{4}$', 'an Operational Manager sends an own overhead request');
select matches(pg_temp.send('ac', pg_temp.draft('ac')), '^[0-9]{4}$', 'and a request for a project');
-- The Operational Manager and the overhead guard of 2952: a project purchase of another person and the own no-order purchases, with and without a project.
create function pg_temp.sent_then_cancelled(u text, r uuid) returns text language sql as $$
  select (pg_temp.send(u, r) ~ '^[0-9]{4}$')::text || ' ' || pg_temp.as(u, format('select payment_request_cancel(%L)->>''purchase''', r)) || ' ' || pg_temp.fact(r, 'status') $$;
select is(pg_temp.sent_then_cancelled('ac', pg_temp.on('c1', '{"amount": 1}', 'ac')), 'true none cancelled', 'an Operational Manager sends and cancels a request on a project purchase, which stays');
select is(pg_temp.sent_then_cancelled('ac', pg_temp.draft('ac', '{"description": "Own pump"}')), 'true cancelled cancelled', 'and on a no-order purchase of a project that they raised');
select is(pg_temp.sent_then_cancelled('ac', pg_temp.draft('ac', '{"description": "Own rent", "project_id": null}')), 'true cancelled cancelled', 'and on an overhead no-order purchase that they raised');
select is(pg_temp.as('ac', format('select payment_request_save_draft(%L)->>''id''', jsonb_build_object('procurement_id', pg_temp.i('c5')))), 'P0002 purchase', 'an overhead purchase of another person is not found for an Operational Manager');
select pg_temp.keep('opm', pg_temp.on('c1', '{"amount": 1}', 'ac')::text);
set local session_replication_role = replica; update procurements set project_id = null where id = pg_temp.i('c1'); set local session_replication_role = origin;
select is(pg_temp.send('ac', pg_temp.g('opm')::uuid), '42501 OPM_OVERHEAD:', 'and a request on a purchase that became overhead is not sent by them');
select is(pg_temp.sent_then_cancelled('a5', pg_temp.on('c1', '{"amount": 1}')), 'true none cancelled', 'while another member still sends on it');
set local session_replication_role = replica; update procurements set project_id = pg_temp.i('81') where id = pg_temp.i('c1'); set local session_replication_role = origin;

-- ── sent again: the purchase that the request made ─────────────────────────────────────────────────
select pg_temp.keep('re', pg_temp.draft('a5', '{"description": "A bridge"}')::text); select pg_temp.send('a5', pg_temp.g('re')::uuid); select pg_temp.keep('re1', pg_temp.fact(pg_temp.g('re')::uuid, 'procurement_id'));
select pg_temp.returned(pg_temp.g('re')::uuid); select pg_temp.send('a5', pg_temp.g('re')::uuid);
select is(pg_temp.fact(pg_temp.g('re')::uuid, 'procurement_id'), pg_temp.g('re1'), 'the same facts keep the purchase');
select pg_temp.returned(pg_temp.g('re')::uuid);
select is(pg_temp.save('a5', pg_temp.g('re')::uuid, jsonb_build_object('procurement_id', pg_temp.i('c1'))), '23514 PR_BAD_STATE:', 'a request that made its purchase keeps it');
select pg_temp.save('a5', pg_temp.g('re')::uuid, '{"amount": 101}'); select pg_temp.send('a5', pg_temp.g('re')::uuid);
select is((select string_agg(status || ' ' || total_value, ', ' order by total_value) from procurements where title = 'A bridge'), 'Cancelled 100.00, Requested 101.00', 'another amount replaces the purchase that still waits, so the approvers decide on it');
select is(pg_temp.fact(pg_temp.g('re')::uuid, 'status'), 'waiting', 'the cancelled purchase does not cancel the request');

-- ── a returned request on another order ────────────────────────────────────────────────────────────
select pg_temp.keep('mv', pg_temp.on('c1', '{"amount": 1}')::text); select pg_temp.send('a5', pg_temp.g('mv')::uuid); select pg_temp.returned(pg_temp.g('mv')::uuid);
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values (pg_temp.i('e5'), pg_temp.i('0a'), pg_temp.i('c1'), 'Pipe', 1, 1);
insert into payment_request_match_lines (org_id, request_id, item_id, quantity, rate, recorded_by) values (pg_temp.i('0a'), pg_temp.g('mv')::uuid, pg_temp.i('e5'), 1, 1, pg_temp.i('a4'));
create function pg_temp.item_lines(r uuid) returns int language sql as $$ select count(*)::int from payment_request_match_lines where request_id = r $$;
select pg_temp.save('a5', pg_temp.g('mv')::uuid, jsonb_build_object('procurement_id', pg_temp.i('c1'), 'description', 'The same order'));
select is(pg_temp.item_lines(pg_temp.g('mv')::uuid), 1, 'a returned request keeps its item lines on the same order');
select is(pg_temp.save('a5', pg_temp.g('mv')::uuid, jsonb_build_object('procurement_id', pg_temp.i('c5'))) || ' ' || pg_temp.item_lines(pg_temp.g('mv')::uuid), 'returned 0', 'and loses them on another order');
select is(pg_temp.as('a5', format('select payment_request_cancel(%L)->>''purchase''', pg_temp.g('mv'))), 'none', 'the requester cancels it');

-- ── cancel (REQ-21, REQ-34) ────────────────────────────────────────────────────────────────────────
create function pg_temp.cancel(u text, r uuid) returns text language sql as $$ select pg_temp.as(u, format('select payment_request_cancel(%L, ''Not needed'')->>''purchase''', r)) $$;
select is(pg_temp.cancel(p.k, pg_temp.g('re')::uuid), case when p.k in ('a1', 'a2', 'a3', 'a4', 'aa') then '42501 not' else 'P0002 payment' end, 'a waiting request is not cancelled by: ' || p.name)
  from who p where p.status = 'active' and p.job is distinct from 'field_user' and p.k <> 'a5' order by p.k;
select is(pg_temp.cancel('a5', pg_temp.g('re')::uuid), 'cancelled', 'the requester cancels, and the unused purchase goes too');
select is((select string_agg(status::text, ',') from procurements where id::text = pg_temp.fact(pg_temp.g('re')::uuid, 'procurement_id')) || (select count(*) from payment_request_steps where request_id = pg_temp.g('re')::uuid and status = 'waiting'), 'Cancelled0', 'the purchase is cancelled and no step waits');
select is((select string_agg(coalesce(comment, '-') || ' ' || coalesce(data ->> 'purchase', '-'), ', ') from payment_request_events where request_id = pg_temp.g('re')::uuid and kind = 'cancelled'), 'Not needed cancelled', 'the history holds the reason, once');
select is(pg_temp.cancel('a5', pg_temp.g('re')::uuid), '23514 PR_BAD_STATE:', 'a cancelled request is not cancelled again');
select pg_temp.keep('ret', pg_temp.on('ca', '{"amount": 1}', 'a6')::text); select pg_temp.send('a6', pg_temp.g('ret')::uuid);
select is(pg_temp.cancel('a4', pg_temp.g('ret')::uuid), '42501 not', 'Finance does not cancel a request that waits');
update organizations set payment_requests_enabled = false where id = pg_temp.i('0a');
select is(pg_temp.as('a4', format('select payment_request_detail(%L)->''may''->>''cancel''', pg_temp.g('ret'))), 'true', 'while the switch is off Finance may cancel it');
select is(pg_temp.as('a2', format('select payment_request_detail(%L)->''may''->>''cancel''', pg_temp.g('ret'))), 'false', 'an Executive may not');
update organizations set payment_requests_enabled = true where id = pg_temp.i('0a');
select pg_temp.returned(pg_temp.g('ret')::uuid);
select is(pg_temp.cancel('a2', pg_temp.g('ret')::uuid), '42501 not', 'an Executive does not cancel a returned request');
select is(pg_temp.cancel('a4', pg_temp.g('ret')::uuid), 'none', 'Finance cancels a returned request, and the purchase of another person stays as it is');
select is((select status::text from procurements where id = pg_temp.i('ca')), 'Approved', 'that purchase is unchanged');
-- A used purchase stays, and its approvers are told.
select pg_temp.keep('used', pg_temp.draft('a5', '{"description": "A used crane"}')::text); select pg_temp.send('a5', pg_temp.g('used')::uuid);
set local session_replication_role = replica;
insert into procurement_receipts (org_id, procurement_id, status) values (pg_temp.i('0a'), pg_temp.fact(pg_temp.g('used')::uuid, 'procurement_id')::uuid, (enum_range(null::procurement_receipt_status))[1]);
set local session_replication_role = origin;
select is(pg_temp.cancel('a5', pg_temp.g('used')::uuid), 'kept', 'a purchase with a receipt stays');
select is(pg_temp.told('A cancelled payment request left its purchase open', pg_temp.fact(pg_temp.g('used')::uuid, 'procurement_id')::uuid), 'a3', 'the approver is told that the purchase is still open');
select is(pg_temp.cancel('a5', pg_temp.g('r0')::uuid), 'none', 'a draft can be cancelled');

-- ── a purchase that closes ─────────────────────────────────────────────────────────────────────────
select pg_temp.keep('rej', pg_temp.draft('a5', '{"description": "A rejected crane"}')::text); select pg_temp.send('a5', pg_temp.g('rej')::uuid); select pg_temp.keep('rejp', pg_temp.fact(pg_temp.g('rej')::uuid, 'procurement_id'));
select is(pg_temp.as('a3', format('select ''x'' from transition_procurement(%L, ''Rejected'', ''Too much'')', pg_temp.g('rejp'))), 'x', 'the approver rejects the purchase');
select is(pg_temp.fact(pg_temp.g('rej')::uuid, 'status') || ' ' || (select comment from payment_request_events where request_id = pg_temp.g('rej')::uuid and kind = 'rejected'), 'rejected Too much', 'the request that made it is rejected with the reason');
select is(pg_temp.told('Your payment request was rejected', pg_temp.g('rej')::uuid), 'a5', 'the requester is told');
select pg_temp.keep('w1', pg_temp.on('ca', '{"amount": 1}', 'a6')::text); select pg_temp.send('a6', pg_temp.g('w1')::uuid); select pg_temp.keep('w2', pg_temp.on('ca', '{"amount": 1}', 'a6')::text);
update procurements set status = 'Cancelled' where id = pg_temp.i('ca');
select is(pg_temp.fact(pg_temp.g('w1')::uuid, 'status') || pg_temp.fact(pg_temp.g('w2')::uuid, 'status') || (select count(*) from payment_request_steps where request_id = pg_temp.g('w1')::uuid and status = 'waiting'), 'cancelleddraft0', 'a cancelled purchase cancels the open requests on it, and a draft stays');
select is(pg_temp.told('Your payment request was cancelled', pg_temp.g('w1')::uuid), 'a6', 'its requester is told');

-- ── reads ──────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.list(u text, f jsonb default '{}', p text default '$.rows[*].id') returns jsonb language sql as $$ select jsonb_path_query_array(pg_temp.as(u, format('select payment_requests_list(%L)', f))::jsonb, p::jsonpath) $$;
create function pg_temp.reads(u text) returns jsonb language plpgsql as $$ declare v jsonb; begin perform pg_temp.act(pg_temp.i(u)); select coalesce(jsonb_agg(x order by x), '[]') into v from payment_request_readable() x; perform pg_temp.act(null); return v; end $$;
select is((select coalesce(jsonb_agg(x order by x), '[]') from jsonb_array_elements(pg_temp.list(p.k)) x), pg_temp.reads(p.k), 'the list holds exactly what the person may read: ' || p.name) from who p where p.status = 'active' and p.job is distinct from 'field_user' order by p.k;
select is(pg_temp.as(p.k, format('select payment_request_detail(%L)->''request''->>''description''', pg_temp.g('none'))), case when p.k in ('a1', 'a2', 'a3', 'a4', 'a5', 'a9', 'aa') then 'A crane' else 'P0002 payment' end, 'the request opens for: ' || p.name)
  from who p where p.status = 'active' and p.job is distinct from 'field_user' order by p.k;
select is(pg_temp.list('a4', '{}', '$.rows[0].description'), '["Urgent pump"]', 'an urgent request is the first of the list');
-- The order: urgent, fast track and the rest. A request that no longer waits has no priority.
update payment_requests x set created_at = v.at, sent_at = case when x.sent_at is not null then v.at end
  from (select r.id, now() - make_interval(mins => (row_number() over (order by md5(r.id::text)))::int) as at from payment_requests r where r.org_id = pg_temp.i('0a')) v where v.id = x.id;
create function pg_temp.ordered() returns jsonb language sql as $$
  select jsonb_agg(r.id order by array_position(array['urgent', 'fast_track', 'normal'], case when r.status = 'waiting' then r.handling else 'normal' end), coalesce(r.sent_at, r.created_at), r.id)
    from payment_requests r where pg_temp.reads('a4') ? r.id::text $$;
select is((select count(distinct handling)::int from payment_requests where status = 'waiting' and org_id = pg_temp.i('0a')), 3, 'the list holds the three kinds');
select is(pg_temp.list('a4'), pg_temp.ordered(), 'urgent first, fast track next, then the rest, each from the oldest');
-- The cursor carries the rank of its row, so the next page starts there also when that request is decided in between.
create function pg_temp.left_out(n int) returns int language plpgsql as $$ declare one jsonb := pg_temp.as('a4', format('select payment_requests_list(''{}'', null, %s)', n))::jsonb; two jsonb; v_id uuid := (one #>> '{next_cursor,id}')::uuid; v_was text; begin
  select status into v_was from payment_requests where id = v_id;
  update payment_requests set status = 'cancelled' where id = v_id;
  two := pg_temp.as('a4', format('select payment_requests_list(''{}'', %L, 1000)', one -> 'next_cursor'))::jsonb;
  update payment_requests set status = v_was where id = v_id;
  return (select count(*) from jsonb_array_elements_text(pg_temp.reads('a4')) x where not jsonb_path_query_array(one, '$.rows[*].id') || jsonb_path_query_array(two, '$.rows[*].id') ? x); end $$;
select is(pg_temp.left_out(n), 0, format('no row is left out when the last of %s rows is decided before the next page', n)) from generate_series(1, 2) n;
select is(pg_temp.as('a4', format('select payment_requests_list(''{}'', %L)::text', jsonb_build_object('at', now(), 'id', pg_temp.g('d')))), '22023 unknown', 'a cursor without its rank is refused');
select is(pg_temp.as('a4', 'select payment_requests_list(''{"group": "waiting_for_me"}'')->''counts''->>''waiting_for_me'''), jsonb_array_length(pg_temp.list('a4', '{"group": "waiting_for_me"}'))::text, 'the count of a group is the length of its list');
select is(pg_temp.list('a5', '{"group": "returned"}'), jsonb_build_array(pg_temp.g('d')), 'the returned group holds the returned request');
select is((select bool_and(x #>> '{}' in ('approved', 'rejected', 'cancelled', 'imported')) from jsonb_array_elements(pg_temp.list('a5', '{"group": "done"}', '$.rows[*].status')) x), true, 'the done group holds closed requests');
select is((select bool_and(x #>> '{}' = pg_temp.i('a4')::text) from jsonb_array_elements(pg_temp.list('a4', '{"group": "mine"}', '$.rows[*].requester_id')) x), true, 'the group mine holds the own requests');
select is((select bool_and(x #>> '{}' = pg_temp.i('c1')::text) from jsonb_array_elements(pg_temp.list('a4', jsonb_build_object('procurement_id', pg_temp.i('c1')), '$.rows[*].procurement_id')) x), true, 'the list of one purchase');
select is(pg_temp.as('a5', 'select payment_requests_list(''{"group": "x"}'')::text'), '22023 unknown', 'an unknown group is refused');
select is(pg_temp.as('a5', 'select payment_requests_list(''{"colour": "x"}'')::text'), '22023 unknown', 'an unknown filter is refused');
select is(pg_temp.as('a5', 'select payment_requests_list(''{}'', null, 1001)::text'), '22023 unknown', 'the page has a limit');
create function pg_temp.pages(u text, n int) returns jsonb language plpgsql as $$ declare c jsonb; o jsonb := '[]'; v jsonb; begin
  loop v := pg_temp.as(u, format('select payment_requests_list(''{}'', %L, %s)', c, n))::jsonb; o := o || jsonb_path_query_array(v, '$.rows[*].id'); c := nullif(v -> 'next_cursor', 'null'); exit when c is null; end loop; return o; end $$;
select is(pg_temp.pages('a4', 3), pg_temp.list('a4'), 'the pages together are the list, each request once and in order');
select is(pg_temp.as(p.k, format('select (payment_request_context(%L)->''purchase''->>''approved_total'') || '' '' || (payment_request_context(%1$L)->''purchase''->>''billed_total'')', pg_temp.i('c1'))), '1000.00 600.00', 'the form shows the approved and the billed amount to: ' || p.name)
  from who p where p.k in ('a1', 'a2', 'a3', 'a4', 'a5') order by p.k;
select is(pg_temp.as('b4', format('select payment_request_context(%L)::text', pg_temp.i('c1'))), 'P0002 purchase', 'the purchase of another organisation is not found');
select is(pg_temp.as('a5', format('select payment_request_context(null, %L)::text', pg_temp.i('82'))), 'P0002 project', 'the project of another organisation is not found');
select is(jsonb_path_query_array(pg_temp.as('a5', 'select payment_request_context(null, null, ''service'', 100)')::jsonb, '$.required_documents[*].name'), '["Supplier invoice", "Added later"]', 'the form gets the documents for the kind and the amount');
-- ── a request of the history that was open ─────────────────────────────────────────────────────────
-- An Admin imports it as a draft, its requester sends it and it is paid. The counts of the month take it on neither side, as every request of the history.
select pg_temp.as('a1', format('select payment_request_import_save(%L, %L)::text', jsonb_build_array(jsonb_build_object('n', 1, 'source_row_id', 'OPEN-1', 'request_number', 'OLD-1', 'status', 'Open', 'requested_on', '2026-04-02', 'requester_name', 'Requester',
  'supplier_name', 'Supplier Alpha', 'invoice_number', 'OLD-INV-1', 'invoice_date', '2026-04-01', 'amount', '10', 'currency', 'IDR', 'description', 'An open old request')), pg_temp.i('1b')));
select pg_temp.keep('old', (select id::text from payment_requests where org_id = pg_temp.i('0a') and number = 'OLD-1'));
select pg_temp.save('a5', pg_temp.g('old')::uuid, '{"doc_kind": "goods", "tax_treatment": "inclusive"}');
select is(pg_temp.send('a5', pg_temp.g('old')::uuid), 'OLD-1', 'an open request of the history is sent with its old number');
set local session_replication_role = replica;
insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, amount, currency, tax_treatment, tax_amount, payment_request_id)
values (pg_temp.i('5f'), pg_temp.i('0a'), pg_temp.fact(pg_temp.g('old')::uuid, 'procurement_id')::uuid, 'Received', '2026-05-01', 10, 'IDR', 'inclusive', 0, pg_temp.g('old')::uuid);
insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values (pg_temp.i('0a'), pg_temp.fact(pg_temp.g('old')::uuid, 'procurement_id')::uuid, pg_temp.i('5f'), 'Paid', '2026-05-10', 10, 'IDR');
update payment_requests set bill_id = pg_temp.i('5f'), bill_state = 'done', status = 'approved' where id = pg_temp.g('old')::uuid;
set local session_replication_role = origin;
select is(pg_temp.as('a4', 'select payment_request_kr_counts(''2026-05-01'')::text')::jsonb, '{"month": "2026-05-01", "from_request": 0, "direct": 0, "direct_payments": [], "paid_without_document": 0}'::jsonb, 'its payment counts neither as a payment with a request nor as a direct one');
-- ── hidden prices ─────────────────────────────────────────────────────────────────────────────────
-- hp: sent by a5 on the site for 100 with tax 10, paid 40. a3 held and decided the project step. a6 is now the manager of the project and holds nothing.
update payment_request_settings set documents_check_on = true where org_id = pg_temp.i('0a');
select pg_temp.keep('hp', pg_temp.on('c1', '{"amount": 100, "tax_amount": 10}')::text); select pg_temp.send('a5', pg_temp.g('hp')::uuid);
set local session_replication_role = replica;
insert into procurement_invoices (id, org_id, procurement_id, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount, payment_request_id)
values (pg_temp.i('5e'), pg_temp.i('0a'), pg_temp.i('c1'), 'HP-1', 'Received', '2027-01-02', 100, 'IDR', 'inclusive', 10, pg_temp.g('hp')::uuid);
insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values (pg_temp.i('0a'), pg_temp.i('c1'), pg_temp.i('5e'), 'Paid', '2027-01-03', 40, 'IDR');
update payment_requests set bill_id = pg_temp.i('5e'), bill_state = 'done', status = 'approved' where id = pg_temp.g('hp')::uuid;
update payment_request_steps set tax_amount = 2, tax_type = 'pph23' where request_id = pg_temp.g('hp')::uuid;
insert into payment_request_events (org_id, request_id, kind, data) values (pg_temp.i('0a'), pg_temp.g('hp')::uuid, 'tax_chosen', '{"tax_amount": 2, "withheld_amount": 2, "amount": 100, "lines": [{"rate": 100}], "step": "tax"}');
set local session_replication_role = origin;
update projects set project_manager_id = pg_temp.i('a6') where id = pg_temp.i('81');
-- The amounts that one person reads: list / request / steps / events / paid / the purchase on the detail.
create function pg_temp.amounts(u text) returns text language plpgsql as $$
declare d jsonb := pg_temp.as(u, format('select payment_request_detail(%L)::text', pg_temp.g('hp')))::jsonb; l jsonb := pg_temp.as(u, 'select payment_requests_list(''{"group": "done"}'')::text')::jsonb;
begin
  return concat_ws(' / ', coalesce(jsonb_path_query_first(l, '$.rows[*] ? (@.id == $id).total', jsonb_build_object('id', pg_temp.g('hp'))) #>> '{}', '-'), concat_ws(' ', coalesce(d #>> '{request,amount}', '-'), coalesce(d #>> '{request,tax_amount}', '-')),
    coalesce(d #>> '{steps,0,tax_amount}', '-'), (select string_agg(coalesce(nullif(e #> array['data', k], 'null') #>> '{}', '-'), ' ' order by k) from jsonb_array_elements(d -> 'events') e, unnest(array['amount', 'lines', 'tax_amount', 'withheld_amount']) k where e ->> 'kind' = 'tax_chosen'),
    coalesce(d ->> 'paid_amount', '-'), coalesce(nullif(d -> 'order_comparison', 'null')::text, '-'));
end $$;
-- The words and the details of a refusal.
create function pg_temp.said(u text, q text) returns text language plpgsql as $$ declare d text; begin perform pg_temp.act(pg_temp.i(u)); execute q; return null;
exception when others then get stacked diagnostics d = pg_exception_detail; perform pg_temp.act(null); return concat_ws(' ', sqlerrm, d); end $$;
select is(pg_temp.amounts('a6') not like '-%', true, 'without the setting every reader reads the amounts');
-- The list shows what the supplier asks for: the tax is added to an amount before tax, and it is inside an inclusive amount.
create function pg_temp.total(f jsonb) returns text language plpgsql as $$
declare v uuid := pg_temp.on('c1', f); begin return jsonb_path_query_first(pg_temp.as('a5', 'select payment_requests_list(''{"status": "draft"}'')::text')::jsonb, '$.rows[*] ? (@.id == $id).total', jsonb_build_object('id', v)) #>> '{}'; end $$;
select is(pg_temp.total(f), t, 'the total of the list with the amounts ' || f::text) from (values
  ('{"amount": 100, "tax_treatment": "exclusive", "tax_amount": 11}'::jsonb, '111.00'), ('{"amount": 100, "tax_treatment": "inclusive", "tax_amount": 11}', '100.00'),
  ('{"amount": 100, "tax_treatment": "exclusive", "tax_amount": 0}', '100.00'), ('{"amount": null}', null)) x(f, t);
update organizations set hide_prices_from_requesters = true where id = pg_temp.i('0a');
select is(pg_temp.amounts('a6'), '- / - - / - / - - - - / - / -', 'a reader who may not see prices gets null for each amount in the list, the detail and its events');
select is(pg_temp.as('a6', format('select concat_ws('' '', r #>> ''{steps,0,tax_type}'', r #> ''{steps,0}'' ? ''facts_hash'', r #>> ''{steps,0,facts_hash}'', r #>> ''{request,currency}'') from payment_request_detail(%L) r', pg_temp.g('hp'))), 'pph23 t IDR', 'and still reads the rest');
select is(pg_temp.amounts('a5'), '100.00 / 100.00 10.00 / 2.00 / 100 [{"rate": 100}] 2 2 / 40.00 / -', 'the requester reads the amounts of the own request, and nothing of the purchase');
update payment_request_readers set user_id = pg_temp.i('ab') where request_id = pg_temp.g('hp')::uuid and reason = 'holder' and user_id = pg_temp.i('a3');
delete from built_in_role_capabilities where role_key = 'project_administrator' and capability = 'sees_prices';
select is(pg_temp.said('a5', format('select payment_request_send(%L)', pg_temp.on('c1', '{"amount": 5000}'))), 'PR_ABOVE_APPROVED: the bills of the purchase would be above its approved amount ' || jsonb_build_object('procurement_id', pg_temp.i('c1'))::text, 'the refusal above the approved amount gives no amount to a person who may not see prices');
select is(pg_temp.amounts('ab'), pg_temp.amounts('a5'), 'a person who held a step reads the amounts of that request, and nothing of the purchase');
select is(pg_temp.amounts('a4') like '100.00 / 100.00 10.00 / 2.00 / 100 [{"rate": 100}] 2 2 / 40.00 / %', true, 'Finance reads the amounts');
select is(pg_temp.as('a5', format('select c ? %L and c->>%1$L is null from (select payment_request_context(%L)->''purchase'' c) x', k, pg_temp.i('c1'))), 'true', 'a person who may not see prices gets no ' || k) from unnest(array['approved_total', 'billed_total']) k;
-- A storekeeper who counts deliveries without prices may not see them either, also while the setting is off.
update organizations set hide_prices_from_requesters = false where id = pg_temp.i('0a');
insert into order_receiving_settings (org_id, enabled) values (pg_temp.i('0a'), true);
update profiles set built_in_role = 'storekeeper' where id in (pg_temp.i('a6'), pg_temp.i('a5'));
select is(pg_temp.amounts('a6'), '- / - - / - / - - - - / - / -', 'the counting storekeeper who reads the request gets no amount');
select is(pg_temp.as('a5', format('select c ? %L and c->>%1$L is null from (select payment_request_context(%L)->''purchase'' c) x', k, pg_temp.i('c1'))), 'true', 'the counting storekeeper gets no ' || k) from unnest(array['approved_total', 'billed_total']) k;

select * from finish();
rollback;
