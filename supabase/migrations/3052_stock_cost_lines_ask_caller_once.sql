-- 3052: a project's stock cost asks once who the caller is, not once per stock document. The body is the earlier one with
-- the organisation and the access level read a single time; both are fixed for the whole statement, so the rows are the same.
-- drops: stock_issue_cost_lines_core(uuid) | "where d.org_id=public.auth_org_id() and d.status='Posted'" | the same test, read once
-- drops: stock_issue_cost_lines_core(uuid) | "and (public.auth_role() in ('Admin','Executive','Finance','Project Manager')" | the same test, read once
-- Reversal: rollback/3052_stock_cost_lines_ask_caller_once_down.sql.
create or replace function public.stock_issue_cost_lines_core(p_project uuid)
 RETURNS TABLE(record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 perform public.assert_not_light();
 if not public.is_active_member() or public.auth_role() is null or (public.auth_role() not in ('Admin','Executive','Finance','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project))) then   -- mut:rr_eng_stock
   raise exception 'not authorized' using errcode='42501';
 end if;
 if not exists(select 1 from public.projects p where p.id=p_project and p.org_id=public.auth_org_id()) then
   raise exception 'project not found' using errcode='P0002';
 end if;
 if public.org_reads_erp_ledger() then return; end if;
 return query select d.id,d.work_order_id,d.discipline_id,d.occurred_on,d.number,p.currency,
    case when p.currency=o.default_currency then -sum(l.value_delta) end
 from public.stock_documents d
 join public.stock_issue_cost_settings s on s.org_id=d.org_id and d.occurred_on>=s.effective_on
 join public.stock_ledger l on l.document_id=d.id and l.org_id=d.org_id
 left join public.work_orders wo on wo.id=d.work_order_id and wo.org_id=d.org_id
 join public.projects p on p.id=coalesce(d.project_id,wo.project_id) and p.org_id=d.org_id
 join public.organizations o on o.id=d.org_id
 where d.org_id=(select public.auth_org_id()) and d.status='Posted'
   and ((d.kind in ('issue','return') and d.project_id=p_project)
        or (d.kind='count' and d.work_order_id is not null and wo.project_id=p_project))
 and ((select public.auth_role()) in ('Admin','Executive','Finance','Project Manager')
        or d.work_order_id in (select public.actor_engineer_work_orders()))   -- mut:rr_eng_stock_filter
 group by d.id,p.currency,o.default_currency;
end $function$;
