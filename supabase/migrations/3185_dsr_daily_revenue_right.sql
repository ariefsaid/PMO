-- 3185_dsr_daily_revenue_right.sql — the Operational Manager reads revenue on the daily site report (REQ-24, REQ-25, INV-4).
-- New gate dsr_may_see_daily_revenue(p_project): true when dsr_may_see_revenue(p_project) is true, or when the caller is an active
-- member of the project's organisation and holds the operational_manager key. dsr_may_see_revenue is unchanged, so every other money
-- read (performance, daily targets, revenue plan, discipline revenue, earned and billed, the management pack, area rates) keeps
-- the old rule and the Operational Manager reads none of them through this file.
-- The new gate replaces the old one in exactly three places: dsr_report_revenue, work_order_validated_revenue (the "Validated to date"
-- figure of the site report header) and the revenue mask of dsr_validation_queue.
-- Restated from the live definitions: dsr_report_revenue (2570, with the 1209 light-account guard already in its text),
-- dsr_validation_queue (3184), work_order_validated_revenue (1041 plus the guard that 1209 added at apply time:
-- perform public.assert_not_light() as the first statement). On the test box, after a database reset, the three live bodies were
-- compared with the bodies of the earlier migrations: the only differences are the gate swap and two comparisons that ask for the
-- caller once. The production bodies still need the same compare before production.
-- Built-in job roles switched off: the Operational Manager keeps this right, as the Project Control Manager keeps its right in
-- the old gate. Turning the switch off clears no key.
-- Test: supabase/tests/3185_dsr_daily_revenue_right.test.sql. Rollback: rollback/3185_dsr_daily_revenue_right_down.sql.
-- drops: dsr_report_revenue(uuid) | "if not (public.dsr_may_see_revenue(r.project_id)" | the report revenue read asks the new gate that also admits the Operational Manager
-- drops: work_order_validated_revenue(uuid) | "if not public.dsr_may_see_revenue(v_project) then raise exception 'you cannot see revenue on this project' using errcode = '42501'; end if;" | the work order figure asks the new gate that also admits the Operational Manager
-- drops: dsr_report_revenue(uuid) | "select * into r from public.daily_site_reports where id = p_report and org_id = public.auth_org_id();" | the same comparison, asked once per read (check:slow-sql)
-- drops: work_order_validated_revenue(uuid) | "select project_id into v_project from public.work_orders where id = p_work_order and org_id = public.auth_org_id();" | the same comparison, asked once per read (check:slow-sql)
-- drops: dsr_validation_queue() | "when public.dsr_may_see_revenue(d.project_id) then" | the queue revenue mask asks the new gate that also admits the Operational Manager

