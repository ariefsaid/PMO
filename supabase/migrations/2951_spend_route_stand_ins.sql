-- 2951_spend_route_stand_ins.sql — a project manager's stand-in decides the spending routed to that manager, when the
-- stand-in is marked for spending (#3233; OD-SCOPE-3 amendment, Director 30 Nov 2026). Spec: docs/specs/spend-stand-ins.spec.md.
-- Reuses the approval stand-ins (approval_stand_ins, 1000) with a new mark, covers_spending, default false: a stand-in set for
-- material requests decides no spending until the person away (at their own access level or below) or an Admin marks it.
-- One rule, at the route every decision, notification and screen reads (spend_approval_route_from_figures, 10 arguments):
-- a stand-in is named beside a named approver only when ALL hold —
--   the route on dev is 'project' and the request is within budget (never senior, over-budget, unknown-figure or Admin-only);
--   amount tiers are off for the organisation (a tiered route takes no stand-in);
--   the person away is the project's own manager or deputy and is named on the route;
--   the row is marked for spending, in window and not revoked; both people are active members of the organisation;
--   the stand-in holds spend approval authority and is neither the requester nor the purchase's own requester.
-- One hop: a stand-in's stand-in is never added. Fail closed: anything missing adds nobody.
-- The stand-in also carries the person away's separation of duties: no stand-in for a person away who activated the project's
-- active budget (DD-APR-3) or who raised the purchase; the person away never pays what was decided for them (approver is not
-- payer); and a mark the person away set holds only while the stand-in stays at their access level or below.
-- A deputy's stand-in marked for spending reads the project's money page, as a manager's stand-in already does (2769).
-- The route now also returns stand_ins ([{"id": stand-in, "for": person away}]), so every spending decision's audit line records
-- acting_for (the person the decider stood in for; empty when the decider is on the route in their own right), and the purchase
-- and claim screens show "<stand-in> for <person away>".
-- drops: get_expense_claim_approval_routes(uuid[]) | "else '{}'::jsonb end) r)," | each approver entry gains the person a stand-in stands for
-- drops: get_expense_claim_approval_routes(uuid[]) | "coalesce((select jsonb_agg(jsonb_build_object('id', pf.id, 'full_name', pf.full_name) order by pf.full_name)" | each approver entry gains the person a stand-in stands for
-- drops: get_procurement_approval_routes(uuid[]) | "coalesce((select jsonb_agg(jsonb_build_object('id', pf2.id, 'full_name', pf2.full_name) order by pf2.full_name)" | each approver entry gains the person a stand-in stands for
-- drops: spend_approval_route(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,uuid) | "select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used" | the route also returns its stand_ins
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "declare r record; v_def uuid[];" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "if p_procurement is null or p_project_id is null or r.route not in ('flat', 'admin') then" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "if r.route = 'admin' and exists (select 1 from public.spend_approvers_for_amount(p_org_id, null::uuid, p_amount, p_currency) sa" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "where sa.org_id = p_org_id and sa.project_id is null) then" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "if cardinality(v_def) = 0 then" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "elsif r.route = 'flat' then" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select 'flat'::text, r.reason, v_def, r.line_budget, r.line_used;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "else" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: spend_approval_route_from_figures(uuid,uuid,public.budget_category,numeric,text,uuid,uuid,timestamptz,jsonb,uuid) | "return query select 'project'::text, r.reason, v_def, r.line_budget, r.line_used;" | the same 2824 outcomes in one flow, ending in a single return through the stand-in rule
-- drops: procurement_amount_approver(uuid,uuid) | "and v.status in ('Approved', 'Revised')))" | the variation arm now continues with the stood-for arm
-- Proven by supabase/tests/2951_spend_route_stand_ins.test.sql.
-- Rollback: supabase/migrations/rollback/2951_spend_route_stand_ins_down.sql

alter table public.approval_stand_ins add column covers_spending boolean not null default false;
alter table public.approval_stand_ins add column covers_spending_by uuid;   -- who set the mark (no FK: postgrest embed rule, 1000)

-- The person away (at their access level or below) or an Admin marks a stand-in for spending, or clears the mark. Audited.
create or replace function public.set_stand_in_covers_spending(p_id uuid, p_covers boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_uid uuid := auth.uid(); s public.approval_stand_ins; v_role public.user_role;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if p_covers is null then
    raise exception 'STAND_IN_SPENDING: say whether the stand-in decides spending' using errcode = '22004'; end if;
  select * into s from public.approval_stand_ins x where x.id = p_id and x.org_id = v_org for update;
  if not found then raise exception 'MRQ_NOT_FOUND: the stand-in is not in your organisation' using errcode = 'P0002'; end if;
  if s.delegator_id is distinct from v_uid and public.auth_role() is distinct from 'Admin' then                -- mut:mark_who
    raise exception 'STAND_IN_SPENDING: only the person away, or an Admin, decides what their stand-in covers' using errcode = '42501'; end if;
  if p_covers and (s.revoked_at is not null or s.ends_on < public.org_today(v_org)) then
    raise exception 'STAND_IN_SPENDING: this stand-in has ended' using errcode = 'P0001'; end if;
  select pf.role into v_role from public.profiles pf where pf.id = s.stand_in_id and pf.org_id = v_org;
  if p_covers and public.auth_role() is distinct from 'Admin'
     and not coalesce(public.role_rank(v_role) <= public.role_rank(public.auth_role()), false) then            -- mut:mark_rank
    raise exception 'STAND_IN_SPENDING: a stand-in for spending holds your access level or below' using errcode = '42501'; end if;
  if s.covers_spending is distinct from p_covers then
    update public.approval_stand_ins set covers_spending = p_covers, covers_spending_by = case when p_covers then v_uid end
     where id = s.id;
    perform public.log_audit('approval_stand_in.covers_spending_set', v_org, v_uid, s.id,
      jsonb_build_object('covers_spending', p_covers, 'delegator_id', s.delegator_id, 'stand_in_id', s.stand_in_id));  -- mut:mark_audit
  end if;
end $$;
revoke all on function public.set_stand_in_covers_spending(uuid, boolean) from public, anon;
grant execute on function public.set_stand_in_covers_spending(uuid, boolean) to authenticated;

-- The stand-ins a route adds, as [{"id": stand-in, "for": person away}]. Only stand-ins not already named are listed.
-- Security invoker: the caller's own row access (same organisation, active member) decides which stand-ins it reads.
create or replace function public.spend_route_stand_ins(p_org uuid, p_project uuid, p_route text, p_reason text, p_ids uuid[],
                                                        p_requester uuid, p_procurement uuid)
returns jsonb
  language sql stable security invoker set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.stand_in_id, 'for', s.delegator_id) order by s.stand_in_id, s.delegator_id), '[]'::jsonb)
    from public.approval_stand_ins s
    join public.projects j on j.id = p_project and j.org_id = p_org
    join public.profiles d on d.id = s.delegator_id and d.org_id = p_org and d.status = 'active'                -- mut:standin_delegator_active
    join public.profiles me on me.id = s.stand_in_id and me.org_id = p_org and me.status = 'active'
   where p_route = 'project'                                                                                   -- mut:standin_routes
     and p_reason = 'within_budget'                                                                            -- mut:standin_within
     and p_org = public.auth_org_id()
     and not coalesce((select st.tiers_enabled from public.spend_approval_settings st where st.org_id = p_org), false)  -- mut:standin_no_tiers
     and s.org_id = p_org and s.covers_spending                                                                -- mut:standin_flag
     and s.delegator_id = any (p_ids)
     and s.delegator_id in (j.project_manager_id, j.deputy_manager_id)                                         -- mut:standin_manager
     and not (s.stand_in_id = any (p_ids))
     and s.revoked_at is null
     and public.org_today(p_org) between s.starts_on and s.ends_on                                             -- mut:standin_window
     and public.holds_spend_approval_authority(me.role)                                                        -- mut:standin_rank
     and s.stand_in_id is distinct from p_requester                                                            -- mut:standin_not_requester
     and s.stand_in_id is distinct from (select pr.requested_by_id from public.procurements pr
                                          where pr.id = p_procurement and pr.org_id = p_org)                   -- mut:standin_not_purchase_requester
     -- the person away's own separation of duties travels with the stand-in
     and s.delegator_id is distinct from p_requester
     and s.delegator_id is distinct from (select pr.requested_by_id from public.procurements pr
                                           where pr.id = p_procurement and pr.org_id = p_org)                  -- mut:delegator_not_purchase_requester
     and not exists (select 1 from public.audit_events a
                       join public.budget_versions v on v.id = a.entity_id
                      where a.org_id = p_org and v.org_id = p_org and v.project_id = p_project and v.status = 'Active'
                        and a.action = 'budget_version.update' and a.detail->>'to_status' = 'Active'
                        and a.detail->>'from_status' is distinct from 'Active'
                        and a.actor_id = s.delegator_id)                                                       -- mut:delegator_not_budget_setter
     -- a mark the person away set holds only while the stand-in stays at their access level or below (an Admin's mark stands)
     and (s.covers_spending_by is distinct from s.delegator_id
          or public.role_rank(me.role) <= public.role_rank(d.role))                                            -- mut:standin_rank_now
$$;
revoke all on function public.spend_route_stand_ins(uuid, uuid, text, text, uuid[], uuid, uuid) from public, anon;
grant execute on function public.spend_route_stand_ins(uuid, uuid, text, text, uuid[], uuid, uuid) to authenticated;

-- The person (or people) the decider stood in for, from a route's stand_ins: the decision's acting_for.
create or replace function public.spend_route_acting_for(p_stand_ins jsonb, p_decider uuid) returns jsonb
  language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(jsonb_agg(e->'for' order by e->>'for'), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_stand_ins, '[]'::jsonb)) e
   where e->>'id' = p_decider::text
