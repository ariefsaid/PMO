-- The list of daily reports that wait for a check answers faster (#3778).
-- It asked for each report who else may check it, over every person of the organisation, and it read the rate of each line two times.
-- It now finds the people who may check every project once, asks each right once for a project or a work order, and reads each rate once.
-- Same rows, order, amounts, refusals and access as before.
-- Proof: supabase/tests/3377_daily_report_queue_faster.test.sql. Rollback: rollback/3377_daily_report_queue_faster_down.sql.
-- drops: dsr_validation_queue() | "declare v_readable uuid[];" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "select coalesce(array_agg(j.project_id), '{}'::uuid[]) into v_readable from (select distinct d0.project_id from public.daily_site_reports d0" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "where d0.org_id = (select public.auth_org_id()) and d0.status = 'submitted' and d0.archived_at is null offset 0) j" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "where public.dsr_may_see_daily_revenue(j.project_id);" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "case" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "when d.project_id = any (v_readable) then" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "coalesce((select sum(public.dsr_line_amount(l.quantity, v.rate)) from public.dsr_progress_lines l" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "where l.report_id = d.id), 0)" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "else null::numeric" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "end," | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "(select count(*)::integer from public.dsr_progress_lines l" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "where l.report_id = d.id and l.work_order_line_id is not null and l.quantity > 0 and not exists (select 1 from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id)))," | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "greatest(0, (public.equipment_org_today(d.org_id) - d.work_date) - 1)," | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "not exists (select 1 from public.profiles pr join public.projects p on p.id = d.project_id" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "where pr.org_id = d.org_id and pr.status = 'active' and pr.id <> d.author_id" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = pr.id)" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "and not public.is_light_role_key(pr.built_in_role)" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "or (pr.role = 'Project Manager' and p.project_manager_id = pr.id)" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "or public.dsr_fills_validate_role(d.org_id, pr.id)" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "or (pr.built_in_role = 'site_supervisor' and public.dsr_supervisor_validates_wo(d.org_id, pr.id, d.work_order_id))))" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "where d.org_id = (select public.auth_org_id()) and d.status = 'submitted' and d.archived_at is null" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "and d.author_id is distinct from (select auth.uid())" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "and not ((select auth.uid()) = any (d.entered_by_ids) or (select auth.uid()) = any (d.checked_by_ids))" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "and (public.dsr_may_validate(d.project_id)" | the same rule, now in the step that asks it once
-- drops: dsr_validation_queue() | "or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))" | the same rule, now in the step that asks it once

CREATE OR REPLACE FUNCTION public.dsr_validation_queue()
 RETURNS TABLE(report_id uuid, project_id uuid, work_order_id uuid, work_order_label text, work_date date, author_id uuid, author_name text, submitted_at timestamp with time zone, total_revenue numeric, unrated_lines integer, age_days integer, waiting_for_validator boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
#variable_conflict use_column
declare
  v_org uuid;
  v_uid uuid := (select auth.uid());
  v_reports uuid[];          -- the waiting reports that are not the caller's own work
  v_projects uuid[];         -- their projects where the caller may check every report
  v_work_orders uuid[];      -- their work orders where the caller checks as the site supervisor
  v_readable uuid[];
  v_everywhere uuid[];       -- the people who may check a report of every project
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  v_org := public.auth_org_id();
  v_reports := array(select d.id from public.daily_site_reports d
   where d.org_id = v_org and d.status = 'submitted' and d.archived_at is null
     and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = v_uid)            -- mut:dsr_foreman_queue
     and d.author_id is distinct from v_uid                                                        -- mut:rsd_queue_author
     and not (v_uid = any (d.entered_by_ids) or v_uid = any (d.checked_by_ids)));                  -- mut:dsr_queue_parties
  if v_reports = '{}' then return; end if;
  -- Each right is asked once for each project or work order that has a report waiting, not once for each report.
  v_projects := array(select j.project_id from (select distinct d.project_id from public.daily_site_reports d where d.id = any (v_reports) offset 0) j
                       where public.dsr_may_validate(j.project_id));
  v_work_orders := array(select j.work_order_id from (select distinct d.work_order_id from public.daily_site_reports d
                                                       where d.id = any (v_reports) and d.project_id <> all (v_projects) offset 0) j
                          where public.dsr_supervisor_validates_wo(v_org, v_uid, j.work_order_id));                          -- mut:ss_dsr_queue
  v_reports := array(select d.id from public.daily_site_reports d where d.id = any (v_reports)
                        and (d.project_id = any (v_projects) or d.work_order_id = any (v_work_orders)));
  if v_reports = '{}' then return; end if;
  v_readable := array(select j.project_id from (select distinct d.project_id from public.daily_site_reports d where d.id = any (v_reports) offset 0) j
                       where public.dsr_may_see_daily_revenue(j.project_id));                     -- mut:ds_queue_revenue_gate
  v_everywhere := array(select pr.id from public.profiles pr
                         where pr.org_id = v_org and pr.status = 'active' and not public.is_light_role_key(pr.built_in_role)
                           and (pr.role in ('Admin','Finance')
                                or public.dsr_fills_validate_role(v_org, pr.id)));                 -- mut:dsr_validate_org_role
  return query
  select d.id, d.project_id, d.work_order_id, coalesce(w.wo_number || ' · ', '') || w.title, d.work_date, d.author_id,
         a.full_name, d.submitted_at,
         case when d.project_id = any (v_readable) then coalesce(t.revenue, 0) else null::numeric end,
         t.unrated,
         greatest(0, ((select public.equipment_org_today(v_org)) - d.work_date) - 1),
         -- Who else may check: first the people of every project and the project manager, then the site supervisors of the work order.
         not (exists (select 1 from unnest(v_everywhere || case when m.id is not null then array[m.id] else '{}' end) o(id)
                       where o.id <> d.author_id and o.id is distinct from fp.profile_id           -- mut:dsr_foreman_validator_count
                         and o.id <> all (d.entered_by_ids || d.checked_by_ids))
              or exists (select 1 from public.profiles pr
                          where pr.org_id = v_org and pr.status = 'active' and pr.built_in_role = 'site_supervisor'
                            and pr.id <> d.author_id and pr.id is distinct from fp.profile_id
                            and pr.id <> all (d.entered_by_ids || d.checked_by_ids)
                            and public.dsr_supervisor_validates_wo(v_org, pr.id, d.work_order_id)))
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    join public.projects p on p.id = d.project_id
    left join public.profiles a on a.id = d.author_id
    left join public.people fp on fp.id = d.foreman_person_id
    left join public.profiles m on m.id = p.project_manager_id and m.org_id = v_org and m.role = 'Project Manager' and m.status = 'active'
                               and not public.is_light_role_key(m.built_in_role)
    -- The rate of each line is read once, for the revenue and for the count of lines without a rate.
    cross join lateral (
      select sum(public.dsr_line_amount(l.quantity, v.rate)) as revenue,
             (count(*) filter (where l.work_order_line_id is not null and l.quantity > 0 and v.source is null))::integer as unrated
        from public.dsr_progress_lines l
        left join lateral public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id) v on true
       where l.report_id = d.id) t
   where d.id = any (v_reports)
   order by d.submitted_at, d.id;
end $function$;
