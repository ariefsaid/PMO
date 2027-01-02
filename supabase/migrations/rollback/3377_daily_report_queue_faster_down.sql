-- Rollback of 3377: the rule stands in each function again.
CREATE OR REPLACE FUNCTION public.dsr_validation_queue()
 RETURNS TABLE(report_id uuid, project_id uuid, work_order_id uuid, work_order_label text, work_date date, author_id uuid, author_name text, submitted_at timestamp with time zone, total_revenue numeric, unrated_lines integer, age_days integer, waiting_for_validator boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare v_readable uuid[];
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  -- The revenue right is asked once for each project that has a report waiting, not once for each report (the same answer, at a third of the cost).
  select coalesce(array_agg(j.project_id), '{}'::uuid[]) into v_readable from (select distinct d0.project_id from public.daily_site_reports d0
    where d0.org_id = (select public.auth_org_id()) and d0.status = 'submitted' and d0.archived_at is null offset 0) j
   where public.dsr_may_see_daily_revenue(j.project_id);                                              -- mut:ds_queue_revenue_gate
  return query
  select d.id, d.project_id, d.work_order_id, coalesce(w.wo_number || ' · ', '') || w.title, d.work_date, d.author_id,
         a.full_name, d.submitted_at,
         case
           when d.project_id = any (v_readable) then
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
                        and pr.id <> all (d.entered_by_ids || d.checked_by_ids)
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
     and not ((select auth.uid()) = any (d.entered_by_ids) or (select auth.uid()) = any (d.checked_by_ids))   -- mut:dsr_queue_parties
     and (public.dsr_may_validate(d.project_id)
          or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))   -- mut:ss_dsr_queue
   order by d.submitted_at, d.id;
end $function$;
