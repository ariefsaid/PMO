-- The list of available financial statements read the same snapshot rows four times, then twice more for every project.
-- It now reads them once. The checks, the answer and who may read it are unchanged (latest body: 0390).
create or replace function public.get_financial_statement_catalogue(p_project_id uuid default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_org_id uuid := public.auth_org_id();
  v_role text := public.auth_role()::text;
  v_bad boolean;
  v_result jsonb;
  v_project_map jsonb;
begin
  if v_org_id is null or not coalesce(public.is_active_member(),false)
     or v_role not in ('Admin','Finance','Executive','Project Manager','Engineer') then
    raise exception 'Not permitted' using errcode='42501';
  end if;
  if p_project_id is null and v_role not in ('Admin','Finance','Executive') then
    raise exception 'Not permitted' using errcode='42501';
  end if;
  if p_project_id is not null and not exists(select 1 from public.projects p
    where p.id=p_project_id and p.org_id=v_org_id) then
    raise exception 'Not permitted' using errcode='42501';
  end if;
  if p_project_id is null then
    select binding.config->'project_map' into v_project_map
    from public.external_org_bindings binding
    where binding.org_id=v_org_id and binding.external_tier='erpnext' and (binding.activated_at is not null or binding.status='disconnected')
    limit 1;
  end if;
  with availability as materialized (
    select company_label,last_success_at,snapshot_id,source_generation,capture_started_at,capture_completed_at,delayed
    from public.erp_financial_statement_availability
  ), mapped_projects as materialized (
    -- The projects a company-wide reader may choose: in this organisation and linked to an ERP project.
    select p.id from public.projects p
    where p_project_id is null and p.org_id=v_org_id
      and jsonb_typeof(v_project_map)='object'
      and jsonb_typeof(v_project_map->p.id::text)='string'
      and btrim(v_project_map->>p.id::text)<>''
  ), chosen as materialized (
    select s.id,s.snapshot_id,s.source_generation,s.as_of,s.capture_started_at,s.capture_completed_at,
      s.currency,s.display_precision,s.display_rounding_method,s.statement,s.scope_kind,s.project_id,s.view_kind,
      s.period_kind,s.current_start,s.current_end,s.prior_start,s.prior_end,
      (s.source_generation is distinct from a.source_generation or s.as_of is distinct from a.last_success_at
        or s.capture_started_at is distinct from a.capture_started_at
        or s.capture_completed_at is distinct from a.capture_completed_at) as mismatched
    from availability a join public.erp_financial_statement_snapshot s
      on s.snapshot_id=a.snapshot_id and s.org_id=v_org_id
    where (p_project_id is null and (
          (s.scope_kind='company' and s.project_id is null)
          or (s.scope_kind='project' and s.project_id in (select m.id from mapped_projects m))))
       or (p_project_id is not null and s.scope_kind='project' and s.project_id=p_project_id)
  ), candidates as materialized (
    select * from chosen where capture_started_at is not null
  ), generation_row as (
    select * from candidates order by as_of desc,capture_completed_at desc,snapshot_id desc,id limit 1
  ), periods as (
    select coalesce(jsonb_agg(jsonb_build_object('kind',period_kind,'currentStart',current_start::text,
      'currentEnd',current_end::text,'priorStart',prior_start::text,'priorEnd',prior_end::text)
      order by current_start,case period_kind when 'month' then 0 when 'quarter' then 1 else 2 end),'[]'::jsonb) value
    from (select distinct period_kind,current_start,current_end,prior_start,prior_end from candidates) k
  ), scope_statements as (
    select scope_kind,project_id,jsonb_agg(statement order by case statement when 'trial_balance' then 0 when 'profit_and_loss' then 1 else 2 end) value
    from (select distinct scope_kind,project_id,statement from candidates) k group by scope_kind,project_id
  ), scope_views as (
    select scope_kind,project_id,jsonb_agg(view_kind order by case view_kind when 'account_breakdown' then 0 else 1 end) value
    from (select distinct scope_kind,project_id,view_kind from candidates) k group by scope_kind,project_id
  ), scopes as (
    select coalesce(jsonb_agg(jsonb_build_object('scopeKind',st.scope_kind,'projectId',st.project_id,
      'statements',st.value,'viewKinds',vw.value)
      order by case st.scope_kind when 'company' then 0 else 1 end,st.project_id),'[]'::jsonb) value
    from scope_statements st join scope_views vw
      on vw.scope_kind=st.scope_kind and vw.project_id is not distinct from st.project_id
  )
  select
    exists(select 1 from chosen where mismatched)
      or exists(select 1 from chosen group by snapshot_id
        having count(distinct display_precision)>1 or count(distinct display_rounding_method)>1
          or count(distinct capture_started_at)>1 or count(distinct capture_completed_at)>1)
      or exists(select 1 from chosen group by period_kind,current_start
        having count(distinct (current_end,prior_start,prior_end))>1),
    (select jsonb_build_object(
      'state',case when exists(select 1 from candidates) then 'complete' else 'unavailable' end,
      'companyLabel',(select company_label from availability limit 1),
      'generation',case when g.snapshot_id is null then null else jsonb_build_object(
        'snapshotId',g.snapshot_id,'sourceGeneration',g.source_generation,'asOf',g.as_of,
        'captureStartedAt',g.capture_started_at,'captureCompletedAt',g.capture_completed_at,
        'currency',g.currency,'presentation',jsonb_build_object('precision',g.display_precision,'roundingMethod',g.display_rounding_method),
        'delayed',(select delayed from availability limit 1)) end,
      'periods',periods.value,'scopes',scopes.value)
      from periods cross join scopes left join generation_row g on true)
  into v_bad,v_result;
  if v_bad then raise exception 'Invalid statement selection' using errcode='22023'; end if;
  return v_result;
end;
$$;
