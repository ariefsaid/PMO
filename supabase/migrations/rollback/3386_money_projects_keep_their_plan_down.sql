-- Restores actor_money_projects of 3066.
CREATE OR REPLACE FUNCTION public.actor_money_projects()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
