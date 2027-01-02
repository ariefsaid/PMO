-- Restores the supplier balances of 3372, which add up every purchase of the organisation.
create or replace function public.payment_list_open_amounts(p_org uuid, p_purchases uuid[])
 returns table (invoice_id uuid, procurement_id uuid, open_amount numeric, net_amount numeric)
  language sql stable set search_path = public, pg_temp as $$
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
  -- The bills and the paid amounts are one set, and a window adds them up. A join of the two sets compared each bill with each payment (3372).
  entry as (
    select b.id, b.procurement_id, b.invoice_date, b.currency, b.net, null::numeric as amount, true as is_bill from bill b
    union all
    select p.invoice_id, p.procurement_id, null, p.currency, null, p.amount, false from paid p),
  own as (
    select e.*, case when e.is_bill then greatest(e.net - coalesce(sum(e.amount) over (partition by e.id, e.currency), 0), 0) end as rest
      from entry e),
  queue as (
    select o.*, coalesce(sum(o.rest) over (partition by o.procurement_id, o.currency order by o.invoice_date nulls last, o.id         -- mut:pl_open_fifo
                                           rows between unbounded preceding and 1 preceding), 0) as before,
           sum(o.amount) filter (where o.id is null) over (partition by o.procurement_id, o.currency) as unnamed
      from own o)
  select q.id, q.procurement_id, q.rest - least(q.rest, greatest(coalesce(q.unnamed, 0) - q.before, 0)), q.net                         -- mut:pl_open_unnamed
    from queue q where q.is_bill
$$;

create or replace function public.supplier_open_balances(p_vendor uuid default null)
 returns table (procurement_id uuid, currency text, bill_count integer, first_bill_date date, unpaid numeric)
  language sql stable set search_path = public, pg_temp as $$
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
      from public.payment_list_open_amounts((select public.auth_org_id()), array(select b.id from own b)) o group by o.procurement_id),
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
  -- Each part holds one row for a purchase. The parts are one set that is grouped by purchase, so max() takes the one value that is there.
  -- A join of the parts compared each purchase with each paid purchase, because the planner expects one row of them (3372).
  fact(id, currency, status, n, first_date, bill_missing, open_amount, net_amount, paid_missing, paid_amount,
       l_n, l_missing, l_billed, l_rest_missing, l_rest, l_paid) as (
    select p.id, p.currency, p.status, null::int, null::date, null::boolean, null::numeric, null::numeric, null::boolean, null::numeric,
           null::bigint, null::boolean, null::numeric, null::boolean, null::numeric, null::numeric from purchase p
    union all select b.id, null, null, b.n, b.first_date, b.missing, null, null, null, null, null, null, null, null, null, null from own b
    union all select o.id, null, null, null, null, null, o.open_amount, o.net_amount, null, null, null, null, null, null, null, null from opened o
    union all select y.id, null, null, null, null, null, null, null, y.missing, y.amount, null, null, null, null, null, null from paid y
    union all select l.id, null, null, null, null, null, null, null, null, null, l.n, l.missing, l.billed, l.rest_missing, l.rest, l.paid from linked l),
  one as (
    select f.id, max(f.currency) as currency, max(f.status) as status, max(f.n) as n, max(f.first_date) as first_date, bool_or(f.bill_missing) as bill_missing,
           max(f.open_amount) as open_amount, max(f.net_amount) as net_amount, bool_or(f.paid_missing) as paid_missing, max(f.paid_amount) as paid_amount,
           max(f.l_n) as l_n, bool_or(f.l_missing) as l_missing, max(f.l_billed) as l_billed, bool_or(f.l_rest_missing) as l_rest_missing,
           max(f.l_rest) as l_rest, max(f.l_paid) as l_paid
      from fact f group by f.id),
  balance as (
    select o.id, o.currency, o.status, coalesce(o.n, 0) as n, o.first_date,
           case when o.n is null then case when o.l_n > 0 and not o.l_rest_missing then greatest(o.l_rest, 0) end                      -- mut:owed_linked
                when o.bill_missing or coalesce(o.paid_missing, false) or coalesce(o.l_missing, false) then null
                when o.l_n > 0 then greatest(o.net_amount + o.l_billed - coalesce(o.paid_amount, 0) - coalesce(o.l_paid, 0), 0)        -- mut:owed_mixed
                else o.open_amount end as unpaid
      from one o)
  select x.id, x.currency, x.n, x.first_date, x.unpaid from balance x
   where x.status = 'Vendor Invoiced' or x.unpaid > 0                                                                                 -- mut:owed_open
$$;

drop function public.payment_bill_net(numeric, text, numeric, numeric, numeric);
