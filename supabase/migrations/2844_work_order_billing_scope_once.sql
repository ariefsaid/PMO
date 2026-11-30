-- The work-order billing list for a limited Project Manager (the pm-work-orders screen) evaluated project_money_in_scope(project_id)
-- once per work order; that function cannot be folded into the query (it carries a search_path) and reads the caller's project set
-- each call, so 300 work orders cost 1.2 s. The same test, written inline, reads the caller's project set once per statement.
-- Same rule, same rows for every role: no scope limit (not a limited PM) / a null project / a project in the caller's own set.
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
   where (select public.money_read_is_internal())
      or wo.project_id is null
      or not (select public.actor_money_scoped())
      or wo.project_id in (select public.actor_money_projects())   -- mut:pm_scope_wo_billing
   group by wo.id;

commit;
