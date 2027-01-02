-- 3250_payment_list_security.test.sql. Migration under test: 3250_payment_list_security.sql.
-- Who reads the rows of a payment list: Finance, Executive and Admin read each list, the decider and the sender read their own, nobody else reads one.
-- No client role writes a row. MUTATION NOTES (break the tagged line in 3250; the named assertion must go red; restore):
--   mut:pl_sec_org ......... 'Finance of another organisation reads nothing'
--   mut:pl_sec_active ...... 'a disabled member reads nothing'
--   mut:pl_sec_prices ...... 'a decider from whom prices are hidden reads nothing'
--   mut:pl_sec_line_prices . 'a line names the price rule itself, whatever the other rules of the line admit'
--   mut:pl_sec_role ........ 'Finance, Executive and Admin read every list'
--   mut:pl_sec_named ....... 'a former Executive reads the list that they decide and no other'
--   mut:pl_sec_opm ......... 'an Operational Manager reads no list, also not one that they decided in an earlier role'
begin;
create extension if not exists pgtap;
select no_plan();

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32500000-0000-0000-0000-00000000' || s)::uuid $$;
-- The SQLSTATE of a statement, with the code of a payment request refusal, or ok. A statement that succeeds stays.
create function pg_temp.st(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate || case when sqlerrm ~ '^PR_' then ' ' || split_part(sqlerrm, ':', 1) else '' end; end $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;

-- ── people, organisations, purchases, bills and claims ─────────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('000a'), 'PL Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('000b'), 'PL Other', 'IDR', 'UTC', true);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('000a'), pg_temp.i('000b'));
insert into auth.users (id, email) select pg_temp.i('00' || k), 'pl3250-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i('00' || k), pg_temp.i(o), n, 'pl3250-' || k || '@example.com', r::user_role, s::profile_status, b from (values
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

insert into payment_lists (id, org_id, title, status, created_by, sender_id, decider_id, sent_at) values
  (pg_temp.i('0701'), pg_temp.i('000a'), 'First',  'sent',  pg_temp.i('00a4'), pg_temp.i('00a4'), pg_temp.i('00a2'), now()),
  (pg_temp.i('0702'), pg_temp.i('000a'), 'Second', 'draft', pg_temp.i('00a4'), null, null, null),
  (pg_temp.i('0703'), pg_temp.i('000b'), 'Other',  'draft', pg_temp.i('00b1'), null, null, null);
insert into payment_list_lines (id, org_id, list_id, source_kind, source_id, position) values
  (pg_temp.i('0601'), pg_temp.i('000a'), pg_temp.i('0701'), 'claim', pg_temp.i('0801'), 1),
  (pg_temp.i('0602'), pg_temp.i('000a'), pg_temp.i('0702'), 'bill',  pg_temp.i('0e01'), 1),
  (pg_temp.i('0603'), pg_temp.i('000b'), pg_temp.i('0703'), 'bill',  pg_temp.i('0e0b'), 1);
insert into payment_list_events (org_id, list_id, kind) select org_id, id, 'created' from payment_lists where org_id in (pg_temp.i('000a'), pg_temp.i('000b'));

-- What a person reads in each of the three tables, as the titles of the lists.
create function pg_temp.reads(u text) returns text language plpgsql as $$
declare a text; b text; c text;
begin
  perform pg_temp.act(u); set local role authenticated;
  select coalesce(string_agg(l.title, ',' order by l.title), '-') into a from payment_lists l;
  select coalesce(string_agg(right(l.id::text, 4), ',' order by l.id), '-') into b from payment_list_lines l;
  select count(*)::text into c from payment_list_events;
  reset role; return a || ' | ' || b || ' | ' || c;
end $$;
select is(pg_temp.reads(u), 'First,Second | 0601,0602 | 2', 'Finance, Executive and Admin read every list (' || u || ')') from unnest(array['00a1', '00a2', '00a4', '00a6', '00a7']) u;
select is(pg_temp.reads('00b1'), 'Other | 0603 | 1', 'Finance of another organisation reads nothing of this one');
select is(pg_temp.reads('00a3'), '- | - | 0', 'a Project Manager reads nothing');
select is(pg_temp.reads('00a5'), '- | - | 0', 'the requester of a line reads nothing');
select is(pg_temp.reads('00a8'), '- | - | 0', 'a field account reads nothing');
select is(pg_temp.reads('00a9'), '- | - | 0', 'a disabled member reads nothing');
update profiles set role = 'Engineer' where id = pg_temp.i('00a2');
select is(pg_temp.reads('00a2'), 'First | 0601 | 1', 'a former Executive reads the list that they decide and no other');
select pg_temp.act(null);
update profiles set role = 'Project Manager', built_in_role = 'operational_manager' where id = pg_temp.i('00a2');
select is(pg_temp.reads('00a2'), '- | - | 0', 'an Operational Manager reads no list, also not one that they decided in an earlier role');
select pg_temp.act(null);
update profiles set role = 'Engineer', built_in_role = null where id = pg_temp.i('00a2');
update organizations set hide_prices_from_requesters = true where id = pg_temp.i('000a');
select is(pg_temp.reads('00a2'), '- | - | 0', 'a decider from whom prices are hidden reads nothing');
select is(pg_temp.reads('00a4'), 'First,Second | 0601,0602 | 2', 'Finance still reads every list when prices are hidden from requesters');
select pg_temp.act(null);
create policy probe_every_line on payment_list_lines for select to authenticated using (true);
select is(pg_temp.reads('00a2'), '- | - | 0', 'a line names the price rule itself, whatever the other rules of the line admit');
select is(pg_temp.reads('00a4'), 'First,Second | 0601,0602,0603 | 2', 'and that rule holds no line back from a person who sees prices');
select pg_temp.act(null);
drop policy probe_every_line on payment_list_lines;
set local role anon;
select throws_ok('select 1 from payment_lists', '42501', null, 'a visitor reads nothing');
reset role;

-- A direct write is refused for everybody, also for an Admin.
create function pg_temp.writes(q text) returns text language plpgsql as $$
declare r text; begin perform pg_temp.act('00a1'); set local role authenticated; r := pg_temp.st(q); reset role; return r; end $$;
select is(pg_temp.writes(format(v.q, t)), '42501', format('an Admin cannot %s %s directly', v.w, t))
  from unnest(array['payment_lists', 'payment_list_lines', 'payment_list_events']) t
 cross join (values ('insert into', 'insert into %I default values'), ('update', 'update %I set org_id = org_id'), ('delete from', 'delete from %I')) v(w, q);

select * from finish();
rollback;
