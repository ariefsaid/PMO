-- Rollback of 3352: the rule stands in each function again.
create or replace function public.payment_request_live_bill_net(p_procurement_id uuid) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select sum(public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount)) from public.procurement_invoices i
                    where i.procurement_id = p_procurement_id and i.amount is not null and i.voided_at is null                          -- mut:live_bill
                      and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
                      and not (i.vi_number is not null and exists (
                        select 1 from public.procurement_invoices n where n.procurement_id = i.procurement_id and n.erp_amended_from = i.vi_number
                           and coalesce(n.erp_docstatus, 1) <> 2 and n.erp_cancelled_at is null))), 0)
       + coalesce((select sum(coalesce(d.net_total, d.grand_total)) from public.procurement_erp_links l
                     join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                    where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1), 0)
$$;

create or replace function public.procurement_payment_within_ceiling(p_procurement_id uuid)
returns table(ok boolean, reason text, billed_net numeric, approved_amount numeric)
language plpgsql stable security definer set search_path = public, pg_catalog, pg_temp as $function$
declare
  v_org uuid; v_currency text; v_ceiling numeric; v_total numeric; v_net numeric; v_count integer;
begin
  perform public.assert_not_light();
  select p.org_id, p.currency, p.approved_total_value, p.total_value
    into v_org, v_currency, v_ceiling, v_total
    from public.procurements p where p.id = p_procurement_id;
  if not found then return; end if;
  if auth.uid() is not null
     and (v_org is distinct from public.auth_org_id() or not public.is_active_member()
          or not (coalesce(public.auth_role() in ('Admin', 'Executive', 'Project Manager', 'Finance'), false)
                  or (public.actor_holds_job_role('project_administrator')                                        -- mut:pa_ceiling
                      and (select p.project_id from public.procurements p where p.id = p_procurement_id) is not null))) then
    return;
  end if;
  if exists (select 1 from public.procurement_invoices i
              where i.procurement_id = p_procurement_id
                and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
                and i.currency is distinct from v_currency)
     -- 0361 I-1: a linked, submitted ERP purchase invoice is a bill too.
     or exists (select 1 from public.procurement_erp_links l
                  join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                 where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1
                   and d.currency is distinct from v_currency) then
    return query select false, 'bill currency differs from procurement currency', null::numeric, v_ceiling;
    return;
  end if;
  select coalesce(sum(case when i.tax_treatment = 'inclusive' then i.amount - i.tax_amount else i.amount end), 0),
         count(*)
    into v_net, v_count
    from public.procurement_invoices i
   where i.procurement_id = p_procurement_id
     and i.amount is not null
     and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     and not (i.vi_number is not null and exists (
       select 1 from public.procurement_invoices successor
        where successor.procurement_id = i.procurement_id
          and successor.erp_amended_from = i.vi_number
          and coalesce(successor.erp_docstatus, 1) <> 2 and successor.erp_cancelled_at is null));
  -- 0361 I-1: linked, submitted ERP purchase invoices count at their pre-tax total.
  select v_net + coalesce(sum(coalesce(d.net_total, d.grand_total)), 0), v_count + count(*)
    into v_net, v_count
    from public.procurement_erp_links l
    join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
   where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1;
  if v_count = 0 then v_net := v_total; end if;
  if v_ceiling is null then
    return query select false, 'approved amount is missing', v_net, null::numeric;
    return;
  end if;
  return query select v_net <= v_ceiling,
                      case when v_net <= v_ceiling then null else 'vendor bill exceeds approved amount' end,
                      v_net, v_ceiling;
end; $function$;
drop function if exists public.purchase_bill_sums(uuid);
