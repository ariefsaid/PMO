-- 3380: for a whole organisation, supplier_open_balances leaves out first the purchases that can owe nothing.
-- What can break: a purchase with a debt is left out, because its bill looks paid (another currency, a scheduled or cancelled payment, a part payment), because a
-- document of the accounting system adds to it, or because its state lists it without a debt. Then the home list and the supplier totals show too little.
-- For one supplier nothing is left out first. So the answers for each supplier together must be the answer for the whole organisation, for every role.
-- The same rows are also given as fixed figures, and 3372 compares both reads with the earlier bodies.
-- MUTATION NOTES (break the line tagged in 3380; the named assertion must go red; restore):
--   mut:due_paid_bill (the amount or the currency left out) ....... 'each purchase owes the expected amount', 'the whole organisation is the sum of its suppliers'
--   mut:due_paid_only (the state or a cancelled payment left in)  'each purchase owes the expected amount'
--   mut:due_linked (the linked documents removed) ............... 'each purchase owes the expected amount'
--   mut:due_invoiced (the state removed) ........................ 'each purchase owes the expected amount'
--   the filter on due removed from purchase ..................... 'the plan reads only the purchases that can owe'
begin;
create extension if not exists pgtap;
select plan(8);

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select md5('3380-' || s)::uuid $$;
insert into organizations (id, name, default_currency) values (pg_temp.i('a'), '3380 A', 'IDR'), (pg_temp.i('b'), '3380 B', 'IDR');
insert into auth.users (id, email) select pg_temp.i(k), '3380-' || k || '@example.test' from unnest(array['ad', 'ex', 'fi', 'pm', 'en', 'bf']) k;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status)
  select pg_temp.i(k), pg_temp.i(o), k, '3380-' || k || '@example.test', r::user_role, 'active'
    from (values ('ad', 'a', 'Admin'), ('ex', 'a', 'Executive'), ('fi', 'a', 'Finance'), ('pm', 'a', 'Project Manager'), ('en', 'a', 'Engineer'), ('bf', 'b', 'Finance')) x(k, o, r);
insert into companies (id, org_id, name, type) select pg_temp.i('v' || n), pg_temp.i('a'), 'Vendor ' || n, 'Vendor' from generate_series(0, 2) n;

-- One row for each way a purchase can owe or not owe. A bill is 100 before tax. want is the amount it owes, or null when the purchase is not in the list.
create temp table sample (k text primary key, status text, want text, n serial);
insert into sample (k, status, want) values
  ('paid whole', 'Paid', null),            ('paid too much', 'Paid', null),          ('paid in two parts', 'Paid', null),      ('paid in part', 'Paid', '60'),
  ('paid in dollars', 'Paid', '100'),      ('payment scheduled', 'Paid', '100'),     ('payment cancelled', 'Paid', '100'),     ('payment undone', 'Paid', '100'),
  ('payment without bill', 'Paid', null),  ('part without bill', 'Paid', '70'),      ('no payment', 'Ordered', '100'),         ('no bill', 'Ordered', null),
  ('tax on top', 'Paid', '11'),            ('tax withheld', 'Paid', null),           ('deduction', 'Paid', null),              ('bill without amount', 'Paid', null),
  ('invoiced and paid', 'Vendor Invoiced', '0'), ('invoiced without bill', 'Vendor Invoiced', '-'), ('invoiced without amount', 'Vendor Invoiced', '-'),
  ('linked bill', 'Paid', '40'),           ('linked bill alone', 'Ordered', '25'),   ('bill voided', 'Paid', null),            ('purchase cancelled', 'Cancelled', null),
  ('one of two bills', 'Paid', '100');
insert into procurements (id, org_id, title, requested_by_id, vendor_id, status, total_value, currency)
  select pg_temp.i(k), pg_temp.i('a'), k, pg_temp.i('en'), pg_temp.i('v' || n % 3), status::procurement_status, 1000, 'IDR' from sample;
