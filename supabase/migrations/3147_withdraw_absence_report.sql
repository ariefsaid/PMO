-- 3147_withdraw_absence_report.sql — #3238: a person who reported not coming in today can take that report back, and then clock in.
-- A day holds a clock-in or an absence report (2967). Without this function a report sent by mistake, or by a person who came in
-- after all, closed the clock-in for the whole day.
-- What it removes: the caller's OWN report (people.profile_id = the caller), in the caller's own organisation, for the
-- organisation's today (equipment_org_today, the day report_absence writes). There is no argument for who or for which day.
-- Who is told: the people report_absence told about this report. Its notifications name the report, so they are the list; a crew
-- or a setting that changed since then does not change who hears it. The path is the same (notify_workflow_user).
-- A second call finds no report: it answers false, tells nobody and writes no audit line.
-- Deliberately no assert_not_light, as in report_absence: a light account uses this field path on its own row only.
-- No policy and no table grant changes: the table still takes no direct write.
-- Proven by supabase/tests/3147_withdraw_absence_report.test.sql.
-- Rollback: supabase/migrations/rollback/3147_withdraw_absence_report_down.sql
create function public.withdraw_absence_report() returns boolean
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_person uuid;
  v_name text;
  v_today date;
  v_id uuid;
  v_who uuid;
begin
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select w.id, w.name into v_person, v_name from public.people w
   where w.profile_id = v_uid and w.org_id = v_org and w.archived_at is null limit 1;
  v_today := public.equipment_org_today(v_org);
  delete from public.absence_reports a
   where a.person_id = v_person and a.org_id = v_org and a.work_date = v_today
   returning a.id into v_id;
  if v_id is null then
    return false;
  end if;

  for v_who in
    select distinct n.owner_id from public.notifications n
     where n.org_id = v_org
       and n.metadata -> 'entity' ->> 'type' = 'absence_report'
       and n.metadata -> 'entity' ->> 'id' = v_id::text
  loop
    perform public.notify_workflow_user(v_org, v_who, 'A crew member withdrew an absence report for today',
      v_name || ' withdrew the report of not coming in today.', 'info', 'absence_report', v_id, 'Absence');
  end loop;
  perform public.log_audit('absence.withdraw', v_org, v_uid, v_id, jsonb_build_object('work_date', v_today));
  return true;
end $$;
revoke all on function public.withdraw_absence_report() from public, anon;
grant execute on function public.withdraw_absence_report() to authenticated;
