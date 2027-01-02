-- Rollback of 3339: the definition live before it.

CREATE OR REPLACE FUNCTION public.get_procurement_approval_routes(p_ids uuid[])
 RETURNS TABLE(procurement_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with req as materialized (
    select p.id, p.org_id, p.project_id, p.budget_category, p.currency, p.requested_by_id, p.total_value
      from public.procurements p
     where p.id = any (p_ids) and p.status = 'Requested'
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
  ), amt as materialized (
    select req.*, a.amount, ev.submitted_at
      from req
      left join it on it.procurement_id = req.id
      left join ev on ev.procurement_id = req.id
      -- Same CASE as procurement_request_amount (0243): a negative header or line is untrustworthy -> NULL.
      cross join lateral (select case when req.total_value < 0 or coalesce(it.has_negative, false) then null
                                      else greatest(req.total_value, coalesce(it.total, 0)) end as amount) a
  ), pids as materialized (
    select array(select distinct x.project_id from amt x
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active')) as ids
  ), pf as materialized (
    select f.project_id, f.figures from pids, public.spend_approval_project_figures(pids.ids) f
  ), lf as materialized (
    select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l
  )
  select amt.id, r.route, r.reason,
         coalesce((select jsonb_agg((jsonb_build_object('id', pf2.id, 'full_name', pf2.full_name)
                            || public.spend_route_stood_for(r.stand_ins, pf2.id)) order by pf2.full_name)
                     from public.profiles pf2 where pf2.id = any (r.approver_ids)), '[]'::jsonb),
         amt.amount, r.line_budget, r.line_used
    from amt
    left join pf on pf.project_id = amt.project_id
    left join lf on lf.project_id = amt.project_id and lf.category = amt.budget_category
    -- Decider = the viewer, unless the viewer is the requester (who never decides: SoD-a).
    cross join lateral public.spend_approval_route_from_figures(
           amt.org_id, amt.project_id, amt.budget_category, amt.amount, amt.currency, amt.requested_by_id,
           nullif(auth.uid(), amt.requested_by_id), amt.submitted_at,
           case when pf.project_id is not null and amt.budget_category is not null and amt.amount >= 0
                then pf.figures || coalesce(lf.figures, '{"other_used":0,"foreign":false}'::jsonb)
                else '{}'::jsonb end, amt.id) r
  ;
end $function$;
