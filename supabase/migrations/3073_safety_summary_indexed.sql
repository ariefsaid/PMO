-- 3073_safety_summary_indexed.sql: the monthly safety summary reads present attendance through an index and finds each project's last lost-time day once.
-- The summary read all attendance rows of the organisation to find the locked ones, and asked for the last lost-time incident again for every row.
-- Present attendance now has an index by organisation and date, and the last lost-time day of each project is read once and joined.
-- Each call is planned for its own values, because a plan kept from earlier calls joined every attendance row to every project.
-- The figures, the hidden reasons and the access rules are the same.
-- Rollback: rollback/3073_safety_summary_indexed_down.sql.
-- drops: get_safety_summary(uuid,date) | "and a.work_date > coalesce((select max(i.incident_date) from public.incident_reports i" | the last lost-time day of each project is read once and joined
-- drops: get_safety_summary(uuid,date) | "where i.org_id = v_org and i.project_id = a.project_id and i.lost_time" | the last lost-time day of each project is read once and joined
-- drops: get_safety_summary(uuid,date) | "and i.incident_date < v_to), '-infinity'::date);" | the last lost-time day of each project is read once and joined
-- drops: get_safety_summary(uuid,date) | "language plpgsql stable security definer set search_path = public, pg_temp as $$" | the function plans each call for its own values, so a kept plan never joins attendance row by row

create index if not exists attendance_days_org_present_date_idx on public.attendance_days (org_id, work_date) where status = 'present';

create or replace function public.get_safety_summary(p_project uuid default null, p_month date default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_org uuid := public.auth_org_id();
  v_tz text;
  v_from date;
  v_to date;
  v_worked bigint; v_safe bigint; v_locked_rows bigint; v_locked_rows_all bigint;
  v_lt int; v_rec int; v_nm bigint; v_talks int; v_complete int; v_nosafe int;
  v_hidden jsonb := '{}'::jsonb;
begin
  perform public.assert_not_light();   -- 1480: a field account never reads the summary
  if not public.is_active_member() then
    raise exception 'not a member of an organisation' using errcode = '42501';
  end if;
  if p_project is not null and not exists (select 1 from public.projects p where p.id = p_project and p.org_id = v_org) then
    raise exception 'project not in this organisation' using errcode = '42501';
  end if;
  select o.default_timezone into v_tz from public.organizations o where o.id = v_org;
  v_from := coalesce(date_trunc('month', p_month)::date, public.org_current_month(v_tz, now()));
  v_to := (v_from + interval '1 month')::date;   -- exclusive

  select coalesce(sum(round((a.hours + coalesce(a.overtime_hours, 0)) * 60)), 0)::bigint, count(*)
    into v_worked, v_locked_rows
    from public.attendance_days a join public.projects pr on pr.id = a.project_id
   where a.org_id = v_org and a.status = 'present' and a.locked_at is not null
     and a.work_date >= v_from and a.work_date < v_to and (p_project is null or a.project_id = p_project);

  select coalesce(sum(round((a.hours + coalesce(a.overtime_hours, 0)) * 60)), 0)::bigint, count(*)
    into v_safe, v_locked_rows_all
    from public.attendance_days a
    left join (select i.project_id, max(i.incident_date) as last_lost from public.incident_reports i
                where i.org_id = v_org and i.lost_time and i.incident_date < v_to group by i.project_id) lt on lt.project_id = a.project_id
   where a.org_id = v_org and a.status = 'present' and a.locked_at is not null and a.work_date < v_to
     and (p_project is null or a.project_id = p_project)
     and a.work_date > coalesce(lt.last_lost, '-infinity'::date);

  select count(*) filter (where i.lost_time),
         count(*) filter (where not i.lost_time and i.severity in ('Medium', 'High', 'Critical'))
    into v_lt, v_rec
    from public.incident_reports i
   where i.org_id = v_org and i.incident_date >= v_from and i.incident_date < v_to and (p_project is null or i.project_id = p_project);

  with cur as (
    select s.* from public.safety_days s
     where s.org_id = v_org and s.status = 'locked' and s.work_date >= v_from and s.work_date < v_to
       and (p_project is null or s.project_id = p_project)
       and not exists (select 1 from public.safety_days n where n.supersedes_id = s.id)
  )
  select coalesce((select sum(e.near_misses) from public.safety_officer_entries e join cur on cur.id = e.day_id), 0),
         (select count(*) from public.safety_toolbox_talks t join cur on cur.id = t.day_id),
         (select count(*) from cur where coalesce(cardinality(public.safety_day_missing(cur.id)), 0) = 0)
    into v_nm, v_talks, v_complete;

  select count(*) into v_nosafe from (
    select a.work_order_id, a.work_date from public.attendance_days a
     where a.org_id = v_org and a.status = 'present' and a.work_date >= v_from and a.work_date < v_to
       and (p_project is null or a.project_id = p_project)
     group by a.work_order_id, a.work_date
    having not exists (select 1 from public.safety_days s where s.work_order_id = a.work_order_id and s.work_date = a.work_date
                          and s.status = 'locked' and s.org_id = v_org)) x;

  if v_locked_rows = 0 then
    v_hidden := v_hidden || jsonb_build_object('worked_minutes', 'no locked or approved attendance in this month');
  end if;
  if v_locked_rows_all = 0 then
    v_hidden := v_hidden || jsonb_build_object('safe_minutes', 'no locked or approved attendance to count from');
  end if;

  return jsonb_build_object(
    'month', v_from, 'timezone', v_tz, 'project_id', p_project,
    'worked_minutes', case when v_locked_rows = 0 then null else v_worked end,
    'safe_minutes', case when v_locked_rows_all = 0 then null else v_safe end,
    'lost_time_incidents', v_lt, 'recordable_incidents', v_rec, 'near_misses', v_nm, 'toolbox_talks', v_talks,
    'complete_days', v_complete, 'days_without_record', v_nosafe, 'hidden', v_hidden);
end $$;
