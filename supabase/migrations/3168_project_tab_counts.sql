-- 3168_project_tab_counts.sql — #2133: one read for the counts on the project page's tabs, so they show before a tab is opened.
-- Reverse: rollback/3168_project_tab_counts_down.sql
--
-- Each count is the number the tab reports after it is opened. SECURITY INVOKER: the caller's own row rules decide what is counted,
-- and a project the caller cannot read returns no row. Null means that the tab is not counted: purchases were not asked for (the
-- person has no Procurement tab), or the project is a deal, which has no Procurement or Issues tab.

create function public.get_project_tab_counts(p_project_id uuid, p_include_procurement boolean default false)
returns table (project_id uuid, procurement integer, tasks integer, issues integer, documents integer)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_uid uuid := auth.uid();
  v_procurement boolean := coalesce(p_include_procurement, false);
  v_own_only boolean := false;
begin
  if p_project_id is null then
    raise exception 'get_project_tab_counts: project is required' using errcode = '22004';
  end if;

  -- The purchase list shows a Project Manager the purchases of the projects they manage and those they asked for (purchase_list_page, 3023).
  -- The row rules already limit an Engineer.
  if v_procurement and (select public.auth_role()) = 'Project Manager' and public.actor_built_in_role() is distinct from 'operational_manager' then
    v_own_only := not (coalesce(public.actor_may_order_purchases(), false) or coalesce(public.actor_may_read_purchase_cases(), false));
  end if;

  return query
  select p.id,
    -- The masked view holds the same rows as the list, also while prices are hidden from the caller.
    case when v_procurement and not deal.yes then (
      select count(*)::integer from public.procurements_masked x
       where x.project_id = p.id and (not v_own_only or x.requested_by_id = v_uid or p.project_manager_id = v_uid)
    ) end,
    (select count(*)::integer from public.tasks t where t.project_id = p.id and t.tombstoned_at is null),
    case when not deal.yes then (select count(*)::integer from public.incident_reports i where i.project_id = p.id) end,
    (select count(*)::integer from public.project_documents d where d.project_id = p.id)
  from public.projects p
  cross join lateral (select p.status::text = any (public.pipeline_project_statuses() || array['Loss Tender', 'Declined']) as yes) deal
  where p.id = p_project_id;
end
$fn$;

revoke all on function public.get_project_tab_counts(uuid, boolean) from public, anon;
grant execute on function public.get_project_tab_counts(uuid, boolean) to authenticated;
