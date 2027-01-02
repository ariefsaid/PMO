-- 3352: one function adds the valid bills of a purchase. The room of a payment request and the ceiling of a payment both ask it.
-- Mutations in 3352: each of mut:sum_cancelled, mut:sum_amended and mut:sum_linked -> 'the sum of every kind of bill'.
begin;
create extension if not exists pgtap;
select plan(12);
create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('33520000-0000-0000-0000-' || lpad(s, 12, '0'))::uuid $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('0a'), 'One rule', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('0b'), 'Other', 'IDR', 'UTC', true);
insert into auth.users (id, email) select pg_temp.i(k), '3352-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i(k), pg_temp.i(o), 'Person ' || k, '3352-' || k || '@example.com', r::user_role, s::profile_status, b from (values
  ('a1', '0a', 'Admin', 'active', null), ('a2', '0a', 'Executive', 'active', null), ('a3', '0a', 'Project Manager', 'active', null),
  ('a4', '0a', 'Finance', 'active', null), ('a5', '0a', 'Engineer', 'active', null), ('a6', '0a', 'Finance', 'active', null),
  ('a8', '0a', 'Engineer', 'active', 'field_user'), ('a9', '0a', 'Finance', 'disabled', null), ('b1', '0b', 'Finance', 'active', null)) x(k, o, r, s, b);
insert into procurements (id, org_id, code, title, requested_by_id, status, total_value, approved_total_value, pr_number, currency)
select pg_temp.i(k), pg_temp.i('0a'), 'B-' || k, t, pg_temp.i('a5'), 'Vendor Invoiced', 500, ap, 'PR-' || k, 'IDR' from (values
  ('d1', 'Every kind of bill', 400), ('d2', 'No bill', 400), ('d3', 'Only a voided bill', 400), ('d4', 'Above', 50), ('d5', 'No approved amount', null), ('d6', 'Other currency', 400)) x(k, t, ap);
insert into procurement_invoices (id, org_id, procurement_id, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount, vi_number, erp_docstatus, erp_cancelled_at, erp_amended_from, voided_at, void_reason, voided_by)
select pg_temp.i(k), pg_temp.i('0a'), pg_temp.i(p), 'INV-' || k, 'Received', '2026-01-01', a, c, tt, t, vi, ds, case when ca or vo then now() end, am,
       case when vo then now() end, case when vo then 'Wrong bill' end, case when vo then pg_temp.i('a4') end from (values
  ('e1', 'd1', 111, 'IDR', 'inclusive', 11, null,   null, false, null,   false), ('e2', 'd1', 50,  'IDR', 'exclusive', 5, null,   1,    false, null,   false),
  ('e3', 'd1', 7,   'IDR', 'inclusive', 0,  null,   2,    false, null,   false), ('e4', 'd1', 9,   'IDR', 'inclusive', 0, null,   1,    true,  null,   false),
  ('e5', 'd1', 30,  'IDR', 'inclusive', 0,  'VI-1', 1,    false, null,   false), ('e6', 'd1', 20,  'IDR', 'inclusive', 0, 'VI-2', 1,    false, 'VI-1', false),
  ('e7', 'd1', 4,   'IDR', 'inclusive', 0,  null,   null, false, null,   true),
  ('e8', 'd3', 60,  'IDR', 'inclusive', 0,  null,   null, false, null,   true),  ('e9', 'd4', 60,  'IDR', 'inclusive', 0, null,   null, false, null,   false),
  ('ea', 'd5', 60,  'IDR', 'inclusive', 0,  null,   null, false, null,   false), ('eb', 'd6', 60,  'USD', 'inclusive', 0, null,   null, false, null,   false)
) x(k, p, a, c, tt, t, vi, ds, ca, am, vo);
insert into erp_purchase_documents (id, org_id, erp_doctype, erp_name, currency, net_total, grand_total, outstanding_amount, erp_docstatus, erp_modified) values
  (pg_temp.i('f1'), pg_temp.i('0a'), 'Purchase Invoice', 'PINV-1', 'IDR', 100,  111, 0, 1, '1'), (pg_temp.i('f2'), pg_temp.i('0a'), 'Purchase Invoice', 'PINV-2', 'IDR', null, 6, 0, 1, '1'),
  (pg_temp.i('f3'), pg_temp.i('0a'), 'Purchase Invoice', 'PINV-3', 'IDR', 1000, 1000, 0, 2, '1'), (pg_temp.i('f4'), pg_temp.i('0a'), 'Purchase Order', 'PO-1', 'IDR', 1000, 1000, 0, 1, '1');
insert into procurement_erp_links (org_id, procurement_id, erp_purchase_document_id) select pg_temp.i('0a'), pg_temp.i('d1'), pg_temp.i(k) from unnest(array['f1', 'f2', 'f3', 'f4']) k;
set local session_replication_role = origin;
create function pg_temp.both(u text, p text) returns text language plpgsql as $$
begin
  perform pg_temp.act(u);
  return trim_scale(payment_request_live_bill_net(pg_temp.i(p))) || ' / ' || coalesce((select concat_ws(' ', trim_scale(billed_net), ok, reason) from procurement_payment_within_ceiling(pg_temp.i(p))), 'no answer');
end $$;
-- 100 + 50 + 20 + 100 + 6 = 276. Out: the cancelled bills, the replaced one, the voided one, the cancelled linked one and the linked order.
select is(pg_temp.both('a4', 'd1'), '276 / 276 t', 'the sum of every kind of bill');
select is(pg_temp.both('a4', 'd2'), '0 / 500 f vendor bill exceeds approved amount', 'without a bill the ceiling takes the value of the purchase, and the sum is zero');
select is(pg_temp.both('a4', 'd3'), '0 / 500 f vendor bill exceeds approved amount', 'a voided bill counts as no bill');
select is(pg_temp.both('a4', 'd4'), '60 / 60 f vendor bill exceeds approved amount', 'a bill above the approved amount');
select is(pg_temp.both('a4', 'd5'), '60 / 60 f approved amount is missing', 'a purchase without an approved amount');
select is(pg_temp.both('a4', 'd6'), '60 / f bill currency differs from procurement currency', 'a bill in another currency');
select is(pg_temp.both('a5', 'd1'), '276 / no answer', 'the ceiling keeps its check of the caller');
select is(pg_temp.both('b1', 'd1'), '276 / no answer', 'and of the organisation');
select is(pg_temp.both('a9', 'd1'), '276 / no answer', 'and of a person who left');
select is(has_function_privilege(r, 'public.purchase_bill_sums(uuid)', 'execute'), false, r || ' cannot ask the sum directly') from unnest(array['anon', 'authenticated', 'service_role']) r;
select * from finish();
rollback;
