-- The list of projects with a money right keeps its plan on a connection.
-- work_order_dashboard_costs asks project_money_in_scope for each work order, and that asks actor_money_projects, an SQL function that the database
-- prepares again for each question. 333 work orders cost a Project Manager about 0.15 s of 0.3 s in each read of the boards.
-- The query is the same. PL/pgSQL keeps its plan, as 3054 and 3375 did for other shared reads.
-- Same answers, same rights, same callers: create or replace keeps the grants.
-- To ask the right once for each project was tried too. It gave no measurable gain on top of this, so work_order_dashboard_costs is not changed.
-- Proof: supabase/tests/3386_money_projects_keep_their_plan.test.sql and 3066. Rollback: rollback/3386_money_projects_keep_their_plan_down.sql.
-- drops: actor_money_projects() | "and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on))" | the same line, with the semicolon that PL/pgSQL needs

CREATE OR REPLACE FUNCTION public.actor_money_projects()
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
#variable_conflict use_column
begin
  return query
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
                  and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on));          -- mut:pm_scope_deputy_standin
end $function$;
