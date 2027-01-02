-- The stand-ins of a spend route are searched only for a route that can have one.
-- spend_route_stand_ins answers for each purchase and each claim of the waiting lists. Only the route "project" within the budget has stand-ins. For every
-- other route the database prepared the whole query again, each time, and found nothing: about 0.7 ms for each row. The function now stops first.
-- Same answer, same rights. Proof: supabase/tests/3374_stand_ins_only_on_their_route.test.sql. Rollback: rollback/3374_stand_ins_only_on_their_route_down.sql.
-- drops: spend_route_stand_ins(uuid,uuid,text,text,uuid[],uuid,uuid) | "and p_org = public.auth_org_id()" | the same condition, which asks for the organisation of the caller once

CREATE OR REPLACE FUNCTION public.spend_route_stand_ins(p_org uuid, p_project uuid, p_route text, p_reason text, p_ids uuid[], p_requester uuid, p_procurement uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  -- A route without a stand-in ends here (3374). The conditions below stay the rule. With a route of another kind the planner sees a query that
  -- gives no row, so it never keeps a plan and prepared this query again for each purchase and each claim.
  if p_route is distinct from 'project' or p_reason is distinct from 'within_budget' then return '[]'::jsonb; end if;
  return (
  select coalesce(jsonb_agg(jsonb_build_object('id', s.stand_in_id, 'for', s.delegator_id) order by s.stand_in_id, s.delegator_id), '[]'::jsonb)
    from public.approval_stand_ins s
    join public.projects j on j.id = p_project and j.org_id = p_org
    join public.profiles d on d.id = s.delegator_id and d.org_id = p_org and d.status = 'active'                -- mut:standin_delegator_active
    join public.profiles me on me.id = s.stand_in_id and me.org_id = p_org and me.status = 'active'
   where p_route = 'project'                                                                                   -- mut:standin_routes
     and p_reason = 'within_budget'                                                                            -- mut:standin_within
     and p_org = (select public.auth_org_id())
     and not coalesce((select st.tiers_enabled from public.spend_approval_settings st where st.org_id = p_org), false)  -- mut:standin_no_tiers
     and s.org_id = p_org and s.covers_spending                                                                -- mut:standin_flag
     and s.delegator_id = any (p_ids)
     and s.delegator_id in (j.project_manager_id, j.deputy_manager_id)                                         -- mut:standin_manager
     and not (s.stand_in_id = any (p_ids))
     and s.revoked_at is null
     and (select public.org_today(p_org)) between s.starts_on and s.ends_on                                             -- mut:standin_window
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
  );
end $function$;
