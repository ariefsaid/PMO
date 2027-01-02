-- One function adds the valid bills of a purchase before tax: purchase_bill_sums. It leaves out a bill that is cancelled in the accounting system and a
-- bill that a later bill replaces, and it adds the linked bills of the accounting system.
-- payment_request_live_bill_net (3235) and procurement_payment_within_ceiling (2953) each held a copy. Both ask it now and keep their differences:
-- voided bills, a purchase without a bill, and who may ask. Same amounts, refusals and access as before. No role can call the new function.
-- Proof: supabase/tests/3352_bill_sum_once.test.sql. Rollback: rollback/3352_bill_sum_once_down.sql.
-- drops: payment_request_live_bill_net(uuid) | "select coalesce((select sum(public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount)) from public.procurement_invoices i" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "where i.procurement_id = p_procurement_id and i.amount is not null and i.voided_at is null" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "and not (i.vi_number is not null and exists (" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "select 1 from public.procurement_invoices n where n.procurement_id = i.procurement_id and n.erp_amended_from = i.vi_number" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "and coalesce(n.erp_docstatus, 1) <> 2 and n.erp_cancelled_at is null))), 0)" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "+ coalesce((select sum(coalesce(d.net_total, d.grand_total)) from public.procurement_erp_links l" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1), 0)" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and (v_org is distinct from public.auth_org_id() or not public.is_active_member()" | the same line, with the caller asked once
-- drops: procurement_payment_within_ceiling(uuid) | "select coalesce(sum(case when i.tax_treatment = 'inclusive' then i.amount - i.tax_amount else i.amount end), 0)," | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "count(*)" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "into v_net, v_count" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "from public.procurement_invoices i" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "where i.procurement_id = p_procurement_id" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and i.amount is not null" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and not (i.vi_number is not null and exists (" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "select 1 from public.procurement_invoices successor" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "where successor.procurement_id = i.procurement_id" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and successor.erp_amended_from = i.vi_number" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and coalesce(successor.erp_docstatus, 1) <> 2 and successor.erp_cancelled_at is null));" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "select v_net + coalesce(sum(coalesce(d.net_total, d.grand_total)), 0), v_count + count(*)" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "into v_net, v_count" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "from public.procurement_erp_links l" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1;" | the same rule, now in the one function that holds it

create function public.purchase_bill_sums(p_procurement_id uuid) returns table(net numeric, live_net numeric, bill_count integer)
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(sum(b.net), 0), coalesce(sum(b.net) filter (where not b.voided), 0), count(*)::integer                               -- mut:sum_voided
    from (
      select public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount) as net, i.voided_at is not null as voided
        from public.procurement_invoices i
       where i.procurement_id = p_procurement_id and i.amount is not null
         and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null                                                        -- mut:sum_cancelled
         and not (i.vi_number is not null and exists (                                                                               -- mut:sum_amended
           select 1 from public.procurement_invoices n where n.procurement_id = i.procurement_id and n.erp_amended_from = i.vi_number
              and coalesce(n.erp_docstatus, 1) <> 2 and n.erp_cancelled_at is null))
      union all
      select coalesce(d.net_total, d.grand_total), false                                                                             -- mut:sum_linked
        from public.procurement_erp_links l join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
       where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1) b
$$;
revoke all on function public.purchase_bill_sums(uuid) from public, anon, authenticated, service_role;

create or replace function public.payment_request_live_bill_net(p_procurement_id uuid) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.live_net from public.purchase_bill_sums(p_procurement_id) s                                                                 -- mut:live_bill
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
     and (v_org is distinct from (select public.auth_org_id()) or not public.is_active_member()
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
  -- A voided bill counts here, and payment_request_live_bill_net leaves it out.
  select s.net, s.bill_count into v_net, v_count from public.purchase_bill_sums(p_procurement_id) s;
  if v_count = 0 then v_net := v_total; end if;
  if v_ceiling is null then
    return query select false, 'approved amount is missing', v_net, null::numeric;
    return;
  end if;
  return query select v_net <= v_ceiling,
                      case when v_net <= v_ceiling then null else 'vendor bill exceeds approved amount' end,
                      v_net, v_ceiling;
end; $function$;
