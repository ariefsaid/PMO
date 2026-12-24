-- 3066_money_projects_ask_org_day_once.sql: the list of projects whose money the caller may read asks for the organisation's
-- calendar day once, not once for each project and each kind of stand-in.
-- It also asks who the caller is, and for which organisation, once per call instead of once per project.
-- Who is listed stays the same. Both stand-in lists were read per project row with the project's organisation: the
-- organisation is the caller's, because the same condition already requires it, so each list is read once and kept.
-- Latest body: 2951. Rollback: rollback/3066_money_projects_ask_org_day_once_down.sql.
-- drops: actor_money_projects() | "where s.org_id = p.org_id and s.stand_in_id = auth.uid() and s.revoked_at is null" | the stand-in list no longer depends on the project row
-- drops: actor_money_projects() | "and public.native_org_today(p.org_id) between s.starts_on and s.ends_on)" | the day is asked once for the caller's organisation
-- drops: actor_money_projects() | "where s.org_id = p.org_id and s.stand_in_id = auth.uid() and s.revoked_at is null and s.covers_spending" | the stand-in list no longer depends on the project row
-- drops: actor_money_projects() | "and public.native_org_today(p.org_id) between s.starts_on and s.ends_on))" | the day is asked once for the caller's organisation
-- drops: actor_money_projects() | "where public.assert_not_light() and p.org_id = public.auth_org_id()" | the caller and the organisation are asked once per call; the condition is the same
-- drops: actor_money_projects() | "and (p.project_manager_id = auth.uid()" | the caller and the organisation are asked once per call; the condition is the same
-- drops: actor_money_projects() | "or p.deputy_manager_id = auth.uid()" | the caller and the organisation are asked once per call; the condition is the same
create or replace function public.actor_money_projects() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id from public.projects p
   where public.assert_not_light() and p.org_id = (select public.auth_org_id())
     and (p.project_manager_id = (select auth.uid())                                                         -- mut:pm_scope_own
          or p.deputy_manager_id = (select auth.uid())                                                       -- mut:pm_scope_deputy
          or p.project_manager_id in (
               select s.delegator_id from public.approval_stand_ins s
                where s.org_id = (select public.auth_org_id()) and s.stand_in_id = (select auth.uid()) and s.revoked_at is null
                  and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on)
          or p.deputy_manager_id in (
               select s.delegator_id from public.approval_stand_ins s
                where s.org_id = (select public.auth_org_id()) and s.stand_in_id = (select auth.uid()) and s.revoked_at is null and s.covers_spending
                  and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on))          -- mut:pm_scope_deputy_standin
$$;