$$;
revoke all on function public.spend_route_acting_for(jsonb, uuid) from public, anon;
grant execute on function public.spend_route_acting_for(jsonb, uuid) to authenticated;

-- An approver's screen entry gains {"for_name": "<person away>"} when they are on the route as a stand-in.
create or replace function public.spend_route_stood_for(p_stand_ins jsonb, p_id uuid) returns jsonb
  language sql stable security invoker set search_path = pg_catalog, public, pg_temp as $$
  select coalesce((select jsonb_build_object('for_name', string_agg(d.full_name, ', ' order by d.full_name))
                     from jsonb_array_elements(coalesce(p_stand_ins, '[]'::jsonb)) e
                     join public.profiles d on d.id = (e->>'for')::uuid
                    where e->>'id' = p_id::text
                   having count(*) > 0), '{}'::jsonb)
$$;
revoke all on function public.spend_route_stood_for(jsonb, uuid) from public, anon;
grant execute on function public.spend_route_stood_for(jsonb, uuid) to authenticated;

-- Approver is not payer for the person a stand-in decided for too: every path to Paid asks this (the update guard, 0362).
create or replace function public.procurement_amount_approver(p_proc uuid, p_uid uuid) returns boolean
language sql stable security definer set search_path = public, pg_catalog, pg_temp as $$
  select p_uid is not null and (
    exists (select 1 from public.procurements p where p.id = p_proc and (p.approved_by_id = p_uid or p.amount_approved_by_id = p_uid))
    or exists (select 1 from public.po_variations v where v.procurement_id = p_proc and v.approved_by = p_uid
                and v.status in ('Approved', 'Revised'))
    -- 2910: a decision a stand-in took for this person (acting_for on the purchase's or its variations' audit lines)
    or exists (select 1 from public.audit_events a
                where a.action in ('procurement.approval_route', 'procurement.amount_approved', 'po_variation.approve')
                  and (a.entity_id = p_proc
                       or a.entity_id in (select v2.id from public.po_variations v2 where v2.procurement_id = p_proc))
                  and coalesce(a.detail->'acting_for', '[]'::jsonb) ? p_uid::text))                         -- mut:payer_stood_for
$$;

-- A deputy's stand-in marked for spending reads the project's money page too (a manager's stand-in already does, 2769).
create or replace function public.actor_money_projects() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id from public.projects p
   where public.assert_not_light() and p.org_id = public.auth_org_id()
     and (p.project_manager_id = auth.uid()                                                         -- mut:pm_scope_own
          or p.deputy_manager_id = auth.uid()                                                       -- mut:pm_scope_deputy
          or p.project_manager_id in (
               select s.delegator_id from public.approval_stand_ins s
                where s.org_id = p.org_id and s.stand_in_id = auth.uid() and s.revoked_at is null
                  and public.native_org_today(p.org_id) between s.starts_on and s.ends_on)
          or p.deputy_manager_id in (
               select s.delegator_id from public.approval_stand_ins s
                where s.org_id = p.org_id and s.stand_in_id = auth.uid() and s.revoked_at is null and s.covers_spending
                  and public.native_org_today(p.org_id) between s.starts_on and s.ends_on))          -- mut:pm_scope_deputy_standin
$$;

-- The route gains its stand_ins column, so both route functions are dropped and created again (every caller reads the
-- result into a record or by column name).
drop function public.spend_approval_route(uuid, uuid, public.budget_category, numeric, text, uuid, uuid, timestamptz, uuid);
drop function public.spend_approval_route_from_figures(uuid, uuid, public.budget_category, numeric, text, uuid, uuid, timestamptz, jsonb, uuid);

create function public.spend_approval_route_from_figures(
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
) returns table (route text, reason text, approver_ids uuid[], line_budget numeric, line_used numeric, stand_ins jsonb)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare r record; v_def uuid[]; v_route text; v_ids uuid[]; v_si jsonb;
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
  -- 2910: stand-ins only on dev's own 'project' route (never a default filling an Admin-only route).
  v_si := public.spend_route_stand_ins(p_org_id, p_project_id, r.route, r.reason, v_ids, p_requester_id, p_procurement);
  if jsonb_array_length(v_si) > 0 then
    v_ids := array(select distinct x from unnest(v_ids || array(select (e->>'id')::uuid from jsonb_array_elements(v_si) e)) x order by x);  -- mut:standin_applied
  end if;
  return query select v_route, r.reason, v_ids, r.line_budget, r.line_used, v_si;
end; $$;
revoke all on function public.spend_approval_route_from_figures(uuid, uuid, public.budget_category, numeric, text, uuid, uuid, timestamptz, jsonb, uuid) from public, anon;
grant execute on function public.spend_approval_route_from_figures(uuid, uuid, public.budget_category, numeric, text, uuid, uuid, timestamptz, jsonb, uuid) to authenticated;
comment on function public.spend_approval_route_from_figures(uuid, uuid, public.budget_category, numeric, text, uuid, uuid, timestamptz, jsonb, uuid) is
  'DISPLAY ONLY. Dev''s route over figures plus the purchase default approvers: named on a flat route, and deciding where the route would be Admin-only. Every decision calls spend_approval_route.';

create function public.spend_approval_route(
  p_org_id       uuid,
  p_project_id   uuid,
  p_category     public.budget_category,
  p_amount       numeric,
  p_currency     text,
  p_requester_id uuid,
  p_decider_id   uuid        default null,
  p_submitted_at timestamptz default null,
  p_procurement  uuid        default null
) returns table (route text, reason text, approver_ids uuid[], line_budget numeric, line_used numeric, stand_ins jsonb)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select r.route, r.reason, r.approver_ids, r.line_budget, r.line_used, r.stand_ins
    from public.spend_approval_route_from_figures(p_org_id, p_project_id, p_category, p_amount, p_currency,
           p_requester_id, p_decider_id, p_submitted_at,
           case when p_project_id is not null and p_category is not null and p_amount >= 0
                     and public.is_active_member() and public.holds_spend_approval_authority(public.auth_role())
                then coalesce((select f.figures from public.spend_approval_project_figures(array[p_project_id]) f), '{}'::jsonb)
                     || coalesce((select l.figures from public.spend_approval_line_figures(array[p_project_id]) l where l.category = p_category),
                                 '{"other_used":0,"foreign":false}'::jsonb)
                else '{}'::jsonb end, p_procurement) r
$$;
revoke all on function public.spend_approval_route(uuid, uuid, public.budget_category, numeric, text, uuid, uuid, timestamptz, uuid) from public, anon;
grant execute on function public.spend_approval_route(uuid, uuid, public.budget_category, numeric, text, uuid, uuid, timestamptz, uuid) to authenticated;

-- The screens: an approver standing in shows the person away.
create or replace function public.get_procurement_approval_routes(p_ids uuid[])
returns table (procurement_id uuid, route text, reason text, approvers jsonb,
               request_amount numeric, line_budget numeric, line_used numeric)
  language sql stable security invoker set search_path = public, pg_temp as $$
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
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0) as ids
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
$$;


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
           r.stand_ins,                                                                                       -- 2910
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
$$;

