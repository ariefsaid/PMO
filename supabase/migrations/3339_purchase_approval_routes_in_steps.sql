-- The "who may approve" list of purchases needs less memory on a database connection (#3778).
-- It follows the same steps as the list of claims (3338): the waiting requests, then the figures, then the routes. A list without a waiting request stops
-- after the first step. Same rows, amounts, refusals and access as before. The list had no order of its own; the rows now come in the order in which
-- the requests are read.
-- Proof: supabase/tests/3335_approval_routes_memory.test.sql. Rollback: rollback/3339_purchase_approval_routes_in_steps_down.sql.
-- drops: get_procurement_approval_routes(uuid[]) | "where p.id = any (p_ids) and p.status = 'Requested'" | the same rule, now in the step that reads its rows
-- drops: get_procurement_approval_routes(uuid[]) | "), amt as materialized (" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "select req.*, a.amount, ev.submitted_at" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "), pids as materialized (" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "select array(select distinct x.project_id from amt x" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active')) as ids" | the same rule, now in the step that reads its rows
-- drops: get_procurement_approval_routes(uuid[]) | "), pf as materialized (" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "select f.project_id, f.figures from pids, public.spend_approval_project_figures(pids.ids) f" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "), lf as materialized (" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "from amt" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "left join pf on pf.project_id = amt.project_id" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "left join lf on lf.project_id = amt.project_id and lf.category = amt.budget_category" | the same read, now a step of its own
-- drops: get_procurement_approval_routes(uuid[]) | "case when pf.project_id is not null and amt.budget_category is not null and amt.amount >= 0" | the same rule, now in the step that reads its rows
-- drops: get_procurement_approval_routes(uuid[]) | "then pf.figures || coalesce(lf.figures, '{\"other_used\":0,\"foreign\":false}'::jsonb)" | the same rule, now in the step that reads its rows
-- drops: get_procurement_approval_routes(uuid[]) | "else '{}'::jsonb end, amt.id) r" | the same rule, now in the step that reads its rows
-- drops: get_procurement_approval_routes(uuid[]) | ";" | the same read, now a step of its own

create or replace function public.get_procurement_approval_routes(p_ids uuid[])
 RETURNS TABLE(procurement_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_requests jsonb;  -- the waiting requests, in the order of the read
  v_projects uuid[];
  v_figures jsonb;   -- project -> its figures
  v_lines jsonb;     -- project and category -> the figures of the budget line
begin
  execute $q$
  with req as materialized (
    select p.id, p.org_id, p.project_id, p.budget_category, p.currency, p.requested_by_id, p.total_value
      from public.procurements p
     where p.id = any ($1) and p.status = 'Requested'
  ), it as materialized (
    select i.procurement_id, sum(i.amount) as total, bool_or(i.amount < 0) as has_negative
      from public.procurement_items i
     where i.procurement_id in (select id from req)
     group by i.procurement_id
  ), ev as materialized (
    select e.procurement_id, max(e.created_at) as submitted_at
      from public.procurement_status_events e
     where e.to_status = 'Requested' and e.procurement_id in (select id from req)
     group by e.procurement_id
  )
  select jsonb_agg(jsonb_build_object('id', req.id, 'org_id', req.org_id, 'project_id', req.project_id, 'budget_category', req.budget_category,
           'currency', req.currency, 'requested_by_id', req.requested_by_id, 'amount', a.amount, 'submitted_at', ev.submitted_at))
      from req
      left join it on it.procurement_id = req.id
      left join ev on ev.procurement_id = req.id
      -- Same CASE as procurement_request_amount (0243): a negative header or line is untrustworthy -> NULL.
      cross join lateral (select case when req.total_value < 0 or coalesce(it.has_negative, false) then null
                                      else greatest(req.total_value, coalesce(it.total, 0)) end as amount) a
  $q$ into v_requests using p_ids;
  if v_requests is null then return; end if;   -- mut:no_requests_no_work
  v_projects := array(select distinct x.project_id from jsonb_to_recordset(v_requests) x(org_id uuid, project_id uuid, budget_category text, amount numeric)
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active'));
  v_figures := coalesce((select jsonb_object_agg(f.project_id, f.figures) from public.spend_approval_project_figures(v_projects) f), '{}');
  v_lines := coalesce((select jsonb_object_agg(l.project_id || ' ' || l.category, l.figures) from public.spend_approval_line_figures(v_projects) l), '{}');
  return query
  select amt.id, r.route, r.reason,
         coalesce((select jsonb_agg((jsonb_build_object('id', pf2.id, 'full_name', pf2.full_name)
                            || public.spend_route_stood_for(r.stand_ins, pf2.id)) order by pf2.full_name)
                     from public.profiles pf2 where pf2.id = any (r.approver_ids)), '[]'::jsonb),
         amt.amount, r.line_budget, r.line_used
    from jsonb_to_recordset(v_requests) amt(id uuid, org_id uuid, project_id uuid, budget_category public.budget_category, currency text,
           requested_by_id uuid, amount numeric, submitted_at timestamptz)
    -- Decider = the viewer, unless the viewer is the requester (who never decides: SoD-a).
    cross join lateral public.spend_approval_route_from_figures(
           amt.org_id, amt.project_id, amt.budget_category, amt.amount, amt.currency, amt.requested_by_id,
           nullif(auth.uid(), amt.requested_by_id), amt.submitted_at,
           case when v_figures ? amt.project_id::text and amt.budget_category is not null and amt.amount >= 0
                then (v_figures->amt.project_id::text) || coalesce(v_lines->(amt.project_id || ' ' || amt.budget_category), '{"other_used":0,"foreign":false}'::jsonb)
                else '{}'::jsonb end, amt.id) r;
end $function$;
