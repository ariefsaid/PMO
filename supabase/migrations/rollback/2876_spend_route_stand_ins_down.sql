-- Back to 2824's 10-argument route and 1016's claim routes; the stand-in rule is gone.
create or replace function public.spend_approval_route_from_figures(
  p_org_id       uuid,
  p_project_id   uuid,
  p_category     public.budget_category,
  p_amount       numeric,
  p_currency     text,
  p_requester_id uuid,
  p_decider_id   uuid,
  p_submitted_at timestamptz,
  p_figures      jsonb,
  p_procurement  uuid
) returns table (route text, reason text, approver_ids uuid[], line_budget numeric, line_used numeric)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare r record; v_def uuid[];
begin
  select * into r from public.spend_approval_route_from_figures(p_org_id, p_project_id, p_category, p_amount, p_currency,
         p_requester_id, p_decider_id, p_submitted_at, p_figures);
  if p_procurement is null or p_project_id is null or r.route not in ('flat', 'admin') then
    return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;
    return;
  end if;
  -- An organisation's own senior set is never overridden: where one is configured and nobody in it can decide, the route stays Admin-only as on dev.
  if r.route = 'admin' and exists (select 1 from public.spend_approvers_for_amount(p_org_id, null::uuid, p_amount, p_currency) sa
                                    where sa.org_id = p_org_id and sa.project_id is null) then   -- mut:default_senior_guard
    return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;
    return;
  end if;
  v_def := public.purchase_default_approver_ids(p_org_id, p_project_id, p_procurement, p_requester_id);
  if cardinality(v_def) = 0 then
    return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;
  elsif r.route = 'flat' then
    return query select 'flat'::text, r.reason, v_def, r.line_budget, r.line_used;                        -- mut:default_named
  else
    return query select 'project'::text, r.reason, v_def, r.line_budget, r.line_used;                     -- mut:default_admin_filled
  end if;
end; $$;

create or replace function public.get_expense_claim_approval_routes(p_ids uuid[])
returns table (claim_id uuid, route text, reason text, approvers jsonb,
               request_amount numeric, line_budget numeric, line_used numeric, is_exception boolean)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with cl as materialized (
    select c.id, c.org_id, c.claimant_id, c.project_id, c.budget_category, c.amount, c.currency, c.submitted_at,
           c.imprest_float_id, c.imprest_month
      from public.expense_claims c
     where c.id = any (p_ids) and c.status = 'Submitted'
  ), pids as materialized (
    select array(select distinct x.project_id from cl x
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0) as ids
  ), pj as materialized (
    select f.project_id, f.figures from pids, public.spend_approval_project_figures(pids.ids) f
  ), lf as materialized (
    select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l
  ), base as (
    select c.id, c.org_id, c.claimant_id, c.amount, r.route as p_route, r.reason, r.approver_ids, r.line_budget, r.line_used,
           (c.imprest_float_id is not null and public.holds_spend_approval_authority(public.auth_role())
            and c.amount > public.imprest_remaining(c.imprest_float_id, c.imprest_month, c.budget_category)) as exc,
           (select pl.approved_by from public.imprest_plans pl
             where pl.float_id = c.imprest_float_id and pl.month = c.imprest_month and pl.status = 'Approved') as plan_by
      from cl c
      left join pj on pj.project_id = c.project_id
      left join lf on lf.project_id = c.project_id and lf.category = c.budget_category
      cross join lateral public.spend_approval_route_from_figures(
             c.org_id, c.project_id, c.budget_category, c.amount, c.currency,
             c.claimant_id, nullif(auth.uid(), c.claimant_id), c.submitted_at,
             case when pj.project_id is not null and c.budget_category is not null and c.amount >= 0
                  then pj.figures || coalesce(lf.figures, '{"other_used":0,"foreign":false}'::jsonb)
                  else '{}'::jsonb end) r),
  routed as (
    select b.*, case when b.exc then s.ids else b.approver_ids end as ids
      from base b
      left join lateral (
        select coalesce(array_agg(sa.profile_id order by sa.profile_id) filter (
                 where sa.profile_id is distinct from b.claimant_id and sa.profile_id is distinct from b.plan_by
                   and pf.status = 'active' and pf.org_id = b.org_id and public.holds_spend_approval_authority(pf.role)), '{}') as ids
          from public.spend_approvers sa join public.profiles pf on pf.id = sa.profile_id
         where sa.org_id = b.org_id and sa.project_id is null) s on b.exc)
  select b.id,
         case when not b.exc then b.p_route when cardinality(b.ids) > 0 then 'org' else 'admin' end,
         b.reason,
         coalesce((select jsonb_agg(jsonb_build_object('id', pf.id, 'full_name', pf.full_name) order by pf.full_name)
                     from public.profiles pf where pf.id = any (b.ids)), '[]'::jsonb),
         b.amount, b.line_budget, b.line_used, b.exc
    from routed b
$$;

drop function public.spend_route_stand_ins(uuid, text, uuid[], uuid, uuid);
