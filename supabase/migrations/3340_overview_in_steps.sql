-- The project overview asks for its parts one after the other, and not in one large statement (#3757).
-- One statement keeps the plans of every function that it calls until it ends. The bill, the money figures, the budget and the purchases of
-- a project were all held at the same time, and only to send them in one row. The memory of one database connection grew by 37 MB.
-- Now each part is a statement of its own, and it gives its memory back before the next one starts: 29 MB. What is left is get_project_finances.
-- The answer, the order of the rows, the rights and the refusals do not change: 3340_overview_in_steps.test.sql.
-- Rollback: rollback/3340_overview_in_steps_down.sql.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "with billing as materialized (select case when v_money then public.get_project_billing(p_project_id) end as value)" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "select" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "p_project_id," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "case when v_money then public.get_project_finances(p_project_id) end," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "billing.value," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "case when v_money then (" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "select coalesce(jsonb_agg(to_jsonb(b) order by b.line_no nulls last, b.created_at, b.id), '[]'::jsonb)" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "from public.boq_items b where b.project_id = p_project_id" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | ") end," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "case when v_budget then (" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "else coalesce((select jsonb_agg(to_jsonb(r) order by r.version_no) from r), '[]'::jsonb) end" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | ") end," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "case when v_commit then (" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "select coalesce(jsonb_agg(to_jsonb(c) order by c.is_project_currency desc, c.currency), '[]'::jsonb)" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "from public.project_committed_spend(p_project_id) c" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | ") end," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "case when v_commit then (" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "'domain', e.domain) order by e.external_tier, e.id), '[]'::jsonb)" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "from public.external_domain_ownership e" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | ") end," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "case when v_commit then public.org_reads_erp_ledger() end," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "(select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order, m.id), '[]'::jsonb)" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "from public.get_project_milestones(p_project_id) m)," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "(select count(*)::integer from public.comments c" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "where c.entity_type = 'project' and c.entity_id = p_project_id and c.archived_at is null)," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "o.default_currency," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "o.default_timezone," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "case when v_money then (" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "order by s.work_order_id, s.boq_item_id, s.org_id), '[]'::jsonb)" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "from jsonb_array_elements(coalesce(billing.value->'boq', '[]'::jsonb)) line" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | ")" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | ") end," | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "case when v_money then (" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "select coalesce(jsonb_agg(to_jsonb(pos)), '[]'::jsonb)" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "from public.project_budget_positions(array[p_project_id]) pos" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | ") end" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "from billing" | The same part in a statement of its own, so the line has another beginning or end.
-- drops: get_project_overview_read(uuid,boolean,boolean,boolean) | "left join public.organizations o on o.id = public.auth_org_id();" | The same part in a statement of its own, so the line has another beginning or end.
create or replace function public.get_project_overview_read(
  p_project_id uuid,
  p_include_money boolean default false,
  p_include_commitments boolean default false,
  p_include_budget boolean default false
)
returns table (
  project_id uuid,
  finances jsonb,
  billing jsonb,
  boq_items jsonb,
  budget_versions jsonb,
  committed_spend jsonb,
  external_domain_ownership jsonb,
  reads_erp_ledger boolean,
  milestones jsonb,
  comment_count integer,
  org_default_currency text,
  org_default_timezone text,
  survey_figures jsonb,
  budget_positions jsonb
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $fn$
-- The columns of the answer have the names of tables and functions below, so a name in a query means the query.
#variable_conflict use_column
declare
  v_money boolean := coalesce(p_include_money, false);
  v_commit boolean := coalesce(p_include_commitments, false);
  v_budget boolean := coalesce(p_include_budget, false);
  v_finances jsonb; v_billing jsonb; v_boq jsonb; v_versions jsonb; v_spend jsonb; v_domains jsonb; v_erp boolean;
  v_milestones jsonb; v_comments integer; v_survey jsonb; v_positions jsonb;
begin
  if p_project_id is null then
    raise exception 'get_project_overview_read: project is required' using errcode = '22004';
  end if;

  -- One statement for each part. A statement gives back the memory of the functions that it calls when it ends, so the parts do not add up.
  if v_money then
    select public.get_project_billing(p_project_id) into v_billing;
    select public.get_project_finances(p_project_id) into v_finances;
    select coalesce(jsonb_agg(to_jsonb(b) order by b.line_no nulls last, b.created_at, b.id), '[]'::jsonb) into v_boq
      from public.boq_items b where b.project_id = p_project_id;
  end if;
  if v_budget then
    with r as materialized (select * from public.budget_version_read(p_project_id, 0, 1000))
    select case when exists (select 1 from r where r.overflow) or (select count(*) from r) >= 1000 then null
                else coalesce((select jsonb_agg(to_jsonb(r) order by r.version_no) from r), '[]'::jsonb) end into v_versions;
  end if;
  if v_commit then
    select coalesce(jsonb_agg(to_jsonb(c) order by c.is_project_currency desc, c.currency), '[]'::jsonb) into v_spend
      from public.project_committed_spend(p_project_id) c;
    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'org_id', e.org_id, 'external_tier', e.external_tier,
                                                 'domain', e.domain) order by e.external_tier, e.id), '[]'::jsonb) into v_domains
      from public.external_domain_ownership e;
    select public.org_reads_erp_ledger() into v_erp;
  end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order, m.id), '[]'::jsonb) into v_milestones
    from public.get_project_milestones(p_project_id) m;
  select count(*)::integer into v_comments from public.comments c
    where c.entity_type = 'project' and c.entity_id = p_project_id and c.archived_at is null;
  if v_money then
    select coalesce(jsonb_agg(jsonb_build_object('work_order_id', s.work_order_id, 'boq_item_id', s.boq_item_id,
      'certified_quantity', s.certified_quantity, 'quality_ready_quantity', s.quality_ready_quantity)
      order by s.work_order_id, s.boq_item_id, s.org_id), '[]'::jsonb) into v_survey
    from public.survey_certified_lines s
    where s.work_order_id in (
      select (a->>'work_order_id')::uuid
      from jsonb_array_elements(coalesce(v_billing->'boq', '[]'::jsonb)) line
      cross join lateral jsonb_array_elements(coalesce(line->'allocations', '[]'::jsonb)) a
    );
    select coalesce(jsonb_agg(to_jsonb(pos)), '[]'::jsonb) into v_positions
    from public.project_budget_positions(array[p_project_id]) pos;
  end if;

  return query
  select p_project_id, v_finances, v_billing, v_boq, v_versions, v_spend, v_domains, v_erp, v_milestones, v_comments,
    o.default_currency, o.default_timezone, v_survey, v_positions
  from (select 1) one
  left join public.organizations o on o.id = (select public.auth_org_id());
end
$fn$;
