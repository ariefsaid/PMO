-- The "who may approve" list of claims needs less memory on a database connection (#3778).
-- The figures were worked out inside the statement that also holds the routes, so its memory stayed in use while every inner read was prepared.
-- The list now reads the waiting claims, then the figures, then the routes, and a list without a waiting claim stops after the first step.
-- Same rows, amounts, refusals and access as before. The list had no order of its own; the rows now come in the order in which the claims are read.
-- Proof: supabase/tests/3335_approval_routes_memory.test.sql. Rollback: rollback/3338_claim_approval_routes_in_steps_down.sql.
-- drops: get_expense_claim_approval_routes(uuid[]) | "return query" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "with cl as materialized (" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "select c.id, c.org_id, c.claimant_id, c.project_id, c.budget_category, c.amount, c.currency, c.submitted_at," | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "c.imprest_float_id, c.imprest_month" | the same rule, now in the step that reads its rows
-- drops: get_expense_claim_approval_routes(uuid[]) | "where c.id = any (p_ids) and c.status = 'Submitted'" | the same rule, now in the step that reads its rows
-- drops: get_expense_claim_approval_routes(uuid[]) | "), pids as materialized (" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "select array(select distinct x.project_id from cl x" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active')) as ids" | the same rule, now in the step that reads its rows
-- drops: get_expense_claim_approval_routes(uuid[]) | "), pj as materialized (" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "select f.project_id, f.figures from pids, public.spend_approval_project_figures(pids.ids) f" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "), lf as materialized (" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "), base as materialized (" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "from cl c" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "left join pj on pj.project_id = c.project_id" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "left join lf on lf.project_id = c.project_id and lf.category = c.budget_category" | the same read, now a step of its own
-- drops: get_expense_claim_approval_routes(uuid[]) | "case when pj.project_id is not null and c.budget_category is not null and c.amount >= 0" | the same rule, now in the step that reads its rows
-- drops: get_expense_claim_approval_routes(uuid[]) | "then pj.figures || coalesce(lf.figures, '{\"other_used\":0,\"foreign\":false}'::jsonb)" | the same rule, now in the step that reads its rows
-- drops: get_expense_claim_approval_routes(uuid[]) | ";" | the same read, now a step of its own

create or replace function public.get_expense_claim_approval_routes(p_ids uuid[])
 RETURNS TABLE(claim_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric, is_exception boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_claims jsonb;    -- the waiting claims, in the order of the read
  v_projects uuid[];
  v_figures jsonb;   -- project -> its figures
  v_lines jsonb;     -- project and category -> the figures of the budget line
begin
  v_claims := (select jsonb_agg(jsonb_build_object('id', c.id, 'org_id', c.org_id, 'claimant_id', c.claimant_id, 'project_id', c.project_id,
                        'budget_category', c.budget_category, 'amount', c.amount, 'currency', c.currency, 'submitted_at', c.submitted_at,
                        'imprest_float_id', c.imprest_float_id, 'imprest_month', c.imprest_month))
                 from public.expense_claims c
                where c.id = any (p_ids) and c.status = 'Submitted');
  if v_claims is null then return; end if;   -- mut:no_claims_no_work
  v_projects := array(select distinct x.project_id from jsonb_to_recordset(v_claims) x(org_id uuid, project_id uuid, budget_category text, amount numeric)
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active'));
  v_figures := coalesce((select jsonb_object_agg(f.project_id, f.figures) from public.spend_approval_project_figures(v_projects) f), '{}');
  v_lines := coalesce((select jsonb_object_agg(l.project_id || ' ' || l.category, l.figures) from public.spend_approval_line_figures(v_projects) l), '{}');
  return query execute $q$
  with base as materialized (                         -- 3161: read once; the final list names exc several times
    select c.id, c.org_id, c.claimant_id, c.amount, r.route as p_route, r.reason, r.approver_ids, r.line_budget, r.line_used,
           r.stand_ins,                                                                                       -- 2910
           (c.imprest_float_id is not null and (select public.holds_spend_approval_authority(public.auth_role()))   -- 3161: asked once   -- mut:authority_once
            and c.amount > public.imprest_remaining(c.imprest_float_id, c.imprest_month, c.budget_category)) as exc,
           (select pl.approved_by from public.imprest_plans pl
             where pl.float_id = c.imprest_float_id and pl.month = c.imprest_month and pl.status = 'Approved') as plan_by
      from jsonb_to_recordset($1) c(id uuid, org_id uuid, claimant_id uuid, project_id uuid, budget_category public.budget_category, amount numeric,
             currency text, submitted_at timestamptz, imprest_float_id uuid, imprest_month date)
      cross join lateral public.spend_approval_route_from_figures(
             c.org_id, c.project_id, c.budget_category, c.amount, c.currency,
             c.claimant_id, nullif(auth.uid(), c.claimant_id), c.submitted_at,
             case when $2 ? c.project_id::text and c.budget_category is not null and c.amount >= 0
                  then ($2->c.project_id::text) || coalesce($3->(c.project_id || ' ' || c.budget_category), '{"other_used":0,"foreign":false}'::jsonb)
                  else '{}'::jsonb end, null::uuid) r),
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
         coalesce((select jsonb_agg((jsonb_build_object('id', pf.id, 'full_name', pf.full_name)
                            || case when b.exc then '{}'::jsonb else public.spend_route_stood_for(b.stand_ins, pf.id) end)
                           order by pf.full_name)
                     from public.profiles pf where pf.id = any (b.ids)), '[]'::jsonb),
         b.amount, b.line_budget, b.line_used, b.exc
    from routed b
  $q$ using v_claims, v_figures, v_lines;
end $function$;
