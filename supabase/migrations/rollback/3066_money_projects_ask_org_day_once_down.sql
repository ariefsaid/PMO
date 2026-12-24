-- Restores the 2951 body.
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
