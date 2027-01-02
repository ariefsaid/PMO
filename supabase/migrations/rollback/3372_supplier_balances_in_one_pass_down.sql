-- Restores the supplier balances of 3235 and 3253, which join their parts.
CREATE OR REPLACE FUNCTION public.payment_list_open_amounts(p_org uuid, p_purchases uuid[])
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

CREATE OR REPLACE FUNCTION public.supplier_open_balances(p_vendor uuid DEFAULT NULL::uuid)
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
