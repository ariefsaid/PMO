-- Reverses 2844_work_order_billing_scope_once.sql: the scope test goes back to one function call per work order (2769).
begin;
create or replace view public.work_order_billing with (security_invoker = true) as
  select wo.id as work_order_id, wo.org_id, wo.project_id, wo.status, wo.wo_number, wo.title, wo.closed_at, wo.currency,
         coalesce(wo.closing_value,case when wo.tax_treatment='inclusive' then wo.order_value-wo.tax_amount else wo.order_value end) as order_net,
         coalesce(sum(l.billed) filter(where l.submitted),0) as invoiced,
         coalesce(sum(l.billed) filter(where not l.submitted),0) as pending,
         coalesce(sum(l.billed) filter(where l.paid),0) as paid,
         coalesce(wo.closing_value,case when wo.tax_treatment='inclusive' then wo.order_value-wo.tax_amount else wo.order_value end)-coalesce(sum(l.billed),0) as remaining,
         coalesce(bool_and(l.billed is not null and l.currency=wo.currency) filter(where l.record_id is not null),true) as figures_complete,
         count(l.record_id)::int as line_count,(count(l.record_id) filter(where l.submitted and not l.paid))::int as unpaid_count
    from public.work_orders wo left join public.work_order_billing_lines l on l.work_order_id=wo.id and l.org_id=wo.org_id
   where (select public.money_read_is_internal()) or public.project_money_in_scope(wo.project_id)
   group by wo.id;
commit;
