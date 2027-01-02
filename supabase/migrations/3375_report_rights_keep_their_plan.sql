-- The right to check a site report keeps its plan on a connection.
-- The waiting list asks daily_report_may_decide for each group of site reports. The two rights inside it were SQL functions, and the database prepares a
-- SQL function again for each of those questions: 300 reports cost an Executive or a Project Manager about 0.4 s in each read. As PL/pgSQL functions they
-- keep one plan for the connection, as 3054 did for other shared reads. The conditions are the same. The caller is asked for once.
-- Same answers, same rights, same callers: create or replace keeps the grants.
-- Proof: supabase/tests/3375_report_rights_keep_their_plan.test.sql. Rollback: rollback/3375_report_rights_keep_their_plan_down.sql.
-- drops: dsr_may_validate(uuid) | "select coalesce(public.is_active_member() and exists (" | the same condition inside return, as PL/pgSQL needs it
-- drops: dsr_may_validate(uuid) | "or (select public.actor_holds_job_role('project_control_manager')))), false)" | the same condition inside return, as PL/pgSQL needs it
-- drops: dsr_may_validate(uuid) | "where p.id = p_project and p.org_id = public.auth_org_id()" | the same condition, which asks for the caller once
-- drops: dsr_may_validate(uuid) | "and (public.auth_role() in ('Admin','Finance')" | the same condition, which asks for the caller once
-- drops: dsr_may_validate(uuid) | "or (public.auth_role() = 'Project Manager' and p.project_manager_id = auth.uid())" | the same condition, which asks for the caller once
-- drops: dsr_supervisor_validates_wo(uuid,uuid,uuid) | "select coalesce(exists (" | the same condition inside return, as PL/pgSQL needs it
-- drops: dsr_supervisor_validates_wo(uuid,uuid,uuid) | "and d.today between r.valid_from and coalesce(r.valid_to, 'infinity'::date)))), false)" | the same condition inside return, as PL/pgSQL needs it

CREATE OR REPLACE FUNCTION public.dsr_may_validate(p_project uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return (select coalesce(public.is_active_member() and exists (
    select 1 from public.projects p
     where p.id = p_project and p.org_id = (select public.auth_org_id())
       and ((select public.auth_role()) in ('Admin','Finance')
            or ((select public.auth_role()) = 'Project Manager' and p.project_manager_id = (select auth.uid()))
            or public.actor_has_role_capability('daily_report_validate')                       -- mut:rr_dsr_capability
            or (select public.actor_holds_job_role('project_control_manager')))), false));      -- mut:pcm_dsr_validate
end
$function$;

CREATE OR REPLACE FUNCTION public.dsr_supervisor_validates_wo(p_org uuid, p_profile uuid, p_wo uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  return (select coalesce(exists (
    select 1
      from public.organizations o
      join public.profiles pr on pr.id = p_profile and pr.org_id = o.id
      join public.work_orders w on w.id = p_wo and w.org_id = o.id
      cross join lateral (select public.native_org_today(o.id) as today) d
     where o.id = p_org
       and coalesce(cardinality(o.daily_report_validate_roles), 0) = 0                              -- mut:ss_dsr_default_only
       and pr.status = 'active' and pr.built_in_role = 'site_supervisor'                             -- the held key only
       and w.status <> 'Cancelled'
       and d.today between coalesce(w.start_date, '-infinity'::date) and coalesce(w.end_date, 'infinity'::date)
       and (w.responsible_person_id = pr.id                                                          -- mut:ss_dsr_wo_scope
            or exists (select 1 from public.work_order_crews r join public.crews c on c.id = r.crew_id and c.org_id = r.org_id
                        where r.work_order_id = w.id and r.org_id = w.org_id and c.field_controller_id = pr.id
                          and d.today between r.valid_from and coalesce(r.valid_to, 'infinity'::date)))), false));
end
$function$;