CREATE OR REPLACE FUNCTION public.dsr_may_see_daily_revenue(p_project uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(public.dsr_may_see_revenue(p_project)
    or (public.is_active_member() and exists (
         select 1 from public.projects p
          where p.id = p_project and p.org_id = (select public.auth_org_id()))
        and public.actor_holds_job_role('operational_manager')), false)                                -- mut:ds_om_revenue
$function$
;
comment on function public.dsr_may_see_daily_revenue(uuid) is
  'Who reads revenue on the daily site report and the daily sales report: everyone dsr_may_see_revenue admits, plus the Operational Manager on every project of its organisation.';
revoke all on function public.dsr_may_see_daily_revenue(uuid) from public, anon;
grant execute on function public.dsr_may_see_daily_revenue(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.dsr_report_revenue(p_report uuid)
 RETURNS TABLE(line_id uuid, rate numeric, rate_source text, amount numeric, frozen boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r public.daily_site_reports;
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  select * into r from public.daily_site_reports where id = p_report and org_id = (select public.auth_org_id());
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if not (public.dsr_may_see_daily_revenue(r.project_id)                                              -- mut:ds_report_revenue_gate
    or (r.status = 'validated' and public.actor_holds_job_role('quantity_surveyor')
      and coalesce((select o.qs_report_revenue_enabled from public.organizations o where o.id = r.org_id), false))) then raise exception 'you cannot see revenue on this project' using errcode = '42501'; end if;
  if r.status = 'validated' then
    return query select l.id, l.frozen_rate, l.frozen_rate_source, l.frozen_amount, true
      from public.dsr_progress_lines l where l.report_id = r.id order by l.position;
  else
    return query select l.id, v.rate, v.source, case when v.rate is null then null else public.dsr_line_amount(l.quantity, v.rate) end, false
      from public.dsr_progress_lines l
      left join lateral public.dsr_line_rate(l.work_order_line_id, l.sub_stage, r.variant_id, r.work_date, r.area_id) v on true
     where l.report_id = r.id order by l.position;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.work_order_validated_revenue(p_work_order uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_project uuid;
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  select project_id into v_project from public.work_orders where id = p_work_order and org_id = (select public.auth_org_id());
  if v_project is null then raise exception 'work order not found' using errcode = 'P0002'; end if;
  if not public.dsr_may_see_daily_revenue(v_project) then raise exception 'you cannot see revenue on this project' using errcode = '42501'; end if;   -- mut:ds_wo_revenue_gate
  return coalesce((select sum(l.frozen_amount) from public.dsr_progress_lines l
    join public.daily_site_reports d on d.id = l.report_id
   where d.work_order_id = p_work_order and d.status = 'validated' and d.superseded_at is null and d.archived_at is null), 0);
end $function$;

CREATE OR REPLACE FUNCTION public.dsr_validation_queue()
 RETURNS TABLE(report_id uuid, project_id uuid, work_order_id uuid, work_order_label text, work_date date, author_id uuid, author_name text, submitted_at timestamp with time zone, total_revenue numeric, unrated_lines integer, age_days integer, waiting_for_validator boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  return query
  select d.id, d.project_id, d.work_order_id, coalesce(w.wo_number || ' · ', '') || w.title, d.work_date, d.author_id,
         a.full_name, d.submitted_at,
         case
           when public.dsr_may_see_daily_revenue(d.project_id) then -- mut:ds_queue_revenue_gate
             coalesce((select sum(public.dsr_line_amount(l.quantity, v.rate)) from public.dsr_progress_lines l
                       left join lateral public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id) v on true
                       where l.report_id = d.id), 0)
           else null::numeric
         end,
         (select count(*)::integer from public.dsr_progress_lines l
           where l.report_id = d.id and l.work_order_line_id is not null and l.quantity > 0 and not exists (select 1 from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id))),
         greatest(0, (public.equipment_org_today(d.org_id) - d.work_date) - 1),
         not exists (select 1 from public.profiles pr join public.projects p on p.id = d.project_id
                      where pr.org_id = d.org_id and pr.status = 'active' and pr.id <> d.author_id
                        and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = pr.id)   -- mut:dsr_foreman_validator_count
                        and not public.is_light_role_key(pr.built_in_role)
                        and (pr.role in ('Admin','Finance')
                             or (pr.role = 'Project Manager' and p.project_manager_id = pr.id)
                             or public.dsr_fills_validate_role(d.org_id, pr.id)  -- mut:dsr_validate_org_role
                             or (pr.built_in_role = 'site_supervisor' and public.dsr_supervisor_validates_wo(d.org_id, pr.id, d.work_order_id))))
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    left join public.profiles a on a.id = d.author_id
   where d.org_id = (select public.auth_org_id()) and d.status = 'submitted' and d.archived_at is null
     and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))            -- mut:dsr_foreman_queue
     and d.author_id is distinct from (select auth.uid())                                          -- mut:rsd_queue_author
     and (public.dsr_may_validate(d.project_id)
          or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))   -- mut:ss_dsr_queue
   order by d.submitted_at, d.id;
end $function$;
