-- The supplier balances of a whole organisation look in detail only at the purchases that can owe something.
-- The home list of Finance, Executive and Admin shows the totals of supplier_open_balances. That function added up every bill and every payment of every
-- purchase twice, and then threw away the purchases without a balance: in a large organisation 16,000 of 18,000. It took the largest part of the home list.
-- A purchase is in the answer when its status is Vendor Invoiced or when it owes something. It owes nothing when each of its bills has one payment that covers
-- the whole bill and no document of the accounting system is linked to it. Those purchases are left out first, with one pass over the bills. A bill that is
-- paid in parts stays in, and the rest of the function decides as before. For one supplier nothing is left out first, because those purchases are few.
-- What a bill costs after tax, withheld tax and deductions is now one small function, which both reads ask.
-- Same rows, same figures, same access: all functions run with the rights of the caller, and create or replace keeps the grants.
-- Proof: supabase/tests/3380_supplier_balances_of_open_purchases.test.sql. Rollback: rollback/3380_supplier_balances_of_open_purchases_down.sql.
-- drops: payment_list_open_amounts(uuid,uuid[]) | "i.amount + case when i.tax_treatment = 'exclusive' then i.tax_amount else 0 end" | the same sum, now in payment_bill_net, which both reads ask
-- drops: payment_list_open_amounts(uuid,uuid[]) | "- i.withheld_amount" | the same sum, now in payment_bill_net, which both reads ask
-- drops: payment_list_open_amounts(uuid,uuid[]) | "- i.deduction_amount as net" | the same sum, now in payment_bill_net, which both reads ask
-- drops: supplier_open_balances(uuid) | "with purchase as materialized (" | the same conditions, with the purchases that can owe nothing left out first
-- drops: supplier_open_balances(uuid) | "select p.id, p.currency, p.status from public.procurements p" | the same columns, now with a mark for the purchases that are always in the list
-- drops: supplier_open_balances(uuid) | "and (p_vendor is null or p.vendor_id = p_vendor))," | the same conditions, with the purchases that can owe nothing left out first
-- drops: supplier_open_balances(uuid) | "from public.erp_purchase_documents_linked d join purchase p on p.id = d.procurement_id" | the same documents, found by index for each purchase
-- drops: supplier_open_balances(uuid) | "where d.erp_docstatus = 1 and not d.pmo_owned" | the same condition, now in the search of each document

create function public.payment_bill_net(p_amount numeric, p_tax_treatment text, p_tax_amount numeric, p_withheld numeric, p_deduction numeric) returns numeric
  language sql immutable as $$
  select p_amount + case when p_tax_treatment = 'exclusive' then p_tax_amount else 0 end                                              -- mut:pl_open_gross
         - p_withheld                                                                                                                 -- mut:pl_open_withheld
         - p_deduction                                                                                                                -- mut:pl_open_deduction
$$;
revoke all on function public.payment_bill_net(numeric, text, numeric, numeric, numeric) from public, anon;
grant execute on function public.payment_bill_net(numeric, text, numeric, numeric, numeric) to authenticated, service_role;

create or replace function public.payment_list_open_amounts(p_org uuid, p_purchases uuid[])
 returns table (invoice_id uuid, procurement_id uuid, open_amount numeric, net_amount numeric)
  language sql stable set search_path = public, pg_temp as $$
  with bill as materialized (
    select i.id, i.procurement_id, i.invoice_date, i.currency,
           public.payment_bill_net(i.amount, i.tax_treatment, i.tax_amount, i.withheld_amount, i.deduction_amount) as net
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
  -- due gives the purchases that can owe something, and it is read only for the whole organisation (3380). The bills and the paid payments are one set, and a
  -- bill meets its own payments in a group. A join or a "not exists" compared each bill with each payment, because the planner expects few rows (3372).
  with due as (
    select (array_agg(e.procurement_id) filter (where e.is_bill))[1] as procurement_id from (
      select i.id, i.procurement_id, i.currency, null::numeric as paid, true as is_bill,
             public.payment_bill_net(i.amount, i.tax_treatment, i.tax_amount, i.withheld_amount, i.deduction_amount) as net
        from public.procurement_invoices i where p_vendor is null and i.org_id = (select public.auth_org_id())
      union all
      select y.invoice_id, null, y.currency, y.amount, false, null from public.payments y
       where p_vendor is null and y.invoice_id is not null and y.org_id = (select public.auth_org_id()) and y.status = 'Paid'         -- mut:due_currency
         and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null) e
     group by e.id, e.currency                                                                                                        -- mut:due_currency
    having bool_or(e.is_bill) and not coalesce(max(e.paid) >= max(e.net), false)                                                      -- mut:due_paid_bill
    union all
    select l.procurement_id from public.procurement_erp_links l where p_vendor is null and l.org_id = (select public.auth_org_id())),  -- mut:due_linked
  -- The purchases and the ids of due are one set too. A search in due for each purchase read all of due again when the planner expected many rows.
  purchase as materialized (
    select c.id, max(c.currency) as currency, max(c.status) as status from (
      select p.id, p.currency, p.status, p_vendor is not null or p.status = 'Vendor Invoiced' as wanted from public.procurements p    -- mut:due_invoiced
       where p.org_id = (select public.auth_org_id()) and p.status not in ('Cancelled', 'Rejected')                                   -- mut:owed_state
         and (p_vendor is null or p.vendor_id = p_vendor)
      union all
      select d.procurement_id, null, null, true from due d) c
     group by c.id having bool_or(c.wanted) and count(c.status) > 0),                                                                 -- a purchase of this answer, and not only an id of due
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
  -- The links of each purchase are found by index, and then each document by its key. "offset 0" keeps this order: the planner expects few purchases
  -- and few documents, and then it compared each purchase with each document.
  linked as (
    select d.procurement_id as id,
           count(*) filter (where d.erp_doctype = 'Purchase Invoice') as n,
           bool_or(d.grand_total is null) filter (where d.erp_doctype in ('Purchase Invoice', 'Payment Entry')) as missing,
           sum(d.grand_total) filter (where d.erp_doctype = 'Purchase Invoice') as billed,
           bool_or(d.outstanding_amount is null) filter (where d.erp_doctype = 'Purchase Invoice') as rest_missing,
           sum(d.outstanding_amount) filter (where d.erp_doctype = 'Purchase Invoice') as rest,
           sum(d.grand_total) filter (where d.erp_doctype = 'Payment Entry') as paid
      from (select p.id as procurement_id, x.* from purchase p
              cross join lateral (select k.erp_purchase_document_id as doc from public.procurement_erp_links k where k.procurement_id = p.id offset 0) l
              cross join lateral (select e.erp_doctype, e.grand_total, e.outstanding_amount from public.erp_purchase_documents e
                                   where e.id = l.doc and e.erp_docstatus = 1 and not e.pmo_owned offset 0) x) d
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