insert into procurement_invoices (id, org_id, procurement_id, invoice_date, currency, amount, tax_treatment, tax_amount, withheld_amount, deduction_amount, voided_at, erp_cancelled_at, voided_by, void_reason, status)
  select pg_temp.i('bill ' || k), pg_temp.i('a'), pg_temp.i(k), date '2026-03-01', 'IDR', case when k like '%without amount' then null else 100 end,
         case when k = 'tax on top' then 'exclusive' else 'inclusive' end, 11, case when k = 'tax withheld' then 2 else 0 end, case when k = 'deduction' then 5 else 0 end,
         case when k = 'bill voided' then now() end, case when k = 'bill voided' then now() end, case when k = 'bill voided' then pg_temp.i('fi') end, case when k = 'bill voided' then 'Wrong bill' end, 'Received'
    from sample where k not in ('no bill', 'invoiced without bill', 'linked bill alone');
insert into procurement_invoices (id, org_id, procurement_id, invoice_date, currency, amount, tax_treatment, tax_amount, status)
  values (pg_temp.i('second bill'), pg_temp.i('a'), pg_temp.i('one of two bills'), date '2026-03-02', 'IDR', 100, 'inclusive', 0, 'Received');
insert into payments (id, org_id, procurement_id, invoice_id, currency, amount, status, erp_docstatus, erp_cancelled_at, date)
  select pg_temp.i('pay ' || k || part), pg_temp.i('a'), pg_temp.i(k), case when k not like '%without bill' then pg_temp.i('bill ' || k) end, case when k = 'paid in dollars' then 'USD' else 'IDR' end,
         case k when 'paid in two parts' then 50 when 'paid in part' then 40 when 'part without bill' then 30 when 'paid too much' then 130 when 'tax withheld' then 98 when 'deduction' then 95 else 100 end,
         case when k = 'payment scheduled' then 'Scheduled' else 'Paid' end, case when k = 'payment cancelled' then 2 end, case when k = 'payment undone' then now() end, date '2026-04-01'
    from sample, generate_series(1, 2) part
   where (part = 1 or k = 'paid in two parts') and k not in ('no payment', 'no bill', 'invoiced without bill', 'linked bill alone', 'bill voided');
insert into erp_purchase_documents (id, org_id, erp_doctype, erp_name, erp_docstatus, currency, grand_total, outstanding_amount, pmo_owned, erp_modified)
  select pg_temp.i('doc ' || k), pg_temp.i('a'), 'Purchase Invoice', '3380-' || k, 1, 'IDR', 40, 25, false, now() from sample where k like 'linked%';
insert into procurement_erp_links (id, org_id, procurement_id, erp_purchase_document_id) select pg_temp.i('link ' || k), pg_temp.i('a'), pg_temp.i(k), pg_temp.i('doc ' || k) from sample where k like 'linked%';
-- 3,000 finished purchases, each with one bill and one payment that covers it. They are the large part of a real organisation.
insert into procurements (id, org_id, title, requested_by_id, vendor_id, status, total_value, currency)
  select pg_temp.i('old' || n), pg_temp.i('a'), 'Old ' || n, pg_temp.i('en'), pg_temp.i('v' || n % 3), 'Paid', 1000, 'IDR' from generate_series(1, 3000) n;
insert into procurement_invoices (id, org_id, procurement_id, invoice_date, currency, amount, tax_treatment, tax_amount, status)
  select pg_temp.i('old bill' || n), pg_temp.i('a'), pg_temp.i('old' || n), date '2026-01-01', 'IDR', 100 + n, 'inclusive', 0, 'Paid' from generate_series(1, 3000) n;
insert into payments (id, org_id, procurement_id, invoice_id, currency, amount, status, date)
  select pg_temp.i('old pay' || n), pg_temp.i('a'), pg_temp.i('old' || n), pg_temp.i('old bill' || n), 'IDR', 100 + n, 'Paid', date '2026-02-01' from generate_series(1, 3000) n;
set local session_replication_role = origin;
analyze procurements; analyze procurement_invoices; analyze payments; analyze erp_purchase_documents; analyze procurement_erp_links;

