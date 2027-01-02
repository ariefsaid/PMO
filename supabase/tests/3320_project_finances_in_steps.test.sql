-- 3320_project_finances_in_steps.test.sql — the steps of the project finances give the figures of the separate reads. Migration under test: 3320.
-- The steps hand their values over in variables. So each part of the answer must equal the read that it comes from, with labour counted or not.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3320: leave out `|| coalesce(v_labour, ...)`, or drop mut:labour_key ... 'PFS-002 ...'
--   3320: drop mut:link_used_category ..................................... 'PFS-003 ...'
--   3320: write null for v_cash ........................................... 'PFS-004 ...'
\set pfx 3320
begin;
create extension if not exists pgtap;
select plan(15);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
set local session_replication_role = replica;
insert into companies (id, org_id, name, type) values (pg_temp.lid('c8'), pg_temp.lid('a'), 'Customer', 'Client');
insert into sales_invoices (id, org_id, project_id, customer_id, si_number, invoice_date, amount, tax_amount, tax_treatment, currency, status, erp_docstatus)
  values (pg_temp.lid('5e1'), pg_temp.lid('a'), pg_temp.lid('c1'), pg_temp.lid('c8'), 'SI-1', '2026-10-20', 1000000, 0, 'exclusive', 'IDR', 'Paid', 1);
insert into incoming_payments (id, org_id, customer_id, sales_invoice_id, ip_number, date, amount, status, currency, received_amount, withheld_amount, pmo_native, erp_docstatus, allocation_details)
  values (pg_temp.lid('5e2'), pg_temp.lid('a'), pg_temp.lid('c8'), pg_temp.lid('5e1'), 'IP-1', '2026-10-21', 400000.00, 'Paid', 'IDR', 400000.00, 0, false, 1,
          jsonb_build_array(jsonb_build_object('invoice_id', pg_temp.lid('5e1'), 'invoice_number', null, 'amount', '400000.00', 'currency', 'IDR')));
set local session_replication_role = origin;
-- one line for each project and part where the finances and the separate read differ
create function pg_temp.differs(p_part text) returns text language sql stable as $$
  select case p_part
    when 'spending' then $q$ select p::text from unnest(%1$s) p where
        (select jsonb_object_agg(c->>'category', c->>'amount') from jsonb_array_elements(get_project_finances(p) #> '{actuals,categories}') c)
          is distinct from (select jsonb_object_agg(x.category, x.actuals_to_date::text) from project_finance_actuals(p) x where x.category is not null)
        or (get_project_finances(p) #>> '{actuals,total}')::numeric is distinct from (select case when count(*) = count(x.actuals_to_date) then sum(x.actuals_to_date) end from project_finance_actuals(p) x) $q$
    when 'labour' then $q$ select p::text from unnest(%1$s) p where get_project_finances(p) #>> '{actuals,labour}' is distinct from
        (select jsonb_build_object('from', k.count_from, 'amount', round(k.amount, 2)::text, 'hours', k.hours::text, 'unpriced_hours', k.unpriced_hours::text, 'unknown', k.amount is null)::text
           from project_labour_cost(array[p], null, null) k) $q$
    when 'orders' then $q$ select p::text from unnest(%1$s) p where
        (select jsonb_object_agg(c->>'category', c->>'claims_on_orders') from jsonb_array_elements(get_project_finances(p) #> '{actuals,categories}') c where c ? 'claims_on_orders')
          is distinct from (select jsonb_object_agg(k.category, k.amount::text) from claims_on_open_orders(array[p]) k) $q$ end $$;
create function pg_temp.parts(p_state text) returns setof text language sql as $$
  select is_empty(format('select pg_temp.as_user(%L, %L)', u, format(pg_temp.differs(d.part), format('%L::uuid[]', array(select pg_temp.lid(c) from unnest(array['c1','c2','c3','c4','c5']) c where u = 'a1' or c <> 'c5')))),
                  d.id || ' ' || d.part || ' as ' || u || ', ' || p_state)
    from (values ('PFS-001', 'spending'), ('PFS-002', 'labour'), ('PFS-003', 'orders')) d(id, part) cross join unnest(array['a1', 'a4']) u $$;
select pg_temp.parts('labour not counted');
select pg_temp.count_from('2026-10-01');
-- with figures to compare: labour counts now, and claim 92 of c2 is on an open order
select is((select r from pg_temp.as_user('a1', format($q$ select concat_ws(' ', (get_project_finances(%L) #>> '{actuals,labour,amount}')::numeric > 0,
    (select c->>'claims_on_orders' from jsonb_array_elements(get_project_finances(%L) #> '{actuals,categories}') c where c->>'category' = 'Materials')) $q$, pg_temp.lid('c1'), pg_temp.lid('c2'))) r),
  't 55555.55', 'PFS-002 PFS-003 labour and the claims on open orders are there');
select pg_temp.parts('labour counted');
select is((select r from pg_temp.as_user('a2', format($q$ select get_project_finances(%L)->>'cash_received' $q$, pg_temp.lid('c1'))) r)::jsonb,
  '{"state": "known", "buckets": [{"amount": "400000.00", "currency": "IDR"}], "receipt_count": 1}'::jsonb, 'PFS-004 the cash of a receipt, as Finance');
select results_eq($q$ select u || ' ' || left(r, 5) from unnest(array['a7', 'a8', 'a9', 'b1']) u, pg_temp.as_user(u, format('select get_project_finances(%L)::text', pg_temp.lid('c1'))) r order by 1 $q$,
  array['a7 42501', 'a8 42501', 'a9 42501', 'b1 P0002'], 'PFS-005 an Engineer, a light account, a person who left and another organisation are refused, as before');
select * from finish();
rollback;
