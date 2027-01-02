-- The list of crews that a site supervisor may lend is worked out in one pass.
-- supervisor_loan_crews asked supervisor_may_lend_crew for each crew, and that asked actor_may_task_issue for each work order on the roster. The
-- last one was an SQL function, which the database prepares again for each question. 330 crews cost a supervisor about 0.5 s in each read.
-- Each of the two rules now takes a set and is written once: actor_task_issue_work_orders and supervisor_lendable_crews. The functions for one work order
-- and one crew ask the same rule with one row. Who the caller is and the day of the organisation are asked once.
-- Same answers, same rights, same callers: create or replace keeps the grants, and the two set functions are closed to the API.
-- Proof: supabase/tests/3385_crews_to_lend_in_one_pass.test.sql. Rollback: rollback/3385_crews_to_lend_in_one_pass_down.sql.
-- drops: actor_may_task_issue(uuid) | "select coalesce(public.is_active_member() and (" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: actor_may_task_issue(uuid) | "public.auth_role() in ('Admin','Executive','Project Manager','Finance')" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: actor_may_task_issue(uuid) | "or (public.actor_holds_job_role('site_supervisor')" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: actor_may_task_issue(uuid) | "and exists(select 1 from public.work_orders w where w.id=p_work_order and w.org_id=public.auth_org_id()" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: actor_may_task_issue(uuid) | "and public.native_org_today(w.org_id) between coalesce(w.start_date, '-infinity'::date) and coalesce(w.end_date, 'infinity'::date)" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: actor_may_task_issue(uuid) | "and (w.responsible_person_id=auth.uid() or exists(select 1 from public.work_order_crews r join public.crews c on c.id=r.crew_id and c.org_id=r.org_id" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: actor_may_task_issue(uuid) | "where r.work_order_id=w.id and r.org_id=w.org_id and c.field_controller_id=auth.uid()" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: actor_may_task_issue(uuid) | "and public.native_org_today(r.org_id) between r.valid_from and coalesce(r.valid_to,'infinity'::date))))" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: actor_may_task_issue(uuid) | ")),false)" | the same condition, now in actor_task_issue_work_orders, which takes a set
-- drops: supervisor_loan_crews() | "return query select c.id from public.crews c where c.org_id=public.auth_org_id() and public.supervisor_may_lend_crew(c.id);" | the same crews, now from supervisor_lendable_crews in one pass
-- drops: supervisor_may_lend_crew(uuid) | "return (coalesce(public.is_active_member() and public.actor_holds_job_role('site_supervisor')" | the same condition, now in supervisor_lendable_crews, which takes a set
-- drops: supervisor_may_lend_crew(uuid) | "and exists(select 1 from public.crews c where c.id=p_crew and c.org_id=public.auth_org_id() and c.archived_at is null" | the same condition, now in supervisor_lendable_crews, which takes a set
-- drops: supervisor_may_lend_crew(uuid) | "and (c.field_controller_id=auth.uid() or exists(select 1 from public.work_order_crews r" | the same condition, now in supervisor_lendable_crews, which takes a set
-- drops: supervisor_may_lend_crew(uuid) | "where r.crew_id=c.id and r.org_id=c.org_id" | the same condition, now in supervisor_lendable_crews, which takes a set
-- drops: supervisor_may_lend_crew(uuid) | "and public.native_org_today(r.org_id) between r.valid_from and coalesce(r.valid_to,'infinity'::date)" | the same condition, now in supervisor_lendable_crews, which takes a set
-- drops: supervisor_may_lend_crew(uuid) | "and public.actor_may_task_issue(r.work_order_id)))),false));" | the same condition, now in supervisor_lendable_crews, which takes a set

-- Of the given work orders, those on which the caller may make a task from an issue. A manager level may on each of them, also on one that is not known, as before.
create function public.actor_task_issue_work_orders(p_work_orders uuid[])
 returns setof uuid
 language plpgsql
 stable security definer
 set search_path = public, pg_temp
as $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_today date;
begin
  if not public.is_active_member() then return; end if;
  if public.auth_role() in ('Admin','Executive','Project Manager','Finance') then
    return query select x from unnest(p_work_orders) x;
    return;
  end if;
  if not public.actor_holds_job_role('site_supervisor') then return; end if; -- mut:site_supervisor_role
  v_today := public.native_org_today(v_org);
  return query
    select w.id from public.work_orders w
     where w.id = any (p_work_orders) and w.org_id = v_org
       and v_today between coalesce(w.start_date, '-infinity'::date) and coalesce(w.end_date, 'infinity'::date) -- mut:site_assignment_dates
       and (w.responsible_person_id = v_uid
            or exists (select 1 from public.work_order_crews r join public.crews c on c.id = r.crew_id and c.org_id = r.org_id
                        where r.work_order_id = w.id and r.org_id = w.org_id and c.field_controller_id = v_uid
                          and v_today between r.valid_from and coalesce(r.valid_to, 'infinity'::date)));
end $function$;
revoke all on function public.actor_task_issue_work_orders(uuid[]) from public, anon, authenticated;

create or replace function public.actor_may_task_issue(p_work_order uuid)
 returns boolean
 language plpgsql
 stable security definer
 set search_path = public, pg_temp
as $function$
begin
  return exists (select 1 from public.actor_task_issue_work_orders(array[p_work_order]));
end $function$;

-- The crews that the caller may lend, as a site supervisor: of the given crews, or of all crews when the list is null.
create function public.supervisor_lendable_crews(p_crews uuid[])
 returns setof uuid
 language plpgsql
 stable security definer
 set search_path = public, pg_temp
as $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_today date;
  v_work_orders uuid[];
begin
  perform public.assert_not_light(); -- mut:site_helper_light
  if not (public.is_active_member() and public.actor_holds_job_role('site_supervisor')) then return; end if;
  v_today := public.native_org_today(v_org);
  v_work_orders := array(select public.actor_task_issue_work_orders(array(
    select distinct r.work_order_id from public.work_order_crews r
     where r.org_id = v_org and (p_crews is null or r.crew_id = any (p_crews))
       and v_today between r.valid_from and coalesce(r.valid_to, 'infinity'::date))));
  return query
    select c.id from public.crews c
     where c.org_id = v_org and c.archived_at is null and (p_crews is null or c.id = any (p_crews))
       and (c.field_controller_id = v_uid
            or exists (select 1 from public.work_order_crews r
                        where r.crew_id = c.id and r.org_id = c.org_id
                          and v_today between r.valid_from and coalesce(r.valid_to, 'infinity'::date) -- mut:site_roster_dates
                          and r.work_order_id = any (v_work_orders)));
end $function$;
revoke all on function public.supervisor_lendable_crews(uuid[]) from public, anon, authenticated;

create or replace function public.supervisor_may_lend_crew(p_crew uuid)
 returns boolean
 language plpgsql
 stable security definer
 set search_path = public, pg_temp
as $function$
begin
  perform public.assert_not_light();
  return exists (select 1 from public.supervisor_lendable_crews(array[p_crew]));
end $function$;

create or replace function public.supervisor_loan_crews()
 returns setof uuid
 language plpgsql
 stable security definer
 set search_path = public, pg_temp
as $function$
begin
  perform public.assert_not_light();
  return query select c from public.supervisor_lendable_crews(null) c;
end $function$;
