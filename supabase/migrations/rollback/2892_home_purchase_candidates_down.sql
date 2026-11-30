-- Restore the preceding default-approver body.
create or replace function public.purchase_default_approver_ids(p_org uuid, p_project uuid, p_procurement uuid, p_requester uuid) returns uuid[]
  language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.assert_not_light();
  -- Everyone below needs the access level that can decide a spend, an active profile, and is not the requester.
  -- Goods: an eligible deputy, else the project manager (a deputy who cannot decide, or is the requester, never blocks it).
  -- Services and rentals: active Procurement Managers, only while built-in roles are on.
  return (with el as (
            select pf.id, pf.built_in_role from public.profiles pf
             where p_org = public.auth_org_id() and pf.org_id = p_org and pf.status = 'active'
               and pf.id is distinct from p_requester
               -- the purchase's own requester never decides a variation or top-up on it (p_requester is the variation's author there)
               and pf.id is distinct from (select pr0.requested_by_id from public.procurements pr0 where pr0.id = p_procurement)
               and public.holds_spend_approval_authority(pf.role)),
          pj as (select j.deputy_manager_id d, j.project_manager_id m from public.projects j where j.id = p_project and j.org_id = p_org),
          svc as (select exists (select 1 from public.procurements pr join public.purchase_types t on t.id = pr.purchase_type_id
                                  where pr.id = p_procurement and pr.org_id = p_org and (t.is_service or t.is_rental)) is_svc)
          select coalesce(array_agg(el.id order by el.id), '{}') from el, pj, svc
           where case when svc.is_svc
                      then el.built_in_role = 'procurement_manager' and public.org_built_in_roles_enabled(p_org)
                      else el.id = case when exists (select 1 from el e2 where e2.id = pj.d) then pj.d else pj.m end end);
end $$;
revoke all on function public.purchase_default_approver_ids(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.purchase_default_approver_ids(uuid, uuid, uuid, uuid) to authenticated;

