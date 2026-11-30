-- 2910_spend_route_stand_ins.sql — a manager's stand-in decides purchases and expense claims routed to that manager (#3233).
-- Reuses the approval stand-ins Admins (or the person away) already set for material requests (approval_stand_ins, 1000).
-- One rule, at the route every decision, notification and screen reads (spend_approval_route_from_figures, 10 arguments):
-- on a 'project' or 'org' route, a named approver's in-window, unrevoked stand-in is named too, when the stand-in is an
-- active member of the same organisation who holds spend approval authority, and is neither the requester nor the
-- purchase's own requester. One hop: only the named approvers' own stand-ins are added (a stand-in's stand-in never is).
-- Fail closed: no stand-in row, a lapsed window, a revoked row, a disabled person or a lower access level adds nobody.
-- Flat routes (anyone with authority) and Admin-only routes are unchanged; the out-of-plan site cash route is unchanged.
-- get_expense_claim_approval_routes now reads the same route (10 arguments, no purchase), so a claim shows its stand-in.
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "declare r record; v_def uuid[];" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "if p_procurement is null or p_project_id is null or r.route not in ('flat', 'admin') then" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "if r.route = 'admin' and exists (select 1 from public.spend_approvers_for_amount(p_org_id, null::uuid, p_amount, p_currency) sa" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "where sa.org_id = p_org_id and sa.project_id is null) then" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "if cardinality(v_def) = 0 then" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "elsif r.route = 'flat' then" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select 'flat'::text, r.reason, v_def, r.line_budget, r.line_used;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "else" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select 'project'::text, r.reason, v_def, r.line_budget, r.line_used;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "end if;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;" | each early return now falls through to the single return
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;" | each early return now falls through to the single return
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return;" | each early return now falls through to the single return
-- drops: get_expense_claim_approval_routes(uuid[]) | "else '{}'::jsonb end) r)," | read the 10-argument route so the stand-in rule applies
-- Proven by supabase/tests/2910_spend_route_stand_ins.test.sql.
-- Rollback: supabase/migrations/rollback/2910_spend_route_stand_ins_down.sql

create or replace function public.spend_route_stand_ins(p_org uuid, p_route text, p_ids uuid[], p_requester uuid, p_procurement uuid)
returns uuid[]
  -- Security invoker: the caller's own row access (same organisation, active member) decides which stand-ins it reads.
  language sql stable security invoker set search_path = pg_catalog, public, pg_temp as $$
  select case
    when p_route is distinct from 'project' and p_route is distinct from 'org' then p_ids                  -- mut:standin_routes
    when p_org is distinct from public.auth_org_id() or cardinality(coalesce(p_ids, '{}')) = 0 then p_ids
    else (select coalesce(array_agg(u.id order by u.id), '{}') from (
      select x as id from unnest(p_ids) x
      union
      select s.stand_in_id
        from public.approval_stand_ins s
        join public.profiles d on d.id = s.delegator_id and d.org_id = p_org and d.status = 'active'
        join public.profiles me on me.id = s.stand_in_id and me.org_id = p_org and me.status = 'active'
       where s.org_id = p_org and s.delegator_id = any (p_ids) and s.revoked_at is null
         and public.org_today(p_org) between s.starts_on and s.ends_on                                     -- mut:standin_window
         and public.holds_spend_approval_authority(me.role)                                                -- mut:standin_rank
         and s.stand_in_id is distinct from p_requester                                                    -- mut:standin_not_requester
         and s.stand_in_id is distinct from (select pr.requested_by_id from public.procurements pr
                                              where pr.id = p_procurement and pr.org_id = p_org)) u) end
$$;
revoke all on function public.spend_route_stand_ins(uuid, text, uuid[], uuid, uuid) from public, anon;
grant execute on function public.spend_route_stand_ins(uuid, text, uuid[], uuid, uuid) to authenticated;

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
declare r record; v_def uuid[]; v_route text; v_ids uuid[];
begin
  select * into r from public.spend_approval_route_from_figures(p_org_id, p_project_id, p_category, p_amount, p_currency,
         p_requester_id, p_decider_id, p_submitted_at, p_figures);
  v_route := r.route; v_ids := r.approver_ids;
  if p_procurement is not null and p_project_id is not null and r.route in ('flat', 'admin')
     -- An organisation's own senior set is never overridden: where one is configured and nobody in it can decide, the route stays Admin-only as on dev.
     and not (r.route = 'admin' and exists (select 1 from public.spend_approvers_for_amount(p_org_id, null::uuid, p_amount, p_currency) sa
                                             where sa.org_id = p_org_id and sa.project_id is null)) then   -- mut:default_senior_guard
    v_def := public.purchase_default_approver_ids(p_org_id, p_project_id, p_procurement, p_requester_id);
    if cardinality(v_def) > 0 then
      v_ids := v_def;                                                                                     -- mut:default_named
      if r.route = 'admin' then v_route := 'project'; end if;                                             -- mut:default_admin_filled
    end if;
  end if;
  -- 2910: a named approver's stand-in is named too (one hop, never the requester).
  return query select v_route, r.reason,
         public.spend_route_stand_ins(p_org_id, v_route, v_ids, p_requester_id, p_procurement),           -- mut:standin_applied
         r.line_budget, r.line_used;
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
                  else '{}'::jsonb end, null::uuid) r),   -- 2910: the 10-argument route (the stand-in rule)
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