-- The answer of one person through the client role, as text, so the scale of each figure is compared too.
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text, true) $$;
create function pg_temp.answer(u text, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(u); set local role authenticated;
  execute 'select count(*) || '' '' || coalesce(string_agg(x::text, '';'' order by x::text), '''') from (' || q || ') x' into v;
  reset role; return v;
end $$;
create function pg_temp.owes() returns table (k text, unpaid text) language plpgsql as $$
begin
  perform pg_temp.act('fi'); set local role authenticated;
  return query select p.title::text, coalesce(trim_scale(b.unpaid)::text, '-') from public.supplier_open_balances() b join public.procurements p on p.id = b.procurement_id;
  reset role;
end $$;
create temp table got as select * from pg_temp.owes();
select is((select string_agg(coalesce(s.k, g.k) || ': ' || coalesce(g.unpaid, 'not listed') || ' and not ' || coalesce(s.want, 'not listed'), ', ' order by coalesce(s.k, g.k))
             from sample s full join got g on g.k = s.k where s.want is distinct from g.unpaid), null, 'each purchase owes the expected amount, or is not listed');
create temp table seen as
select k, pg_temp.answer(k, 'select * from public.supplier_open_balances()') as whole,
       pg_temp.answer(k, format('select b.* from unnest(%L::uuid[]) v, public.supplier_open_balances(v) b', array[pg_temp.i('v0'), pg_temp.i('v1'), pg_temp.i('v2')])) as by_supplier
  from unnest(array['ad', 'ex', 'fi', 'pm', 'en', 'bf']) k;
select is((select string_agg(k, ', ') from seen where whole is distinct from by_supplier), null, 'the whole organisation is the sum of its suppliers, for every role');
select is((select split_part(whole, ' ', 1) from seen where k = 'bf'), '0', 'Finance of another organisation sees none of these purchases');

-- A bill with no value in one of its parts has no known cost, so no payment covers it.
select results_eq($$ select trim_scale(public.payment_bill_net(a, t, x, w, d)) from (values (100, 'inclusive', 11, 2, 3), (100, 'exclusive', 11, 2, 3), (null, 'inclusive', 11, 2, 3), (-100, 'exclusive', -11, 0, 0)) v(a, t, x, w, d) $$,
  array[95, 106, null, -111]::numeric[], 'the net of a bill is its amount, with tax on top, without withheld tax and deductions');

-- The rows of the part that chooses the purchases, in the plan that the function gets: one plan, made before its values are known.
create function pg_temp.chosen() returns numeric language plpgsql as $$
declare v json; n numeric;
begin
  perform pg_temp.act('fi'); set local role authenticated; set local plan_cache_mode = force_generic_plan;
  execute 'prepare counted(uuid) as ' || replace((select prosrc from pg_proc where oid = 'public.supplier_open_balances(uuid)'::regprocedure), 'p_vendor', '$1');
  execute 'explain (analyze, timing off, format json) execute counted(null)' into v;
  deallocate counted; reset plan_cache_mode; reset role;
  select max((m ->> 'Actual Rows')::numeric) into n from jsonb_path_query(v::jsonb, 'strict $.**') m where jsonb_typeof(m) = 'object' and m ->> 'Subplan Name' = 'CTE purchase';
  return n;
end $$;
select cmp_ok(pg_temp.chosen(), '<', 50::numeric, 'the plan reads only the purchases that can owe, and not the 3,000 that are paid');

select ok((select not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp'] from pg_proc p where p.oid = 'public.supplier_open_balances(uuid)'::regprocedure), 'the read keeps the rights of the caller');
select ok((select not p.prosecdef and p.provolatile = 'i' and p.proconfig is null from pg_proc p where p.oid = 'public.payment_bill_net(numeric,text,numeric,numeric,numeric)'::regprocedure),
  'the sum of a bill is a plain sum that the planner can put in place');
select ok(has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute') and not has_function_privilege('anon', f, 'execute'), 'signed-in people may use the sum, others may not')
  from (values ('public.payment_bill_net(numeric,text,numeric,numeric,numeric)')) x(f);
select * from finish();
rollback;
