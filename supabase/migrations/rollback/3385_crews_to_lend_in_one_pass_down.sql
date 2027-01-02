-- Restores the three functions of 2380 and 2384, which ask each crew and each work order apart.
CREATE OR REPLACE FUNCTION public.actor_may_task_issue(p_work_order uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
select coalesce(public.is_active_member() and (
 public.auth_role() in ('Admin','Executive','Project Manager','Finance')
 or (public.actor_holds_job_role('site_supervisor') -- mut:site_supervisor_role
 and exists(select 1 from public.work_orders w where w.id=p_work_order and w.org_id=public.auth_org_id()
 and public.native_org_today(w.org_id) between coalesce(w.start_date, '-infinity'::date) and coalesce(w.end_date, 'infinity'::date) -- mut:site_assignment_dates
 and (w.responsible_person_id=auth.uid() or exists(select 1 from public.work_order_crews r join public.crews c on c.id=r.crew_id and c.org_id=r.org_id
 where r.work_order_id=w.id and r.org_id=w.org_id and c.field_controller_id=auth.uid()
 and public.native_org_today(r.org_id) between r.valid_from and coalesce(r.valid_to,'infinity'::date))))
)),false)
$function$;

CREATE OR REPLACE FUNCTION public.supervisor_may_lend_crew(p_crew uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 perform public.assert_not_light(); -- mut:site_helper_light
 return (coalesce(public.is_active_member() and public.actor_holds_job_role('site_supervisor')
 and exists(select 1 from public.crews c where c.id=p_crew and c.org_id=public.auth_org_id() and c.archived_at is null
 and (c.field_controller_id=auth.uid() or exists(select 1 from public.work_order_crews r
 where r.crew_id=c.id and r.org_id=c.org_id
 and public.native_org_today(r.org_id) between r.valid_from and coalesce(r.valid_to,'infinity'::date) -- mut:site_roster_dates
 and public.actor_may_task_issue(r.work_order_id)))),false));
end $function$;

CREATE OR REPLACE FUNCTION public.supervisor_loan_crews()
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 perform public.assert_not_light(); -- mut:site_helper_light
 return query select c.id from public.crews c where c.org_id=public.auth_org_id() and public.supervisor_may_lend_crew(c.id);
end $function$;

drop function public.supervisor_lendable_crews(uuid[]);
drop function public.actor_task_issue_work_orders(uuid[]);
