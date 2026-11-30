-- Bound default-approver eligibility work to the candidates that can be selected.
-- Same approver set and caller checks as 2824. Rollback: rollback/2892_home_purchase_candidates_down.sql.
-- drops: purchase_default_approver_ids(uuid,uuid,uuid,uuid) | "return (with el as (" | Materialize identity candidates before eligibility.
-- drops: purchase_default_approver_ids(uuid,uuid,uuid,uuid) | "select pf.id, pf.built_in_role from public.profiles pf" | Carry role through the bounded candidate set.
-- drops: purchase_default_approver_ids(uuid,uuid,uuid,uuid) | "and public.holds_spend_approval_authority(pf.role))," | Apply the unchanged authority rule after narrowing candidates.
-- drops: purchase_default_approver_ids(uuid,uuid,uuid,uuid) | "pj as (select j.deputy_manager_id d, j.project_manager_id m from public.projects j where j.id = p_project and j.org_id = p_org)," | Materialize the same project lookup before candidate selection.
-- drops: purchase_default_approver_ids(uuid,uuid,uuid,uuid) | "svc as (select exists (select 1 from public.procurements pr join public.purchase_types t on t.id = pr.purchase_type_id" | Materialize the same purchase-type classification before candidate selection.
-- drops: purchase_default_approver_ids(uuid,uuid,uuid,uuid) | "where pr.id = p_procurement and pr.org_id = p_org and (t.is_service or t.is_rental)) is_svc)" | Preserve the classification predicates in the earlier CTE.
create or replace function public.purchase_default_approver_ids(p_org uuid, p_project uuid, p_procurement uuid, p_requester uuid) returns uuid[]
  language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.assert_not_light();
  -- Everyone below needs the access level that can decide a spend, an active profile, and is not the requester.
  -- Goods: an eligible deputy, else the project manager (a deputy who cannot decide, or is the requester, never blocks it).
  -- Services and rentals: active Procurement Managers, only while built-in roles are on.
  return (with pj as materialized (
            select j.deputy_manager_id d, j.project_manager_id m
              from public.projects j where j.id = p_project and j.org_id = p_org
          ), svc as materialized (
            select exists (select 1 from public.procurements pr join public.purchase_types t on t.id = pr.purchase_type_id
                            where pr.id = p_procurement and pr.org_id = p_org and (t.is_service or t.is_rental)) is_svc
          ), candidates as materialized (
            -- Narrow identity/job-role candidates BEFORE evaluating eligibility. Goods can
            -- only name the deputy or manager; other profiles cannot affect that result.
            select pf.id, pf.built_in_role, pf.role
              from public.profiles pf cross join pj cross join svc
             where p_org = public.auth_org_id() and pf.org_id = p_org and pf.status = 'active'
               and pf.id is distinct from p_requester
               and pf.id is distinct from (select pr0.requested_by_id from public.procurements pr0 where pr0.id = p_procurement)
               and case when svc.is_svc then pf.built_in_role = 'procurement_manager'
                        else pf.id = any(array[pj.d, pj.m]) end
          ), el as materialized (
            select c.id, c.built_in_role from candidates c
             where public.holds_spend_approval_authority(c.role)
          )
          select coalesce(array_agg(el.id order by el.id), '{}') from el, pj, svc
           where case when svc.is_svc
                      then el.built_in_role = 'procurement_manager' and public.org_built_in_roles_enabled(p_org)
                      else el.id = case when exists (select 1 from el e2 where e2.id = pj.d) then pj.d else pj.m end end);
end $$;
revoke all on function public.purchase_default_approver_ids(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.purchase_default_approver_ids(uuid, uuid, uuid, uuid) to authenticated;