-- Every spending decision records acting_for beside the route (empty when the decider is on the route in their own right).
create or replace function public.transition_procurement(p_id uuid, p_to procurement_status, p_notes text default null)
  returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_from procurement_status; v_org uuid; v_requester uuid; v_approver uuid;
  v_project uuid; v_category public.budget_category; v_currency text; v_amount numeric; v_route record;
  v_pr_id uuid; v_pr_no text;                                                                          -- 0766
  v_role user_role := auth_role(); v_uid uuid := auth.uid(); v_is_admin boolean;
  v_gate text;                                                                                         -- 0362
  v_wo uuid; v_disc uuid;                                                               -- 1580
  v_legal jsonb := jsonb_build_object(
    'Draft',           jsonb_build_array('Requested','Cancelled','Ordered','Received','Vendor Invoiced','Paid'),   -- 0362 skips
    'Requested',       jsonb_build_array('Approved','Rejected','Cancelled'),
    'Approved',        jsonb_build_array('Vendor Quoted','Ordered','Cancelled','Received','Vendor Invoiced','Paid'), -- 0362 skips
    'Vendor Quoted',   jsonb_build_array('Cancelled'),
    'Quote Selected',  jsonb_build_array('Ordered','Cancelled','Received','Vendor Invoiced','Paid'),               -- 0362 skips
    'Ordered',         jsonb_build_array('Received','Cancelled','Vendor Invoiced','Paid'),                         -- 0362 skips
    'Received',        jsonb_build_array('Vendor Invoiced','Cancelled','Paid'),                                    -- 0362 skip
    'Vendor Invoiced', jsonb_build_array('Paid','Cancelled'),
    'Rejected',        jsonb_build_array('Draft'),
    'Paid',            jsonb_build_array(),
    'Cancelled',       jsonb_build_array());
  v_allowed_roles text[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := (v_role = 'Admin');
  select status, org_id, requested_by_id, approved_by_id, project_id, budget_category, currency, work_order_id, discipline_id   -- 1580
    into v_from, v_org, v_requester, v_approver, v_project, v_category, v_currency, v_wo, v_disc
    from public.procurements where id = p_id for update;
  if v_from is null then raise exception 'procurement not found' using errcode = 'P0002'; end if;
  if v_org is distinct from auth_org_id() then raise exception 'not authorized' using errcode = '42501'; end if;
  -- FR-PLN-006 closure: cancelling or rejecting an EXISTING purchase is a CLOSING transition (paid closes
  -- an already-invoiced one); a switch-off must not strand it. Every forward/minting transition is gated.
  if p_to is null or p_to::text not in ('Cancelled','Rejected','Paid') then
    perform public.assert_feature_on(public.auth_org_id(), 'procurement');
  end if;

  if exists(select 1 from public.procurements where id=p_id and record_only) then
    v_gate := public.record_only_step_refusal(p_id,case p_to::text when 'Ordered' then 'purchase-order' when 'Received' then 'goods-receipt' when 'Vendor Invoiced' then 'purchase-invoice' when 'Paid' then 'paid' when 'Cancelled' then 'cancel' else 'unknown' end,null);
    if v_gate is not null then raise exception '%' ,v_gate using errcode='42501'; end if;
  end if;

  -- 0362 FR-PFE-006: a document step the purchase already holds is a no-op — its current step, or a lower step it
  -- has evidence for (e.g. Received, then a request for Ordered once an order is recorded).
  if p_to::text in ('Ordered','Received','Vendor Invoiced','Paid')
     and (v_from = p_to
          or (public.procurement_step_rank(p_to) < public.procurement_step_rank(v_from)
              and (exists (select 1 from public.purchase_orders x where p_to = 'Ordered' and x.procurement_id = p_id)
                   or exists (select 1 from public.procurement_receipts x where p_to = 'Received' and x.procurement_id = p_id)
                   or exists (select 1 from public.procurement_invoices x where p_to = 'Vendor Invoiced' and x.procurement_id = p_id
                                and coalesce(x.erp_docstatus, 1) <> 2 and x.erp_cancelled_at is null)
                   or exists (select 1 from public.procurement_erp_links l
                                join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                               where l.procurement_id = p_id and d.erp_docstatus = 1
                                 and d.erp_doctype = case p_to::text when 'Ordered' then 'Purchase Order'
                                                     when 'Received' then 'Purchase Receipt' else 'Purchase Invoice' end)))) then
    return;
  end if;

  if public.record_only_step_refusal(p_id) is not null then
    raise exception 'record_only_forward_step_refused' using errcode = '42501';
  end if;

  if v_from = 'Vendor Quoted' and p_to = 'Quote Selected' then
    raise exception 'select a quote to move to Quote Selected' using errcode = 'P0001';
  end if;
  if not (v_legal -> v_from::text) ? p_to::text then
    raise exception 'illegal transition % -> %', v_from, p_to using errcode = 'P0001';
  end if;
  -- 0749 (#1607): an ERP-owned purchase places its order through the connected system, never as a PMO-only row.
  if p_to = 'Ordered' and public.domain_externally_owned(v_org, 'procurement')
     and not coalesce(public.pre_cutover_procurement(p_id), false) then
    raise exception 'This purchase is managed in your connected system. Record the purchase order to place the order there.'
      using errcode = '42501';
  end if;

  if v_from='Requested' and p_to in ('Approved','Rejected')
    and (public.equipment_plan_purchase_submit_context(p_id)->>'is_submitter')::boolean then
    raise exception 'separation of duties: submitter cannot approve own procurement' using errcode='42501';
  end if;

  -- SoD-a (requester ≠ approver), outside the Admin skip (OD-PROC-8).
  if v_from = 'Requested' and p_to in ('Approved','Rejected') and v_uid = v_requester then
    raise exception 'separation of duties: requester cannot approve/reject own procurement' using errcode = '42501';
  end if;
  -- SoD-b (approver ≠ payer) on every path to Paid; the update guard re-checks it (0362, FR-PFE-016).
  if p_to = 'Paid' and v_uid = v_approver then
    raise exception 'separation of duties: approver cannot pay own procurement' using errcode = '42501';
  end if;

  -- 0362 FR-PFE-010: org purchase rules.
  if p_to::text in ('Ordered','Received','Vendor Invoiced','Paid') then
    v_gate := public.procurement_gate_violation(p_id, p_to);
    if v_gate is not null then
      raise exception '%', public.procurement_gate_message(v_gate) using errcode = '23514', detail = v_gate;
    end if;
  end if;

  if v_from = 'Requested' and p_to in ('Approved','Rejected') then
    if v_project is not null then
      -- 1017: whole-project test lock, taken before the line lock (project -> line, everywhere).
      perform pg_advisory_xact_lock(hashtextextended('spend-project:' || v_project::text, 0));
      if v_category is not null then
        perform pg_advisory_xact_lock(hashtextextended('spend-line:' || v_project::text || ':' || v_category::text, 0));
      end if;
    end if;
    v_amount := public.procurement_request_amount(p_id);
    select * into v_route from public.spend_approval_route(v_org, v_project, v_category, v_amount, v_currency, v_requester,
             v_uid, public.procurement_submitted_at(p_id), p_id);
    if coalesce(v_route.route, 'senior') <> 'flat' and not v_is_admin
       and not coalesce(v_uid = any (v_route.approver_ids), false) then
      if v_route.route = 'admin' then
        raise exception 'approval routing: % requires an Admin (no senior approver is eligible)', v_route.reason using errcode = '42501';
      end if;
      raise exception 'approval routing: % requires a named approver', coalesce(v_route.reason, 'unknown') using errcode = '42501';
    end if;
    perform public.log_audit('procurement.approval_route', v_org, v_uid, p_id,
      jsonb_build_object('to', p_to::text, 'route', v_route.route, 'reason', v_route.reason,
        'request_amount', v_amount, 'line_budget', v_route.line_budget, 'line_used', v_route.line_used,
        'budget_category', v_category::text,
        'acting_for', public.spend_route_acting_for(v_route.stand_ins, v_uid),                                    -- 2910
        'break_glass', (coalesce(v_route.route, 'senior') <> 'flat' and v_is_admin
                        and not coalesce(v_uid = any (v_route.approver_ids), false))));
  end if;

  if v_from = 'Ordered' and p_to = 'Received' then
    if not public.delivery_record_may_decide(p_id) then
      raise exception 'not authorized for transition % -> %', v_from, p_to using errcode = '42501';
    end if;
  elsif not v_is_admin then
    declare v_is_requester boolean := (v_uid is not null and v_uid = v_requester);
    begin
      if p_to = 'Cancelled' then
        if v_from in ('Draft','Requested') and v_is_requester then
          v_allowed_roles := array['Executive','Project Manager','Finance','Engineer'];
        else
          v_allowed_roles := array['Project Manager','Finance','Executive'];
        end if;
      else
        v_allowed_roles := case
          when v_from = 'Draft'     and p_to = 'Requested' then case when v_is_requester or (public.equipment_plan_purchase_submit_context(p_id)->>'may_submit')::boolean then array['Executive','Project Manager','Finance','Engineer'] else array[]::text[] end
          when v_from = 'Requested' and p_to in ('Approved','Rejected') then array['Project Manager','Finance','Executive']
          when v_from = 'Rejected'  and p_to = 'Draft' then case when v_is_requester then array['Executive','Project Manager','Finance','Engineer'] else array[]::text[] end
          when v_from = 'Approved'  and p_to = 'Vendor Quoted' then array['Project Manager','Finance']
          when p_to = 'Ordered'                                then array['Project Manager','Finance']                    -- 0362: also from Draft
          when p_to = 'Received'                               then array['Project Manager','Finance']                    -- 0362: skip into Received
          when p_to = 'Vendor Invoiced'                        then array['Finance']
          when p_to = 'Paid'                                   then array['Finance']
          else array[]::text[]
        end;
      end if;
      if not (v_role::text = any (v_allowed_roles)) then
        -- 1842 roles-that-decide FR-RTD-009/010: a person who fills one of the organisation's ordering job roles orders an
        -- approved purchase; never one that skipped approval. Everyone else meets today's refusal, worded for ordering.
        if v_from = 'Approved' and p_to = 'Vendor Quoted' and public.actor_may_order_purchases() then
          null; -- the ordering right also starts sourcing
        elsif p_to = 'Ordered' and public.actor_may_order_purchases() then                              -- mut:order_gate
          if v_from not in ('Approved', 'Quote Selected') then                                        -- mut:order_approved
            raise exception 'PO_ORDER_NOT_APPROVED: this purchase has not been approved yet, so it cannot be ordered'
              using errcode = '42501';
          end if;
        elsif p_to = 'Ordered' then
          raise exception 'PO_ORDER_FORBIDDEN: you cannot order purchases; ask an Admin to name your built-in role as one that orders'
            using errcode = '42501';
        else
          raise exception 'not authorized for transition % -> %', v_from, p_to using errcode = '42501';
        end if;
      end if;
    end;
  end if;

  -- 0766 (#1986): a purchase request captured while the purchase was still Draft is the request this transition submits.
  if p_to = 'Requested' then
    select r.id, r.pr_number into v_pr_id, v_pr_no from public.purchase_requests r
     where r.procurement_id = p_id and r.status = 'Draft' and r.import_key is null and r.pr_number is not null
       and (select pr_number from public.procurements where id = p_id) is null
     order by r.created_at limit 1 for update;
  end if;

  update public.procurements set
    status             = p_to,
    pr_number          = case when p_to = 'Requested' then coalesce(pr_number, v_pr_no, next_procurement_doc_number(org_id, 'PR')) else pr_number end,
    po_number          = case when p_to = 'Ordered'   then coalesce(po_number, next_procurement_doc_number(org_id, 'PO')) else po_number end,
    approved_by_id     = case when p_to = 'Approved'  then v_uid  else approved_by_id end,
    approval_notes     = case when p_to = 'Approved'  then p_notes else approval_notes end,
    rejection_notes    = case when p_to = 'Rejected'  then p_notes else rejection_notes end,
    vendor_invoiced_at = case when p_to in ('Vendor Invoiced','Paid') then coalesce(vendor_invoiced_at, now()) else vendor_invoiced_at end,  -- 0362: skips to Paid keep the stamp
    updated_at         = now()
  where id = p_id;

  if p_to = 'Requested' and v_pr_id is not null then
    update public.purchase_requests set status = 'Submitted' where id = v_pr_id;
  elsif p_to = 'Requested' then
    insert into public.purchase_requests (procurement_id, pr_number, status, date, work_order_id, discipline_id)   -- 1580: the request carries its cost attribution
    select p_id, p.pr_number, 'Submitted', public.native_org_today(v_org),
           case when exists (select 1 from public.work_orders w where w.id = v_wo and w.status <> 'Cancelled') then v_wo end, v_disc
      from public.procurements p
     where p.id = p_id and not exists (select 1 from public.purchase_requests pr where pr.procurement_id = p_id and pr.pr_number = p.pr_number);
  elsif p_to = 'Ordered' then
    insert into public.purchase_orders (procurement_id, po_number, status, date, work_order_id, discipline_id, amount)   -- the order carries the selected quote
    select p_id, p.po_number, 'Issued', public.native_org_today(v_org),
           case when exists (select 1 from public.work_orders w where w.id = v_wo and w.status <> 'Cancelled') then v_wo end, v_disc,
           (select q.total_amount from public.procurement_quotations q where q.procurement_id = p_id and q.is_selected)
      from public.procurements p
     where p.id = p_id and not exists (select 1 from public.purchase_orders po where po.procurement_id = p_id and po.po_number = p.po_number);
  elsif p_to = 'Paid' then
    update public.payments set status = 'Paid', date = coalesce(date, public.native_org_today(v_org))
     where procurement_id = p_id and status = 'Scheduled';
    insert into public.payments (procurement_id, invoice_id, pay_number, status, date, amount, currency)
    select p_id,
           case when count(i.id) filter (where i.amount is not null) = 1
                then (array_agg(i.id) filter (where i.amount is not null))[1] else null end,
           next_procurement_doc_number(v_org, 'PAY'), 'Paid', public.native_org_today(v_org),
           coalesce(sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                        - coalesce(i.withheld_amount, 0)) filter (where i.amount is not null), p.total_value),
           p.currency
      from public.procurements p left join public.procurement_invoices i on i.procurement_id = p.id
     where p.id = p_id and not exists (select 1 from public.payments pay where pay.procurement_id = p_id)
     group by p.id;
  end if;

  insert into public.procurement_status_events (procurement_id, org_id, from_status, to_status, actor_id, notes)
  values (p_id, v_org, v_from, p_to, auth.uid(), p_notes);
end; $$;


create or replace function public.approve_procurement_amount(p_procurement_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = public, pg_catalog, pg_temp as $$
declare
  v_uid      uuid := auth.uid();
  v_role     public.user_role := public.auth_role();
  v_is_admin boolean;
  v_row      public.procurements%rowtype;
  v_ceiling  record;
  v_routed   numeric;
  v_route    record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := (v_role = 'Admin');
  select * into v_row from public.procurements where id = p_procurement_id for update;
  if not found then
    raise exception 'procurement not found' using errcode = 'P0002';
  end if;
  if v_row.org_id is distinct from public.auth_org_id() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_row.status is distinct from 'Vendor Invoiced' then
    raise exception 'a higher amount can be approved only while the procurement awaits payment' using errcode = 'P0001';
  end if;

  if v_uid = v_row.requested_by_id then
    raise exception 'separation of duties: requester cannot approve the procurement amount' using errcode = '42501';
  end if;
  if v_uid = (select e.actor_id from public.procurement_status_events e
               where e.procurement_id = p_procurement_id and e.from_status = 'Vendor Quoted'::procurement_status
                 and e.to_status = 'Requested'::procurement_status
               order by e.created_at desc, e.id desc limit 1) then
    raise exception 'separation of duties: quote selector cannot approve the revised amount' using errcode = '42501';
  end if;
  if exists (select 1 from public.record_changes rc
               join public.procurement_invoices i on i.id = rc.entity_id
              where rc.org_id = v_row.org_id and rc.entity_type = 'procurement_invoice' and rc.op = 'insert'
                and i.procurement_id = p_procurement_id and rc.actor_id = v_uid)
     or exists (select 1 from public.procurement_status_events e
                 where e.procurement_id = p_procurement_id
                   and e.to_status = 'Vendor Invoiced'::procurement_status and e.actor_id = v_uid) then
    raise exception 'separation of duties: the bill recorder cannot approve the billed amount' using errcode = '42501';
  end if;
  if not v_is_admin and not (v_role::text = any (array['Project Manager','Finance','Executive'])) then
    raise exception 'not authorized to approve a procurement amount' using errcode = '42501';
  end if;

  select * into v_ceiling from public.procurement_payment_within_ceiling(p_procurement_id);
  if v_ceiling.reason = 'bill currency differs from procurement currency' then
    raise exception 'bill currency differs from procurement currency' using errcode = '23514';
  end if;
  if p_amount is null or not (p_amount < 'Infinity'::numeric) or p_amount < coalesce(v_ceiling.billed_net, 0) then
    raise exception 'the approved amount cannot be below the billed amount' using errcode = '23514';
  end if;
  if v_row.approved_total_value is not null and p_amount <= v_row.approved_total_value then
    raise exception 'the amount is already approved' using errcode = 'P0001';
  end if;

  if v_row.project_id is not null then
    -- 1017: whole-project test lock, taken before the line lock (project -> line, everywhere).
    perform pg_advisory_xact_lock(hashtextextended('spend-project:' || v_row.project_id::text, 0));
    if v_row.budget_category is not null then
      perform pg_advisory_xact_lock(
        hashtextextended('spend-line:' || v_row.project_id::text || ':' || v_row.budget_category::text, 0));
    end if;
  end if;
  v_routed := greatest(p_amount - coalesce(public.procurement_request_amount(p_procurement_id), 0), 0);
  select * into v_route
    from public.spend_approval_route(v_row.org_id, v_row.project_id, v_row.budget_category, v_routed,
           v_row.currency, v_row.requested_by_id, v_uid, public.procurement_submitted_at(p_procurement_id), p_procurement_id);
  if coalesce(v_route.route, 'senior') <> 'flat' and not v_is_admin
     and not coalesce(v_uid = any (v_route.approver_ids), false) then
    if v_route.route = 'admin' then
      raise exception 'approval routing: % requires an Admin (no senior approver is eligible)',
        v_route.reason using errcode = '42501';
    end if;
    raise exception 'approval routing: % requires a named approver',
      coalesce(v_route.reason, 'unknown') using errcode = '42501';
  end if;

  update public.procurements
     set approved_total_value = p_amount, amount_approved_by_id = v_uid, updated_at = now()
   where id = p_procurement_id;
  perform public.log_audit('procurement.amount_approved', v_row.org_id, v_uid, p_procurement_id,
    jsonb_build_object(
      'from', v_row.approved_total_value, 'to', p_amount, 'billed_net', v_ceiling.billed_net,
      'routed_amount', v_routed, 'route', v_route.route, 'reason', v_route.reason,
      'acting_for', public.spend_route_acting_for(v_route.stand_ins, v_uid),                                      -- 2910
      'break_glass', (coalesce(v_route.route, 'senior') <> 'flat' and v_is_admin
                      and not coalesce(v_uid = any (v_route.approver_ids), false))));
end; $$;


create or replace function public.decide_po_variation(p_id uuid, p_approve boolean, p_notes text default null)
  returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.po_variations; v_proc public.procurements; v_route record; v_uid uuid := auth.uid();
        v_role user_role := public.auth_role(); v_is_admin boolean := (v_role = 'Admin');
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not v_is_admin and v_role::text not in ('Project Manager','Finance','Executive') then
    raise exception 'not authorized to decide a variation' using errcode = '42501';
  end if;
  select * into v from public.po_variations where id = p_id and org_id = public.auth_org_id();
  if not found then raise exception 'variation not found' using errcode = 'P0002'; end if;
  select * into v_proc from public.procurements where id = v.procurement_id for update;                  -- D5 1
  if v_proc.project_id is not null then                           -- D5 2 (0362 :226)
    -- 1017: whole-project test lock, taken before the line lock (project -> line, everywhere).
    perform pg_advisory_xact_lock(hashtextextended('spend-project:' || v_proc.project_id::text, 0));
    if v_proc.budget_category is not null then
      perform pg_advisory_xact_lock(hashtextextended('spend-line:' || v_proc.project_id::text || ':' || v_proc.budget_category::text, 0));
    end if;
  end if;
  perform public.subcontract_po_lock(v.po_id);                                                           -- D5 3
  select * into v from public.po_variations where id = p_id for update;
  if v_proc.status::text in ('Cancelled','Rejected') then                                                -- PQ-12
    raise exception 'this purchase is closed' using errcode = '42501'; end if;
  if v.status <> 'Requested' then raise exception 'only a Requested variation can be decided' using errcode = '42501'; end if;
  if v_uid = v.requested_by then                                                                         -- outside the Admin skip (OD-PROC-8)
    raise exception 'separation of duties: the requester cannot approve or reject their own variation' using errcode = '42501';
  end if;
  select * into v_route from public.spend_approval_route(v.org_id, v_proc.project_id, v_proc.budget_category, v.amount,
           v_proc.currency, v.requested_by, v_uid, v.requested_at, v_proc.id);
  if coalesce(v_route.route, 'senior') <> 'flat' and not v_is_admin and not coalesce(v_uid = any (v_route.approver_ids), false) then
    if v_route.route = 'admin' then
      raise exception 'approval routing: % requires an Admin (no senior approver is eligible)', v_route.reason using errcode = '42501';
    end if;
    raise exception 'approval routing: % requires a named approver', coalesce(v_route.reason, 'unknown') using errcode = '42501';
  end if;
  perform set_config('pmo.po_variation_write', 'on', true);
  if p_approve then
    update public.po_variations set status = 'Approved', approved_by = v_uid, approved_at = clock_timestamp(),
           decided_by = v_uid, decided_at = clock_timestamp(), decided_notes = nullif(btrim(p_notes), '') where id = p_id;
    -- PQ-5: counts against the budget line now. The approver is recorded on the variation (procurement_amount_approver reads it);
    -- amount_approved_by_id belongs to approve_procurement_amount.
    update public.procurements set total_value = coalesce(total_value, 0) + v.amount,
           approved_total_value = case when approved_total_value is null then null else approved_total_value + v.amount end,
           updated_at = now() where id = v.procurement_id;
  else
    update public.po_variations set status = case when v.origin = 'post_work' then 'Disputed' else 'Rejected' end,
           decided_by = v_uid, decided_at = clock_timestamp(), decided_notes = nullif(btrim(p_notes), '') where id = p_id;
  end if;
  perform set_config('pmo.po_variation_write', '', true);
  perform public.log_audit(case when p_approve then 'po_variation.approve' else 'po_variation.reject' end, v.org_id, v_uid, p_id,
    jsonb_build_object('route', v_route.route, 'reason', v_route.reason, 'amount', v.amount, 'line_budget', v_route.line_budget,
      'acting_for', public.spend_route_acting_for(v_route.stand_ins, v_uid),                                      -- 2910
      'line_used', v_route.line_used, 'break_glass', (coalesce(v_route.route, 'senior') <> 'flat' and v_is_admin
        and not coalesce(v_uid = any (v_route.approver_ids), false))));
end $$;


create or replace function public.transition_expense_claim(
  p_id                uuid,
  p_to                public.expense_claim_status,
  p_notes             text default null,
  p_payment_reference text default null
) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row      public.expense_claims%rowtype;
  v_uid      uuid      := auth.uid();
  v_role     user_role := auth_role();
  v_is_admin boolean;
  v_route    record;
  v_lines    int;
  v_adv      public.expense_claims%rowtype;
  v_applied  numeric   := 0;
  v_today    date;
  v_float    public.imprest_floats%rowtype;                                               -- 0423
  v_limit    numeric;                                                                      -- 0423
  v_tz       text;                                                                         -- 0423
  v_remain   numeric;                                                                      -- 0423
  v_exc      boolean   := false;                                                           -- 0423
  v_acting   jsonb     := '[]'::jsonb;                                                     -- 2910
  v_plan_by  uuid;                                                                         -- 0423
  v_out      numeric;                                                                      -- 0423
  v_legal    jsonb := jsonb_build_object(
    'Draft',     jsonb_build_array('Submitted','Cancelled'),
    'Submitted', jsonb_build_array('Approved','Rejected','Cancelled'),
    'Approved',  jsonb_build_array('Paid','Cancelled'),
    'Rejected',  jsonb_build_array('Draft'),
    'Paid',      jsonb_build_array(),
    'Cancelled', jsonb_build_array()
  );
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := (v_role = 'Admin');

  select * into v_row from public.expense_claims where id = p_id for update;
  if not found then
    raise exception 'expense claim not found' using errcode = 'P0002';
  end if;
  if v_row.org_id is distinct from auth_org_id() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not (v_legal -> v_row.status::text) ? p_to::text then
    raise exception 'illegal transition % -> %', v_row.status, p_to using errcode = 'P0001';
  end if;
  if p_payment_reference is not null and p_to is distinct from 'Paid' then
    raise exception 'a payment reference belongs only to the payment step' using errcode = 'P0001';
  end if;
  if v_row.imprest_float_id is not null then                                               -- 0423
    select * into v_float from public.imprest_floats where id = v_row.imprest_float_id;    -- 0423
    if v_float.archived_at is not null and p_to in ('Approved','Paid') then                -- 0423
      raise exception 'this site float is archived: its records can no longer be approved or paid'  -- 0423
        using errcode = 'P0001';                                                           -- 0423
    end if;                                                                                -- 0423
    v_tz := coalesce((select o.default_timezone from public.organizations o                -- 0423
                       where o.id = v_row.org_id), 'UTC');                                 -- 0423
  end if;                                                                                  -- 0423

  -- SoD (DD-EXP-3), for every actor including an Admin (the OD-PROC-8 shape).
  if v_row.status = 'Submitted' and p_to in ('Approved','Rejected') and v_uid = v_row.claimant_id then
    raise exception 'separation of duties: a claimant cannot approve or reject their own expense claim' using errcode = '42501';
  end if;
  if p_to = 'Paid' and v_uid = v_row.claimant_id then
    raise exception 'separation of duties: a claimant cannot pay their own expense claim' using errcode = '42501';
  end if;
  if p_to = 'Paid' and v_uid = v_row.approved_by_id then
    raise exception 'separation of duties: the approver cannot also pay this expense claim' using errcode = '42501';
  end if;
  -- 2910: nor the person a stand-in approved it for.
  if p_to = 'Paid' and exists (select 1 from public.audit_events a
                                where a.entity_id = p_id and a.action = 'expense_claim.approval_route'
                                  and coalesce(a.detail->'acting_for', '[]'::jsonb) ? v_uid::text) then             -- mut:claim_payer_stood_for
    raise exception 'separation of duties: the approver cannot also pay this expense claim' using errcode = '42501';
  end if;
  -- 0423 DD-IMP-7.1: only the custodian pays a float record, so the custodian never decides one.
  if v_row.imprest_float_id is not null and v_row.status = 'Submitted'                      -- 0423
     and p_to in ('Approved','Rejected') and v_uid = v_float.custodian_id then               -- 0423
    raise exception 'separation of duties: the float''s custodian pays this record and cannot also decide it'  -- 0423
      using errcode = '42501';                                                               -- 0423
  end if;                                                                                  -- 0423

  if p_to = 'Submitted' then
    if v_uid is distinct from v_row.claimant_id then
      raise exception 'only the claimant can submit this expense claim' using errcode = '42501';
    end if;
    if v_row.kind = 'claim' then
      select count(*) into v_lines from public.expense_claim_lines l where l.claim_id = p_id;
      if v_lines = 0 then
        raise exception 'an expense claim needs at least one line before it can be submitted' using errcode = 'P0001';
      end if;
    end if;
    if not (v_row.amount > 0) then
      raise exception 'the amount must be greater than zero before submitting' using errcode = 'P0001';
    end if;
    if v_row.imprest_float_id is not null then                                             -- 0423
      select s.procurement_limit into v_limit from public.org_imprest_settings s           -- 0423
       where s.org_id = v_row.org_id;                                                      -- 0423
      if v_limit is null or v_row.amount > v_limit then                                    -- 0423 DD-IMP-5, fail closed
        raise exception 'this is above the procurement limit of % for site cash: raise it as a procurement request instead',  -- 0423
          coalesce(v_limit::text, '(unset)') using errcode = 'P0001';                      -- 0423
      end if;                                                                              -- 0423
      if v_row.kind = 'claim' and not exists (select 1 from public.expense_claim_files f   -- 0423 OQ-IMP-4
                    where f.claim_id = p_id and f.archived_at is null) then                -- 0423
        raise exception 'a claim paid from site cash needs at least one receipt attached' using errcode = 'P0001';  -- 0423
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
  elsif v_row.status = 'Rejected' and p_to = 'Draft' then
    if v_uid is distinct from v_row.claimant_id then
      raise exception 'only the claimant can send a rejected expense claim back to Draft' using errcode = '42501';
    end if;
  elsif p_to = 'Cancelled' then
    if not ((v_row.status in ('Draft','Submitted') and v_uid = v_row.claimant_id) or v_is_admin or v_role = 'Finance') then
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
  elsif p_to in ('Approved','Rejected') then
    -- #803 routing, called — never copied (ADR-0075 §3). Same lock key as transition_procurement (0243 §7) so a
    -- claim and a purchase request on one line serialize (FR-EXP-022). Classification runs AFTER the lock is held.
    if v_row.project_id is not null then
      -- 1017: whole-project test lock, taken before the line lock (project -> line, everywhere).
      perform pg_advisory_xact_lock(hashtextextended('spend-project:' || v_row.project_id::text, 0));
      if v_row.budget_category is not null then
      perform pg_advisory_xact_lock(
          hashtextextended('spend-line:' || v_row.project_id::text || ':' || v_row.budget_category::text, 0));
      end if;
    end if;
    select * into v_route
      from public.spend_approval_route(v_row.org_id, v_row.project_id, v_row.budget_category, v_row.amount,
                                       v_row.currency, v_row.claimant_id, v_uid, v_row.submitted_at);
    v_acting := public.spend_route_acting_for(v_route.stand_ins, v_uid);                                           -- 2910
    -- 0423 FR-IMP-024: under the float lock (after the line lock, plan delta 5), an item that does not fit the month's
    -- remaining is an exception routed to the senior set only; the plan's own approver is excluded.  -- 0423
    if v_row.imprest_float_id is not null then                                             -- 0423
      perform public.imprest_lock_float(v_row.imprest_float_id);                           -- 0423
      v_remain := public.imprest_remaining(v_row.imprest_float_id, v_row.imprest_month,    -- 0423
                                           v_row.budget_category);                         -- 0423
      v_exc := v_row.amount > v_remain;                                                    -- 0423
      if v_exc then                                                                        -- 0423
        select p.approved_by into v_plan_by from public.imprest_plans p                    -- 0423
         where p.float_id = v_row.imprest_float_id and p.month = v_row.imprest_month       -- 0423
           and p.status = 'Approved';                                                      -- 0423
        if v_uid = v_plan_by then                                                          -- 0423
          raise exception 'separation of duties: the approver of this month''s plan cannot decide an out-of-plan item'  -- 0423
            using errcode = '42501';                                                       -- 0423
        end if;                                                                            -- 0423
        select r.route, r.approver_ids, v_route.reason, v_route.line_budget, v_route.line_used  -- 0423
          into v_route                                                                     -- 0423
          from public.imprest_senior_route(v_row.org_id, v_row.claimant_id) r;             -- 0423
        v_acting := '[]'::jsonb;                                                           -- 2910: the senior set takes no stand-in
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
    -- coalesce: a NULL route must refuse, never pass (DD-APR-5).
    if coalesce(v_route.route, 'senior') <> 'flat' and not v_is_admin
       and not coalesce(v_uid = any (v_route.approver_ids), false) then
      if v_route.route = 'admin' then
        raise exception 'approval routing: % requires an Admin (no senior approver is eligible)', v_route.reason
          using errcode = '42501';
      end if;
      raise exception 'approval routing: % requires a named approver', coalesce(v_route.reason, 'unknown')
        using errcode = '42501';
    end if;
    -- The flat floor still applies to everyone but an Admin (named approvers hold this rank by construction).
    if not v_is_admin and not public.holds_spend_approval_authority(v_role) then
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
    perform public.log_audit('expense_claim.approval_route', v_row.org_id, v_uid, p_id,
      jsonb_build_object('to', p_to::text, 'route', v_route.route, 'reason', v_route.reason,
        'request_amount', v_row.amount, 'line_budget', v_route.line_budget, 'line_used', v_route.line_used,
        'budget_category', v_row.budget_category::text,
        'acting_for', v_acting,                                                            -- 2910
        'plan_exception', v_exc,                                                           -- 0423
        'plan_shortfall', case when v_exc then v_row.amount - v_remain end,                -- 0423
        'break_glass', (coalesce(v_route.route, 'senior') <> 'flat' and v_is_admin
                        and not coalesce(v_uid = any (v_route.approver_ids), false))));
  elsif p_to = 'Paid' then
    if v_row.imprest_float_id is null                                                      -- 0423 off-float: FR-EXP-024 unchanged
       and not (v_is_admin or v_role = 'Finance') then                                   -- 0423 (edited: was `if not (...)`)
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
    -- 0423 DD-IMP-7: a float record is paid by its custodian alone, still eligible, whatever their role.
    if v_row.imprest_float_id is not null and (v_uid is distinct from v_float.custodian_id   -- 0423
       or not public.imprest_custodian_eligible(v_row.org_id, v_float.project_id, v_uid)) then  -- 0423
      raise exception 'only this site float''s custodian pays a record charged to it' using errcode = '42501';  -- 0423
    end if;                                                                                -- 0423
    v_today := (now() at time zone coalesce(
                 (select o.default_timezone from public.organizations o where o.id = v_row.org_id), 'UTC'))::date;
    if v_row.advance_id is not null then
      -- Lock order is always claim → advance; record_expense_advance_return locks only the advance.
      select * into v_adv from public.expense_claims where id = v_row.advance_id for update;
      if v_adv.status is distinct from 'Paid' or v_adv.claimant_id is distinct from v_row.claimant_id then
        raise exception 'the linked advance is not a paid advance of this claimant' using errcode = 'P0001';
      end if;
      v_applied := least(v_row.amount, greatest(public.expense_advance_outstanding(v_row.advance_id), 0));
    end if;
    if v_row.imprest_float_id is not null then                                             -- 0423 DD-IMP-3
      perform public.imprest_lock_float(v_row.imprest_float_id);                           -- 0423 (claim → advance → float)
      v_out := case v_row.kind when 'advance' then v_row.amount else v_row.amount - v_applied end;  -- 0423
      if public.imprest_cash_book(v_row.imprest_float_id) - v_out < 0 then                 -- 0423
        raise exception 'paying % would overdraw the site float (cash on hand %): request a replenishment first',  -- 0423
          v_out, public.imprest_cash_book(v_row.imprest_float_id) using errcode = 'P0001'; -- 0423
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
  end if;

  update public.expense_claims set
    status            = p_to,
    claim_number      = case when p_to = 'Submitted'
                             then coalesce(claim_number, public.next_procurement_doc_number(org_id,
                                    case kind when 'advance' then 'ADV' else 'EXP' end))
                             else claim_number end,
    submitted_at      = case when p_to = 'Submitted' then now() else submitted_at end,
    imprest_month     = case when p_to = 'Submitted' and imprest_float_id is not null         -- 0423 OQ-IMP-8
                             then date_trunc('month', now() at time zone v_tz)::date          -- 0423
                             when p_to = 'Draft' then null else imprest_month end,            -- 0423
    is_plan_exception = case when p_to = 'Approved' then v_exc                                -- 0423
                             when p_to = 'Draft' then false else is_plan_exception end,       -- 0423
    approved_by_id    = case when p_to = 'Approved' then v_uid when p_to = 'Draft' then null else approved_by_id end,
    approved_at       = case when p_to = 'Approved' then now() when p_to = 'Draft' then null else approved_at end,
    approval_notes    = case when p_to = 'Approved' then p_notes else approval_notes end,
    rejection_notes   = case when p_to = 'Rejected' then nullif(btrim(p_notes), '') when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejection_notes end,
    rejected_by = case when p_to = 'Rejected' then v_uid when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejected_by end,
    rejected_at = case when p_to = 'Rejected' then now() when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejected_at end,
    paid_by_id        = case when p_to = 'Paid' then v_uid else paid_by_id end,
    paid_at           = case when p_to = 'Paid' then now() else paid_at end,
    paid_on           = case when p_to = 'Paid' then v_today else paid_on end,
    payment_reference = case when p_to = 'Paid' then nullif(btrim(p_payment_reference), '') else payment_reference end,
    advance_applied   = case when p_to = 'Paid' then v_applied else advance_applied end,
    cancelled_at      = case when p_to = 'Cancelled' then now() else cancelled_at end
  where id = p_id;

  perform public.log_audit('expense_claim.transition', v_row.org_id, v_uid, p_id,
    jsonb_build_object('from', v_row.status::text, 'to', p_to::text, 'notes', p_notes, 'advance_applied', v_applied));
end; $$;


create or replace function public.transition_imprest_plan(p_id uuid, p_to text, p_notes text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_p      public.imprest_plans%rowtype;
  v_f      public.imprest_floats%rowtype;
  v_uid    uuid := auth.uid();
  v_admin  boolean := public.auth_role() = 'Admin';
  v_tz     text;
  v_today  date;
  v_lines  int;
  v_l      record;
  v_route  record;
  v_routes jsonb := '[]'::jsonb;
  v_glass  boolean := false;
  v_legal  jsonb := jsonb_build_object(
    'Draft', jsonb_build_array('Submitted','Cancelled'), 'Submitted', jsonb_build_array('Approved','Rejected','Cancelled'),
    'Rejected', jsonb_build_array('Draft','Cancelled'), 'Approved', jsonb_build_array(), 'Cancelled', jsonb_build_array());
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into v_p from public.imprest_plans where id = p_id for update;
  if not found or v_p.org_id is distinct from public.auth_org_id() then
    raise exception 'plan not found' using errcode = 'P0002';
  end if;
  -- FR-PLN-006 closure: rejecting or cancelling an EXISTING plan changes nothing forward — a switch-off
  -- must not strand a plan minted while the module was on. Every other transition is gated.
  if coalesce(p_to, '') not in ('Rejected','Cancelled') then
    perform public.assert_feature_on(public.auth_org_id(), 'imprest');
  end if;
  if not (v_legal -> v_p.status) ? p_to then
    raise exception 'illegal transition % -> %', v_p.status, p_to using errcode = 'P0001';
  end if;
  select * into v_f from public.imprest_floats where id = v_p.float_id;
  if v_f.archived_at is not null and p_to <> 'Cancelled' then  -- an archived float's plans may still be cancelled
    raise exception 'site float not found' using errcode = 'P0002';
  end if;
  -- Lock order (plan delta 5): every spend-line lock BEFORE the float lock, never after — transition_expense_claim
  -- takes spend-line then float, so the reverse here could deadlock. Category order keeps plan approvals consistent.
  if p_to in ('Approved','Rejected') then
    perform pg_advisory_xact_lock(hashtextextended('spend-line:' || v_f.project_id::text || ':' || l.budget_category::text, 0))
       from public.imprest_plan_lines l where l.plan_id = p_id order by l.budget_category;
  end if;
  perform public.imprest_lock_float(v_p.float_id);
  v_tz := coalesce((select o.default_timezone from public.organizations o where o.id = v_p.org_id), 'UTC');
  v_today := (now() at time zone v_tz)::date;

  if p_to in ('Approved','Rejected') then
    if v_uid = v_p.author_id then
      raise exception 'separation of duties: the author cannot decide their own plan' using errcode = '42501';
    end if;
    if v_uid = v_f.custodian_id then
      raise exception 'separation of duties: a custodian cannot decide a plan for their own float' using errcode = '42501';
    end if;
  end if;

  if p_to = 'Submitted' then
    if v_uid is distinct from v_p.author_id then
      raise exception 'only the author can submit this plan' using errcode = '42501';
    end if;
    select count(*) into v_lines from public.imprest_plan_lines where plan_id = p_id;
    if v_lines = 0 then
      raise exception 'a plan needs at least one line before it can be submitted' using errcode = 'P0001';
    end if;
    if v_p.total > v_f.float_amount then
      raise exception 'the plan total % is above the float amount %', v_p.total, v_f.float_amount using errcode = 'P0001';
    end if;
    if exists (select 1 from public.imprest_plans o where o.float_id = v_p.float_id and o.month = v_p.month
                 and o.id <> p_id and o.status in ('Submitted','Approved')) then
      raise exception 'this float already has a plan for that month' using errcode = 'P0001';
    end if;
  elsif p_to = 'Draft' then
    if v_uid is distinct from v_p.author_id then
      raise exception 'only the author can reopen this plan' using errcode = '42501';
    end if;
  elsif p_to = 'Cancelled' then
    if not (v_uid = v_p.author_id or v_admin or public.auth_role() = 'Finance') then
      raise exception 'not authorized to cancel this plan' using errcode = '42501';
    end if;
  elsif p_to in ('Approved','Rejected') then
    if p_to = 'Approved' and (v_p.month + interval '1 month')::date <= v_today then
      raise exception 'the plan''s month has ended; it can no longer be approved' using errcode = 'P0001';
    end if;
    if p_to = 'Approved' and v_p.total > v_f.float_amount then
      raise exception 'the plan total % is above the float amount %', v_p.total, v_f.float_amount using errcode = 'P0001';
    end if;
    for v_l in select l.budget_category, l.planned_amount from public.imprest_plan_lines l where l.plan_id = p_id
               order by l.budget_category loop
      select * into v_route from public.spend_approval_route(v_p.org_id, v_f.project_id, v_l.budget_category,
        v_l.planned_amount, v_f.currency, v_p.author_id, v_uid, v_p.submitted_at);
      if coalesce(v_route.route, 'senior') = 'flat' then
        if not (v_admin or public.holds_spend_approval_authority(public.auth_role())) then
          raise exception 'not authorized to decide this plan' using errcode = '42501';
        end if;
      elsif not coalesce(v_uid = any (v_route.approver_ids), false) then
        if not v_admin then
          raise exception 'approval routing: the % line needs %', v_l.budget_category,
            case v_route.route when 'admin' then 'an Admin' else 'a named approver' end using errcode = '42501';
        end if;
        v_glass := true;
      end if;
      v_routes := v_routes || jsonb_build_object('budget_category', v_l.budget_category::text, 'amount', v_l.planned_amount,
                                                 'acting_for', public.spend_route_acting_for(v_route.stand_ins, v_uid),   -- 2910
                                                 'route', v_route.route, 'reason', v_route.reason);
    end loop;
    perform public.log_audit('imprest_plan.approval_route', v_p.org_id, v_uid, p_id,
      jsonb_build_object('to', p_to, 'lines', v_routes, 'break_glass', v_glass,
                         'late', p_to = 'Approved' and v_p.month <= v_today));
  end if;

  update public.imprest_plans set
    status         = p_to,
    number         = case when p_to = 'Submitted' then coalesce(number, public.next_procurement_doc_number(org_id, 'IMP')) else number end,
    submitted_at   = case when p_to = 'Submitted' then now() else submitted_at end,
    approved_by    = case when p_to = 'Approved' then v_uid when p_to = 'Draft' then null else approved_by end,
    approved_at    = case when p_to = 'Approved' then now() when p_to = 'Draft' then null else approved_at end,
    decision_notes = case when p_to in ('Approved','Rejected') then nullif(btrim(p_notes), '') else decision_notes end,
    is_late        = case when p_to = 'Approved' then v_p.month <= v_today else is_late end
  where id = p_id;
  perform public.log_audit('imprest_plan.transition', v_p.org_id, v_uid, p_id,
    jsonb_build_object('from', v_p.status, 'to', p_to, 'notes', p_notes));
end; $$;

