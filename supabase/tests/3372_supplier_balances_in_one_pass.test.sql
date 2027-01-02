-- 3372: the supplier balances are added up in one pass, and no part compares each purchase with each other purchase.
-- What can break: a payment reaches another bill, currency or purchase; a payment without a bill skips the oldest bill; an unknown amount becomes zero;
-- or the join of the parts comes back, which a large organisation pays for with the square of its purchases.
-- The bodies of 3235 and 3253 are kept below for the comparison (_was_3372_*), word for word but for their names.
-- MUTATION NOTES (break the line in 3372; the named assertion must go red; restore):
--   the window of own without e.currency ......... 'each bill ... as the earlier body'
--   the filter (where o.id is null) removed ...... 'each bill ... as the earlier body'
--   the join of the parts restored ............... 'the plan of ... compares no purchase with all others'
begin;
create extension if not exists pgtap;
select plan(9);

create function public._was_3372_open_amounts(p_org uuid, p_purchases uuid[])
 RETURNS TABLE(invoice_id uuid, procurement_id uuid, open_amount numeric, net_amount numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with bill as materialized (
    select i.id, i.procurement_id, i.invoice_date, i.currency,
           i.amount + case when i.tax_treatment = 'exclusive' then i.tax_amount else 0 end                                            -- mut:pl_open_gross
             - i.withheld_amount                                                                                                      -- mut:pl_open_withheld
             - i.deduction_amount as net                                                                                              -- mut:pl_open_deduction
      from public.procurement_invoices i
     where i.procurement_id = any (p_purchases) and i.org_id = p_org
       and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null),                                 -- mut:pl_open_live
  paid as materialized (
    select y.procurement_id, y.invoice_id, y.currency, sum(y.amount) as amount from (
      select y.procurement_id, y.invoice_id, y.currency, y.amount
        from public.payments y
       where y.procurement_id = any (p_purchases) and y.org_id = p_org and y.status = 'Paid'                                          -- mut:pl_open_paid_only
         and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null
      union all
      select l.procurement_id, null, coalesce(d.currency, p.currency), d.grand_total
        from public.procurement_erp_links l
        join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
        join public.procurements p on p.id = l.procurement_id
       where l.procurement_id = any (p_purchases) and l.org_id = p_org
         and d.erp_doctype = 'Payment Entry' and d.erp_docstatus = 1 and not d.pmo_owned) y                                           -- mut:pl_open_linked
     group by y.procurement_id, y.invoice_id, y.currency),
  own as (
    select b.*, greatest(b.net - coalesce(p.amount, 0), 0) as rest
      from bill b left join paid p on p.invoice_id = b.id and p.currency = b.currency),
  queue as (
    select o.*, coalesce(sum(o.rest) over (partition by o.procurement_id, o.currency order by o.invoice_date nulls last, o.id         -- mut:pl_open_fifo
                                           rows between unbounded preceding and 1 preceding), 0) as before
      from own o)
  select q.id, q.procurement_id, q.rest - least(q.rest, greatest(coalesce(u.amount, 0) - q.before, 0)), q.net                          -- mut:pl_open_unnamed
    from queue q left join paid u on u.invoice_id is null and u.procurement_id = q.procurement_id and u.currency = q.currency
$function$;

create function public._was_3372_supplier(p_vendor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(procurement_id uuid, currency text, bill_count integer, first_bill_date date, unpaid numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with purchase as materialized (
    select p.id, p.currency, p.status from public.procurements p
     where p.org_id = (select public.auth_org_id()) and p.status not in ('Cancelled', 'Rejected')                                     -- mut:owed_state
       and (p_vendor is null or p.vendor_id = p_vendor)),
  own as materialized (
    select i.procurement_id as id, count(*)::int as n, bool_or(i.amount is null) as missing, min(i.invoice_date) as first_date
      from public.procurement_invoices_masked i join purchase p on p.id = i.procurement_id
     where i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id),
  opened as (
    select o.procurement_id as id, sum(o.open_amount) as open_amount, sum(o.net_amount) as net_amount
      from public._was_3372_open_amounts((select public.auth_org_id()), array(select b.id from own b)) o group by o.procurement_id),
  paid as (
    select y.procurement_id as id, bool_or(y.amount is null) as missing, sum(y.amount) as amount
      from public.payments_masked y join own b on b.id = y.procurement_id
     where y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null
     group by y.procurement_id),
  linked as (
    select d.procurement_id as id,
           count(*) filter (where d.erp_doctype = 'Purchase Invoice') as n,
           bool_or(d.grand_total is null) filter (where d.erp_doctype in ('Purchase Invoice', 'Payment Entry')) as missing,
           sum(d.grand_total) filter (where d.erp_doctype = 'Purchase Invoice') as billed,
           bool_or(d.outstanding_amount is null) filter (where d.erp_doctype = 'Purchase Invoice') as rest_missing,
           sum(d.outstanding_amount) filter (where d.erp_doctype = 'Purchase Invoice') as rest,
           sum(d.grand_total) filter (where d.erp_doctype = 'Payment Entry') as paid
      from public.erp_purchase_documents_linked d join purchase p on p.id = d.procurement_id
     where d.erp_docstatus = 1 and not d.pmo_owned
     group by d.procurement_id),
  balance as (
    select p.id, p.currency, p.status, coalesce(b.n, 0) as n, b.first_date,
           case when b.n is null then case when l.n > 0 and not l.rest_missing then greatest(l.rest, 0) end                            -- mut:owed_linked
                when b.missing or coalesce(y.missing, false) or coalesce(l.missing, false) then null
                when l.n > 0 then greatest(o.net_amount + l.billed - coalesce(y.amount, 0) - coalesce(l.paid, 0), 0)                   -- mut:owed_mixed
                else o.open_amount end as unpaid
      from purchase p
      left join own b on b.id = p.id
      left join opened o on o.id = p.id
      left join paid y on y.id = p.id
      left join linked l on l.id = p.id)
  select x.id, x.currency, x.n, x.first_date, x.unpaid from balance x
   where x.status = 'Vendor Invoiced' or x.unpaid > 0                                                                                 -- mut:owed_open
$function$;

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select md5('3372-' || s)::uuid $$;
insert into organizations (id, name, default_currency) values (pg_temp.i('a'), '3372 A', 'IDR'), (pg_temp.i('b'), '3372 B', 'IDR');
insert into auth.users (id, email) select pg_temp.i(k), '3372-' || k || '@example.test' from unnest(array['ad', 'ex', 'fi', 'pm', 'en', 'bf']) k;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status)
  select pg_temp.i(k), pg_temp.i(o), k, '3372-' || k || '@example.test', r::user_role, 'active'
    from (values ('ad', 'a', 'Admin'), ('ex', 'a', 'Executive'), ('fi', 'a', 'Finance'), ('pm', 'a', 'Project Manager'), ('en', 'a', 'Engineer'), ('bf', 'b', 'Finance')) x(k, o, r);
insert into companies (id, org_id, name, type) values (pg_temp.i('v0'), pg_temp.i('a'), 'Vendor 0', 'Vendor'), (pg_temp.i('v1'), pg_temp.i('a'), 'Vendor 1', 'Vendor');
-- 600 purchases in every state of a bill that counts: no bill, two bills, another currency, no amount, voided, payments with and without a bill, paid in full.
insert into procurements (id, org_id, title, requested_by_id, vendor_id, status, total_value, currency)
  select pg_temp.i('p' || n), pg_temp.i(case when n % 50 = 0 then 'b' else 'a' end), 'Purchase ' || n, pg_temp.i('en'), pg_temp.i('v' || n % 2),
         (array['Vendor Invoiced', 'Paid', 'Ordered', 'Cancelled', 'Vendor Invoiced', 'Received', 'Vendor Invoiced'])[1 + n % 7]::procurement_status, 1000, 'IDR'
    from generate_series(1, 600) n;
insert into procurement_invoices (id, org_id, procurement_id, invoice_date, currency, amount, tax_treatment, tax_amount, withheld_amount, deduction_amount, voided_at, erp_cancelled_at, voided_by, void_reason, status)
  select pg_temp.i('b' || n || '-' || k), pg_temp.i(case when n % 50 = 0 then 'b' else 'a' end), pg_temp.i('p' || n), case when n % 13 > 0 then date '2026-01-01' + (n * 7 + k * 3) % 90 end,
         case when n % 11 = 0 and k = 2 then 'USD' else 'IDR' end, case when n % 17 = 0 and k = 1 then null else 100 * k + n end,
         case when n % 3 = 0 then 'exclusive' else 'inclusive' end, 11, case when n % 17 = 0 and k = 1 then 0 else n % 5 end, case when n % 17 = 0 and k = 1 then 0 else n % 4 end, case when n % 19 = 0 and k = 1 then now() end, case when n % 19 = 0 and k = 1 then now() end, case when n % 19 = 0 and k = 1 then pg_temp.i('fi') end, case when n % 19 = 0 and k = 1 then 'Wrong bill' end, 'Received'
    from generate_series(1, 600) n cross join generate_series(1, 2) k where n % 10 > 0;
insert into payments (id, org_id, procurement_id, invoice_id, currency, amount, status, date)
  select pg_temp.i('y' || n || '-' || k), pg_temp.i(case when n % 50 = 0 then 'b' else 'a' end), pg_temp.i('p' || n),
         case when k = 1 and n % 10 > 0 then pg_temp.i('b' || n || '-' || (1 + n % 2)) end,
         case when n % 23 = 0 then 'USD' else 'IDR' end, case when n % 29 = 0 and k = 1 then null when n % 4 = 0 then 5000 else 40 + n % 60 end,
         case when n % 9 = 0 then 'Scheduled' else 'Paid' end, date '2026-04-01'
    from generate_series(1, 600) n cross join generate_series(1, 3) k where n % 3 > 0;
insert into erp_purchase_documents (id, org_id, erp_doctype, erp_name, erp_docstatus, currency, grand_total, outstanding_amount, pmo_owned, erp_modified)
  select pg_temp.i('d' || n), pg_temp.i('a'), case when n % 4 = 0 then 'Payment Entry' else 'Purchase Invoice' end, '3372-' || n, 1, case when n % 3 > 0 then 'IDR' end, 30 + n, n % 31, false, now()
    from generate_series(1, 600, 6) n;
insert into procurement_erp_links (id, org_id, procurement_id, erp_purchase_document_id)
  select pg_temp.i('l' || n), pg_temp.i('a'), pg_temp.i('p' || n), pg_temp.i('d' || n) from generate_series(1, 600, 6) n where n % 50 > 0;
set local session_replication_role = origin;
analyze procurements; analyze procurement_invoices; analyze payments; analyze erp_purchase_documents; analyze procurement_erp_links;

create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text, true) $$;
-- The answer of one person through the client role, as text, so the scale of each figure is compared too.
create function pg_temp.answer(u text, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(u); set local role authenticated;
  execute 'select count(*) || '' '' || coalesce(string_agg(x::text, '';'' order by x::text), '''') from (' || q || ') x' into v;
  reset role; return v;
end $$;
grant execute on function public._was_3372_open_amounts(uuid, uuid[]), public._was_3372_supplier(uuid) to authenticated;
create temp table seen as
select k, pg_temp.answer(k, format('select * from public.payment_list_open_amounts(%L, array(select id from public.procurements))', pg_temp.i('a'))) as bills,
       pg_temp.answer(k, format('select * from public._was_3372_open_amounts(%L, array(select id from public.procurements))', pg_temp.i('a'))) as bills_was,
       pg_temp.answer(k, 'select * from public.supplier_open_balances()') as owed, pg_temp.answer(k, 'select * from public._was_3372_supplier(null)') as owed_was,
       pg_temp.answer(k, format('select * from public.supplier_open_balances(%L)', pg_temp.i('v1'))) as one, pg_temp.answer(k, format('select * from public._was_3372_supplier(%L)', pg_temp.i('v1'))) as one_was
  from unnest(array['ad', 'ex', 'fi', 'pm', 'en', 'bf']) k;
select is((select string_agg(k, ', ') from seen where bills is distinct from bills_was), null, 'each bill has the open amount and the net amount as the earlier body, for every role');
select is((select string_agg(k, ', ') from seen where owed is distinct from owed_was), null, 'each purchase owes the same as in the earlier body, for every role');
select is((select string_agg(k, ', ') from seen where one is distinct from one_was), null, 'and the same for one supplier');
select cmp_ok((select split_part(bills, ' ', 1)::int from seen where k = 'fi'), '>', 900, 'the comparison has bills: Finance reads them');
select cmp_ok((select split_part(owed, ' ', 1)::int from seen where k = 'fi'), '>', 200, 'and purchases that owe');
select ok((select bool_and(not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']) and count(*) = 2 from pg_proc p
            where p.oid in ('public.payment_list_open_amounts(uuid,uuid[])'::regprocedure, 'public.supplier_open_balances(uuid)'::regprocedure)), 'both reads keep the rights of the caller');
select ok(has_function_privilege('authenticated', 'public.supplier_open_balances(uuid)', 'execute') and not has_function_privilege('anon', 'public.supplier_open_balances(uuid)', 'execute')
      and has_function_privilege('authenticated', 'public.payment_list_open_amounts(uuid,uuid[])', 'execute') and not has_function_privilege('anon', 'public.payment_list_open_amounts(uuid,uuid[])', 'execute'),
  'the grants are the same');

-- The pairs of rows that the statement inside a function compares and throws away, with the plan that the function gets: one plan, made before its values are known.
create function pg_temp.pairs(p_fn regprocedure, p_types text, p_args text) returns bigint language plpgsql as $$
declare v_body text := (select prosrc from pg_proc where oid = p_fn); v json; n bigint;
begin
  v_body := replace(replace(replace(v_body, 'p_purchases', '$2'), 'p_org', '$1'), 'p_vendor', '$1');
  perform pg_temp.act('fi'); set local role authenticated; set local plan_cache_mode = force_generic_plan;
  execute 'prepare counted(' || p_types || ') as ' || v_body;
  execute 'explain (analyze, timing off, format json) execute counted(' || p_args || ')' into v;
  deallocate counted; reset plan_cache_mode; reset role;
  select coalesce(sum((m #>> '{}')::numeric * 1), 0) into n from jsonb_path_query(v::jsonb, 'strict $.**."Rows Removed by Join Filter"') m;
  return n;
end $$;
select cmp_ok(pg_temp.pairs('public.payment_list_open_amounts(uuid,uuid[])', 'uuid, uuid[]', format('%L, %L', pg_temp.i('a'), (select array_agg(id) from procurements where org_id = pg_temp.i('a')))),
  '<', 10000::bigint, 'the plan of payment_list_open_amounts compares no bill with all payments');
select cmp_ok(pg_temp.pairs('public.supplier_open_balances(uuid)', 'uuid', 'null'), '<', 10000::bigint, 'the plan of supplier_open_balances compares no purchase with all others');
select * from finish();
rollback;
