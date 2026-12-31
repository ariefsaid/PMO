-- 3188_dsr_checker_revenue.sql: revenue for checkers, by setting (REQ-27).
-- dsr_report_revenue gains one arm. The setting organizations.dsr_checker_sees_revenue is on, the caller holds the check right on the project,
-- and either the report waits for its check and the caller may check it (did not enter it, is not its foreman: the rule of dsr_assert_may_check),
-- or the report is submitted or validated and the caller is its checker or one of the people who saved a change at its check.
-- A light account is still refused first. A validated report returns its frozen amounts, as for every other reader. Nothing else changes:
-- not dsr_may_see_daily_revenue, not the queue, not "Validated to date", not the daily sales report. A person who may not check the report gets no money
-- through this arm.
-- Restated from dsr_report_revenue of 3185 (which holds the assert_not_light guard in its text; the live body was compared on the test box).
-- Mutation markers: dsr_crev_setting, dsr_crev_right, dsr_crev_entered, dsr_crev_foreman, dsr_crev_waiting, dsr_crev_state (on the lines of the arm) and dsr_crev_null (the coalesce around the whole condition).
-- The whole condition sits in one coalesce, so a null part (an unchecked report has no checker, a foreman may have no login) can never let the read through.
-- Test: supabase/tests/3188_dsr_checker_revenue.test.sql. Rollback: rollback/3188_dsr_checker_revenue_down.sql.
-- drops: dsr_report_revenue(uuid) | "declare r public.daily_site_reports;" | the caller is read once for the checker arm
-- drops: dsr_report_revenue(uuid) | "if not (public.dsr_may_see_daily_revenue(r.project_id)" | the whole condition sits in one coalesce
-- drops: dsr_report_revenue(uuid) | "and coalesce((select o.qs_report_revenue_enabled from public.organizations o where o.id = r.org_id), false))) then raise exception 'you cannot see revenue on this project' using errcode = '42501'; end if;" | the condition gains the checker arm

CREATE OR REPLACE FUNCTION public.dsr_report_revenue(p_report uuid)
 RETURNS TABLE(line_id uuid, rate numeric, rate_source text, amount numeric, frozen boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare r public.daily_site_reports; v_uid uuid := (select auth.uid());
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  select * into r from public.daily_site_reports where id = p_report and org_id = (select public.auth_org_id());
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if not coalesce(public.dsr_may_see_daily_revenue(r.project_id)                                              -- mut:ds_report_revenue_gate
    or (r.status = 'validated' and public.actor_holds_job_role('quantity_surveyor')
      and coalesce((select o.qs_report_revenue_enabled from public.organizations o where o.id = r.org_id), false))
    -- REQ-27: with the setting on, a person who may check this report reads its revenue while it waits for their check and after they checked it.
    -- Whoever entered the report or is its foreman reads none through this arm, at any time.
    or (coalesce((select o.dsr_checker_sees_revenue from public.organizations o where o.id = r.org_id), false)   -- mut:dsr_crev_setting
        and public.dsr_may_check(r.project_id)                                                                    -- mut:dsr_crev_right
        and not (v_uid = r.author_id or v_uid = any (r.entered_by_ids))                                           -- mut:dsr_crev_entered
        and not exists (select 1 from public.people fp where fp.id = r.foreman_person_id and fp.profile_id = v_uid)   -- mut:dsr_crev_foreman
        and (r.status = 'waiting_check'                                                                           -- mut:dsr_crev_waiting
             or (r.status in ('submitted', 'validated')                                                           -- mut:dsr_crev_state
                 and (r.checked_by = v_uid or v_uid = any (r.checked_by_ids))))), false) then raise exception 'you cannot see revenue on this project' using errcode = '42501'; end if;   -- mut:dsr_crev_null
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
