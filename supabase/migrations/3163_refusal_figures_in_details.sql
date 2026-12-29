-- 3163_refusal_figures_in_details.sql — #2745: the figures of a coded refusal (a date, a quantity, a row number) travel in DETAIL as a
-- JSON object of strings, so the app does not read them out of the English sentence. The sentences stay as they are.
-- What is refused, for whom and when is unchanged: every condition, SQLSTATE, message and check order is the same. No grant changes.
-- Each body is the one the database held before this file, with only the raise lines changed.
-- Proven by the "#2745" assertions beside each refusal in supabase/tests.
-- Reverse: rollback/3163_refusal_figures_in_details_down.sql

-- drops: attendance_generate_timesheet(uuid,date) | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
-- drops: attendance_generate_timesheet(uuid,date) | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.attendance_generate_timesheet(p_worker_id uuid, p_week_start date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.auth_org_id();
  v_profile uuid;
  v_sheet uuid;
  v_status public.timesheet_status;
  v_week_end date := p_week_start + 6;
  v_present int;
  v_same boolean;
  v_entry uuid;
  v_n int;
  v_missing date;
  r record;
begin
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'ATT_WEEK: a week starts on a Monday' using errcode = '22023';
  end if;
  select w.profile_id into v_profile from public.people w where w.id = p_worker_id and w.org_id = v_org;
  if not found then
    raise exception 'person not found' using errcode = 'P0002';   -- SECURITY: another org's id reads as absent
  end if;
  -- Serialise generation per person-week.
  perform pg_advisory_xact_lock(hashtextextended('att-week:' || p_worker_id::text || ':' || p_week_start::text, 0));

  select count(*) into v_present from public.attendance_days a
   where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end and a.status = 'present';
  if v_present = 0 then
    raise exception 'ATT_WEEK_EMPTY: this person has no present days that week' using errcode = '22023';
  end if;
  -- Authority: whoever may record every one of the week's records (a crew manager, or their crews' field controller).
  if exists (select 1 from public.attendance_days a
              where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end
                and not public.attendance_can_record(a.crew_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  -- OQ-CRW-2: a conflict between methods is settled before anyone is paid for it.
  if exists (select 1 from public.attendance_days a
              where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end and a.needs_review) then
    raise exception 'ATT_NEEDS_REVIEW: settle the days where check-in and roster disagree first' using errcode = '23514';
  end if;
  -- 3090: a clock-in gives presence, not hours. A present day whose hours are not set yet is never submitted as zero.
  select a.work_date into v_missing from public.attendance_days a
   where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end and a.status = 'present'
     and public.attendance_hours_not_set(a.source, a.hours, a.tick_hours, a.phone_hours)
   order by a.work_date limit 1;
  if v_missing is not null then
    raise exception 'ATT_HOURS_MISSING: the hours for % are not set yet; set them before the week is submitted', to_char(v_missing, 'YYYY-MM-DD')
      using errcode = '23514', detail = jsonb_build_object('date', to_char(v_missing, 'YYYY-MM-DD'))::text;
  end if;

  if v_profile is null then
    -- FR-CRW-016 / OQ-CRW-3: no login, so no timesheet. Submit the week's open present days on the attendance itself.
    update public.attendance_days a set submitted_at = now()
     where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end
       and a.status = 'present' and a.submitted_at is null and a.locked_at is null;
    get diagnostics v_n = row_count;
    if v_n > 0 then
      perform public.log_audit('attendance.submit_week', v_org, v_uid, p_worker_id,
                jsonb_build_object('week_start', p_week_start, 'days', v_n));
    end if;
    return jsonb_build_object('mode', 'attendance', 'timesheet_id', null, 'changed', v_n > 0);
  end if;

  perform public.assert_feature_on(v_org, 'timesheets');
  -- A day split between two work orders of one project cannot be one timesheet line (one line per project and day).
  if exists (select 1 from public.attendance_days a
              where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end and a.status = 'present'
              group by a.project_id, a.work_date having count(*) > 1) then
    raise exception 'ATT_TS_SPLIT_DAY: a day is split across two work orders of one project; correct the attendance first'
      using errcode = '23514';
  end if;

  select t.id, t.status into v_sheet, v_status from public.timesheets t
   where t.user_id = v_profile and t.week_start_date = p_week_start for update;

  -- FR-CRW-018: already generated from exactly this attendance and sent on → nothing to do.
  select v_sheet is not null
     and not exists (select 1 from public.attendance_days a
                      left join public.timesheet_entries e on e.id = a.timesheet_entry_id and e.timesheet_id = v_sheet
                      where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end
                        and ((a.status = 'present' and (e.id is null or e.project_id <> a.project_id
                                                        or e.entry_date <> a.work_date
                                                        or e.work_order_id is distinct from a.work_order_id
                                                        or e.hours <> a.hours + coalesce(a.overtime_hours, 0)))
                             or (a.status <> 'present' and a.timesheet_entry_id is not null)))
    into v_same;
  if v_same and v_status in ('Submitted', 'Approved') then
    return jsonb_build_object('mode', 'timesheet', 'timesheet_id', v_sheet, 'changed', false);
  end if;
  if v_sheet is not null and v_status <> 'Draft' then
    raise exception 'ATT_TS_NOT_DRAFT: this week''s timesheet is %; change it through the timesheet correction path', v_status
      using errcode = '55000';
  end if;
  if v_sheet is null then
    insert into public.timesheets (org_id, user_id, week_start_date, status)
    values (v_org, v_profile, p_week_start, 'Draft') returning id into v_sheet;
  end if;

  -- Lines for days that are no longer present go.
  for r in select a.id, a.timesheet_entry_id from public.attendance_days a
            where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end
              and a.status <> 'present' and a.timesheet_entry_id is not null loop
    update public.attendance_days set timesheet_entry_id = null where id = r.id;
    delete from public.timesheet_entries where id = r.timesheet_entry_id and timesheet_id = v_sheet;
  end loop;

  for r in select a.* from public.attendance_days a
            where a.worker_id = p_worker_id and a.work_date between p_week_start and v_week_end and a.status = 'present'
            order by a.work_date loop
    -- 3036: prefer the linked line; otherwise match the full composite cell key (null-safe).
    select e.id into v_entry from public.timesheet_entries e
     where e.id = r.timesheet_entry_id and e.timesheet_id = v_sheet
       and e.project_id = r.project_id and e.entry_date = r.work_date;
    if v_entry is null then
      select e.id into v_entry from public.timesheet_entries e
       where e.timesheet_id = v_sheet and e.project_id = r.project_id and e.entry_date = r.work_date
         and e.work_order_id is not distinct from r.work_order_id
         and e.discipline_id is not distinct from (select c.discipline_id from public.crews c where c.id = r.crew_id);
    end if;
    if v_entry is not null and v_entry is distinct from r.timesheet_entry_id then
      -- Never overwrite a line the person typed themself.
      raise exception 'ATT_TS_MANUAL_ENTRY: the timesheet already has a typed line for % on that project', to_char(r.work_date, 'YYYY-MM-DD')
        using errcode = '23514', detail = jsonb_build_object('date', to_char(r.work_date, 'YYYY-MM-DD'))::text;
    end if;
    if v_entry is null then
      insert into public.timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours, notes, work_order_id, discipline_id)
      values (v_org, v_sheet, r.project_id, r.work_date, r.hours + coalesce(r.overtime_hours, 0), 'From attendance',
              r.work_order_id, (select c.discipline_id from public.crews c where c.id = r.crew_id))
      returning id into v_entry;
      update public.attendance_days set timesheet_entry_id = v_entry where id = r.id;
    else
      update public.timesheet_entries
         set hours = r.hours + coalesce(r.overtime_hours, 0), work_order_id = r.work_order_id
       where id = v_entry;
    end if;
    v_entry := null;
  end loop;

  -- FR-CRW-014: the sheet goes for approval. The approver population and SoD are transition_timesheet's plus the
  -- recorder rule below.
  update public.timesheets set status = 'Submitted', submitted_at = now() where id = v_sheet;
  perform public.log_audit('attendance.generate_timesheet', v_org, v_uid, v_sheet,
            jsonb_build_object('worker_id', p_worker_id, 'week_start', p_week_start, 'days', v_present));
  return jsonb_build_object('mode', 'timesheet', 'timesheet_id', v_sheet, 'changed', true);
end $function$;

-- drops: attendance_record(uuid,date,text,jsonb) | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.attendance_record(p_work_order_id uuid, p_work_date date, p_source text, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.auth_org_id();
  v_backdate int;
  v_tolerance numeric;
  v_earliest date;
  v_today date;
  r record;
  v_crew uuid;
  v_follow uuid;
  v_eff uuid;
  v_fol uuid;
  v_profile uuid;
  v_status text;
  v_hours numeric;
  v_ot numeric;
  v_reason text;
  v_cur public.attendance_days;
  v_tick numeric;
  v_phone numeric;
  v_n int := 0;
  v_ok boolean;
  v_has_area boolean;
begin
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_source is null or p_source not in ('phone_check_in', 'roster_tick', 'manual_correction') then
    raise exception 'ATT_SOURCE: unknown attendance source' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 200 then
    raise exception 'ATT_ROWS: name between 1 and 200 people' using errcode = '22023';
  end if;
  if not exists (select 1 from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org) then
    raise exception 'work order not found' using errcode = 'P0002';   -- SECURITY: another org's id reads as absent
  end if;
  select exists (select 1 from public.work_orders w
                  where w.id = p_work_order_id and w.org_id = v_org and w.area_lat is not null) into v_has_area;
  -- A check-in on a work order with an area goes through the phone check-in: phone_check_in and phone_check_in_decide
  -- mark the transaction that produced the check-in row, and attendance_record accepts that source only inside it (1465).
  if p_source = 'phone_check_in' and v_has_area
     and coalesce(current_setting('pmo.phone_check_in', true), '') = '' then
    raise exception 'PCI_PATH: clock-in on a work order with an area goes through the phone check-in'
      using errcode = '42501';
  end if;
  -- AC-CRW-013 / FR-CRW-013: not in the future, not before the organisation's back-date limit.
  select o.attendance_backdate_days, o.attendance_conflict_tolerance_hours into v_backdate, v_tolerance
    from public.organizations o where o.id = v_org;
  v_today := public.equipment_org_today(v_org);
  v_earliest := v_today - v_backdate;
  if p_work_date is null or p_work_date > v_today then
    raise exception 'ATT_DATE_FUTURE: attendance cannot be recorded for a future date' using errcode = '23514';
  end if;
  if p_work_date < v_earliest then
    raise exception 'ATT_DATE_WINDOW: the earliest date open for attendance is %', to_char(v_earliest, 'YYYY-MM-DD')
      using errcode = '23514', detail = jsonb_build_object('date', to_char(v_earliest, 'YYYY-MM-DD'))::text;
  end if;

  for r in select * from jsonb_to_recordset(p_rows)
             as x(worker_id uuid, status text, hours numeric, overtime_hours numeric, reason text, followed_crew_id uuid) loop
    -- OD-CRW-3: the person must be in a crew rostered on this work order that day.
    -- #2704: the crew is the worker's effective crew that day (the host crew while on loan; else the placement).
    v_follow := null;
    if r.followed_crew_id is not null then
      -- 1769: the person followed another crew for the day, with no loan arranged. Recorded by the receiving crew's
      -- recorder (attendance_can_record below, on the followed crew).
      -- A phone check-in may name a followed crew only when a supervisor approves the person's request (phone_check_in_decide
      -- marks the transaction); a person never records their own follow.
      if p_source = 'phone_check_in' and (coalesce(current_setting('pmo.phone_check_in', true), '') = ''
         or exists (select 1 from public.people w where w.id = r.worker_id and w.profile_id = v_uid)) then
        raise exception 'ATT_FOLLOW_SOURCE: a phone check-in names a followed crew only when a supervisor approves it' using errcode = '23514';
      end if;
      if not exists (select 1 from public.people w where w.id = r.worker_id and w.org_id = v_org) then
        raise exception 'ATT_NOT_ROSTERED: this person is not in a crew rostered on this work order that day'
          using errcode = '23514';
      end if;
      v_eff := public.worker_effective_crew(r.worker_id, p_work_date);
      v_fol := public.worker_followed_crew(r.worker_id, p_work_date);
      if v_eff is null then
        raise exception 'ATT_FOLLOW_UNPLACED: this person is not placed in any crew that day' using errcode = '23514';
      end if;
      if exists (select 1 from public.crew_loans l
                  where l.worker_id = r.worker_id and p_work_date between l.valid_from and l.valid_to
                    and l.host_crew_id <> r.followed_crew_id
                    and exists (select 1 from public.work_order_crews hr   -- 1630: a loan counts only on a day the host crew is on a work order
                                 where hr.crew_id = l.host_crew_id
                                   and p_work_date between hr.valid_from and coalesce(hr.valid_to, 'infinity'::date))) then
        raise exception 'ATT_FOLLOW_LOAN: this person is on loan to another crew that day; change the loan instead'
          using errcode = '23514';
      end if;
      if not exists (select 1 from public.crew_loans l
                      where l.worker_id = r.worker_id and p_work_date between l.valid_from and l.valid_to
                        and l.host_crew_id = r.followed_crew_id
                        and exists (select 1 from public.work_order_crews hr   -- 1630: a loan counts only on a day the host crew is on a work order
                                     where hr.crew_id = l.host_crew_id
                                       and p_work_date between hr.valid_from and coalesce(hr.valid_to, 'infinity'::date))) then
        -- no loan to that crew: this is a real follow. It must name a crew other than where the person is, unless the
        -- same follow is already recorded for the day (a repeat, or the same crew on another work order).
        if v_eff = r.followed_crew_id and v_fol is distinct from r.followed_crew_id then
          raise exception 'ATT_FOLLOW_CREW: this person is already in that crew that day' using errcode = '23514';
        end if;
        if v_fol is not null and v_fol <> r.followed_crew_id then
          raise exception 'ATT_FOLLOW_CREW: this person already followed another crew that day' using errcode = '23514';
        end if;
        if not exists (select 1 from public.work_order_crews ro
                         join public.crews c on c.id = ro.crew_id and c.org_id = v_org and c.archived_at is null
                        where ro.work_order_id = p_work_order_id and ro.crew_id = r.followed_crew_id
                          and p_work_date between ro.valid_from and coalesce(ro.valid_to, 'infinity'::date)) then
          raise exception 'ATT_FOLLOW_CREW: that crew is not rostered on this work order that day' using errcode = '23514';
        end if;
        -- A follow does not stand beside a day already recorded for the person on another work order; a crew manager may
        -- (they settle the two records).
        if not public.crew_can_manage() and exists (
             select 1 from public.attendance_days a
              where a.worker_id = r.worker_id and a.work_date = p_work_date and a.work_order_id <> p_work_order_id
                and a.status = 'present' and a.followed_crew_id is distinct from r.followed_crew_id) then
          raise exception 'ATT_FOLLOW_RECORDED: this person is already recorded present on another work order that day' using errcode = '23514';
        end if;
        v_follow := r.followed_crew_id;
      end if;
    end if;
    select ro.crew_id, w.profile_id into v_crew, v_profile
      from public.people w
      join public.work_order_crews ro on ro.work_order_id = p_work_order_id
                                     and ro.crew_id = coalesce(v_follow, public.worker_effective_crew(w.id, p_work_date))
     where w.id = r.worker_id and w.org_id = v_org
       and p_work_date between ro.valid_from and coalesce(ro.valid_to, 'infinity'::date);
    if v_crew is null and p_source = 'phone_check_in' then
      -- 1551: a crew's Foreman is rostered through the crew he leads, not as a member of it. His own phone check-in, and the
      -- supervisor's decision on it, record him against that crew (the one the check-in named; else the first he leads there).
      select ro.crew_id, w.profile_id into v_crew, v_profile
        from public.people w
        join public.crews c on c.field_controller_id = w.profile_id and c.org_id = v_org
        join public.work_order_crews ro on ro.work_order_id = p_work_order_id and ro.crew_id = c.id
       where w.id = r.worker_id and w.org_id = v_org
         and p_work_date between ro.valid_from and coalesce(ro.valid_to, 'infinity'::date)
         and (coalesce(current_setting('pmo.phone_check_in_crew', true), '') = ''
              or c.id::text = current_setting('pmo.phone_check_in_crew', true))      -- mut:foreman_crew
       order by c.id limit 1;
    end if;
    if v_crew is null then
      raise exception 'ATT_NOT_ROSTERED: this person is not in a crew rostered on this work order that day'
        using errcode = '23514';
    end if;
    -- Authority: a phone check-in is the person's own; the other methods are the crew's recorder's.
    if p_source = 'phone_check_in' then
      -- On a work order with an area the worker's own check-in records today only: the phone check-in never back-dates (1465).
      if v_has_area and v_profile = v_uid and p_work_date <> v_today then
        raise exception 'PCI_TODAY: a phone check-in records today only' using errcode = '42501';
      end if;
      if v_profile is distinct from v_uid then
        -- #2705 allowance, carried here because 1248 re-creates attendance_record after 1212: a supervisor approving an
        -- off-area phone check-in may record it. Without public.phone_check_ins another person's check-in is refused.
        if to_regclass('public.phone_check_ins') is null then
          raise exception 'not authorized' using errcode = '42501';
        end if;
        execute 'select exists (select 1 from public.phone_check_ins q where q.status = ''approving'' and q.decided_by = $1 and q.worker_id = $2 and q.work_order_id = $3 and q.work_date = $4 and q.org_id = $5 and ($6::uuid is null or q.crew_id = $6))'
          into v_ok using v_uid, r.worker_id, p_work_order_id, p_work_date, v_org, v_follow;
        if not v_ok then
          raise exception 'not authorized' using errcode = '42501';
        end if;
      end if;
    elsif not (public.attendance_can_record(v_crew)
               or exists (select 1 from public.people pm where pm.id = r.worker_id and pm.org_id = v_org and pm.manager_id = v_uid)) then  -- mut:manager_may_record
      raise exception 'not authorized' using errcode = '42501';
    end if;

    v_status := r.status;
    v_reason := nullif(btrim(r.reason), '');
    if v_status is null or v_status not in ('present', 'absent', 'leave', 'off_rotation') then
      raise exception 'ATT_STATUS: unknown attendance status' using errcode = '22023';
    end if;
    -- AC-CRW-006 / FR-CRW-010: a person off rotation is present only with a reason.
    if v_status = 'present' and v_reason is null and public.worker_off_rotation(r.worker_id, p_work_date) then
      raise exception 'ATT_OFF_ROTATION: this person is off rotation that day; give a reason to mark them present'
        using errcode = '23514';
    end if;
    if v_status = 'present' then
      if p_source = 'phone_check_in' then
        -- 3090: a phone clock-in proves presence only. Any hours sent with it are not read: the day is present with 0 hours
        -- until the roster tick or an office correction sets them (attendance_hours_not_set).
        v_hours := 0; v_ot := null;
      else
        if r.hours is null then
          raise exception 'ATT_HOURS: a present person needs hours' using errcode = '22023';
        end if;
        v_hours := r.hours; v_ot := r.overtime_hours;
      end if;
    else
      v_hours := null; v_ot := null;
    end if;

    -- Serialize entry with week generation and approval, including first-time days.
    perform pg_advisory_xact_lock(hashtextextended('att-week:' || r.worker_id::text || ':' ||
      date_trunc('week', p_work_date::timestamp)::date::text, 0));
    if p_source = 'phone_check_in' then
      -- 3090: a phone clock-in writes no phone hours, so the guard on the table (2967) cannot see it by its hours. The check is made here,
      -- under the same per-day lock the report takes: a day that carries an absence report takes no clock-in, whoever writes it.
      perform pg_advisory_xact_lock(hashtextextended('att-day:' || r.worker_id::text || ':' || p_work_date::text, 0));
      if exists (select 1 from public.absence_reports ab where ab.person_id = r.worker_id and ab.work_date = p_work_date) then
        if v_profile is not distinct from v_uid then
          raise exception 'PCI_REPORTED_ABSENT: this person reported not coming in that day, so their check-in is not recorded'
            using errcode = '23514';
        end if;
        raise exception 'ATT_REPORTED_ABSENT: this person reported not coming in that day, so their check-in cannot be approved'
          using errcode = '23514';
      end if;
    end if;
    select * into v_cur from public.attendance_days a
     where a.worker_id = r.worker_id and a.work_order_id = p_work_order_id and a.work_date = p_work_date
     for update;
    if v_cur.id is null then
      if exists (select 1 from public.attendance_days a
                  where a.worker_id = r.worker_id
                    and a.work_date between date_trunc('week', p_work_date::timestamp)::date
                                        and date_trunc('week', p_work_date::timestamp)::date + 6
                    and (a.submitted_at is not null or a.locked_at is not null))
         or (v_profile is not null and exists (
              select 1 from public.timesheets t where t.user_id = v_profile and t.org_id = v_org
                and t.week_start_date = date_trunc('week', p_work_date::timestamp)::date and t.status <> 'Draft')) then
        raise exception 'ATT_SUBMITTED: this week is submitted; return it through the timesheet correction path to change it'
          using errcode = '55000';
      end if;
      insert into public.attendance_days (org_id, worker_id, work_order_id, project_id, crew_id, followed_crew_id, work_date, status,
                                          hours, overtime_hours, reason, source, tick_hours, phone_hours,
                                          recorded_by, recorded_by_ids)
      values (v_org, r.worker_id, p_work_order_id, (select project_id from public.work_orders where id = p_work_order_id),
              v_crew, v_follow, p_work_date, v_status, v_hours, v_ot, v_reason, p_source,
              case when p_source = 'roster_tick' then coalesce(v_hours, 0) end,
              null,   -- 3090: a phone clock-in sets no hours of its own
              v_uid, array[v_uid]);
    else
      if v_cur.locked_at is not null then
        raise exception 'ATT_LOCKED: approved attendance cannot be changed; correct it through the timesheet correction path'
          using errcode = '55000';
      end if;
      -- FR-CRW-017: once the week is submitted, change goes through the correction path, never a silent edit.
      if v_cur.submitted_at is not null or exists (
           select 1 from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id
            where e.id = v_cur.timesheet_entry_id and t.status <> 'Draft') then
        raise exception 'ATT_SUBMITTED: this week is submitted; return it through the timesheet correction path to change it'
          using errcode = '55000';
      end if;
      if p_source = 'phone_check_in' then
        -- 3090: a clock-in on a day that already has a record adds only the phone record (the check-in row). The day's hours, status
        -- and source stay as they are and no review flag is set. A day that is not present is a real disagreement: it is flagged.
        update public.attendance_days
           set needs_review = needs_review or v_cur.status <> 'present',
               recorded_by_ids = case when v_uid = any(recorded_by_ids) then recorded_by_ids else recorded_by_ids || v_uid end
         where id = v_cur.id;
      elsif p_source = 'roster_tick' and v_cur.status = 'present'
            and public.attendance_hours_not_set(v_cur.source, v_cur.hours, v_cur.tick_hours, v_cur.phone_hours) then
        -- 3090: the tick on a clocked-in day whose hours are not set yet gives the hours, overtime, status and source.
        if v_status = 'present' then
          update public.attendance_days
             set status = v_status, hours = v_hours, overtime_hours = v_ot, reason = v_reason, source = p_source,
                 crew_id = v_crew, followed_crew_id = coalesce(v_follow, followed_crew_id), tick_hours = coalesce(v_hours, 0),
                 needs_review = false, recorded_by = v_uid, recorded_at = now(),
                 recorded_by_ids = case when v_uid = any(recorded_by_ids) then recorded_by_ids else recorded_by_ids || v_uid end
           where id = v_cur.id;
        else
          -- A tick that says not present on a clocked-in day is a real disagreement: the present record stays, flagged.
          update public.attendance_days
             set needs_review = true,
                 recorded_by_ids = case when v_uid = any(recorded_by_ids) then recorded_by_ids else recorded_by_ids || v_uid end
           where id = v_cur.id;
        end if;
      elsif p_source = 'manual_correction' or p_source = v_cur.source
         or (v_cur.source = 'manual_correction') then
        -- Same method again, or an office correction: the new values stand and any conflict is settled.
        v_tick := case when p_source = 'roster_tick' then coalesce(v_hours, 0) else v_cur.tick_hours end;
        v_phone := case when p_source = 'phone_check_in' then coalesce(v_hours, 0) else v_cur.phone_hours end;
        update public.attendance_days
           set status = v_status, hours = v_hours, overtime_hours = v_ot, reason = v_reason, source = p_source,
               crew_id = v_crew, followed_crew_id = coalesce(v_follow, followed_crew_id), tick_hours = v_tick, phone_hours = v_phone,
               needs_review = case when p_source = 'manual_correction' then false
                                   else v_tick is not null and v_phone is not null and abs(v_tick - v_phone) > v_tolerance end,
               recorded_by = v_uid, recorded_at = now(),
               recorded_by_ids = case when v_uid = any(recorded_by_ids) then recorded_by_ids else recorded_by_ids || v_uid end
         where id = v_cur.id;
      else
        -- AC-CRW-008 / OQ-CRW-2: the other method on the same day. Neither wins: keep one record, keep both hours,
        -- and flag it when they differ by more than the organisation's tolerance.
        v_tick := case when p_source = 'roster_tick' then coalesce(v_hours, 0) else v_cur.tick_hours end;
        v_phone := case when p_source = 'phone_check_in' then coalesce(v_hours, 0) else v_cur.phone_hours end;
        update public.attendance_days
           set tick_hours = v_tick, phone_hours = v_phone,
               needs_review = v_tick is not null and v_phone is not null and abs(v_tick - v_phone) > v_tolerance,
               recorded_by = v_uid, recorded_at = now(),
               recorded_by_ids = case when v_uid = any(recorded_by_ids) then recorded_by_ids else recorded_by_ids || v_uid end
         where id = v_cur.id;
      end if;
    end if;
    v_n := v_n + 1;
    v_cur := null;
  end loop;

  perform public.log_audit('attendance.record', v_org, v_uid, p_work_order_id,
            jsonb_build_object('work_date', p_work_date, 'source', p_source, 'rows', p_rows));
  return v_n;
end $function$;

-- drops: attendance_second_record(uuid,date,jsonb) | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.attendance_second_record(p_work_order_id uuid, p_work_date date, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.auth_org_id();
  v_backdate int;
  v_today date;
  v_week date;
  v_profile uuid;
  v_day public.attendance_days;
  v_cur public.attendance_second_records;
  v_status text; v_hours numeric; v_ot numeric;
  v_n int := 0;
  r record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not public.attendance_second_record_may_enter() then
    raise exception 'ATT_SECOND_ROLE: your role does not enter second records' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 200 then
    raise exception 'ATT_ROWS: name between 1 and 200 people' using errcode = '22023';
  end if;
  if not exists (select 1 from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org) then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
  select o.attendance_backdate_days into v_backdate from public.organizations o where o.id = v_org;
  v_today := public.equipment_org_today(v_org);
  if p_work_date is null or p_work_date > v_today then
    raise exception 'ATT_DATE_FUTURE: attendance cannot be recorded for a future date' using errcode = '23514';
  end if;
  if p_work_date < v_today - v_backdate then
    raise exception 'ATT_DATE_WINDOW: the earliest date open for attendance is %', to_char(v_today - v_backdate, 'YYYY-MM-DD')
      using errcode = '23514', detail = jsonb_build_object('date', to_char(v_today - v_backdate, 'YYYY-MM-DD'))::text;
  end if;
  v_week := date_trunc('week', p_work_date::timestamp)::date;

  for r in select * from jsonb_to_recordset(p_rows)
             as x(worker_id uuid, status text, hours numeric, overtime_hours numeric, note text) loop
    -- The person must be in a crew rostered on this work order that day (the crew they are in that day, host crew on loan).
    select w.profile_id into v_profile
      from public.people w
      join public.work_order_crews ro on ro.work_order_id = p_work_order_id
                                     and ro.crew_id = public.worker_effective_crew(w.id, p_work_date)
     where w.id = r.worker_id and w.org_id = v_org
       and p_work_date between ro.valid_from and coalesce(ro.valid_to, 'infinity'::date);
    if not found then
      raise exception 'ATT_NOT_ROSTERED: this person is not in a crew rostered on this work order that day' using errcode = '23514';
    end if;
    -- Nobody enters a second record for their own working day (1932).
    if v_profile = v_uid then                                                                                -- mut:enter_self
      raise exception 'ATT_SECOND_SELF: this is your own working day; a second record comes from someone else' using errcode = '42501';
    end if;
    v_status := r.status;
    if v_status is null or v_status not in ('present', 'absent') then
      raise exception 'ATT_STATUS: unknown attendance status' using errcode = '22023';
    end if;
    if v_status = 'present' then
      if r.hours is null or r.hours not between 0 and 24 or coalesce(r.overtime_hours, 0) not between 0 and 24 then
        raise exception 'ATT_HOURS: a present person needs hours' using errcode = '22023';
      end if;
      v_hours := r.hours; v_ot := r.overtime_hours;
    else
      v_hours := null; v_ot := null;
    end if;

    perform pg_advisory_xact_lock(hashtextextended('att-week:' || r.worker_id::text || ':' || v_week::text, 0));
    -- Same fence as the attendance itself: a submitted or approved week changes only through the correction path.
    if exists (select 1 from public.attendance_days a
                where a.worker_id = r.worker_id and a.work_date between v_week and v_week + 6
                  and (a.submitted_at is not null or a.locked_at is not null))
       or (v_profile is not null and exists (
            select 1 from public.timesheets t where t.user_id = v_profile and t.org_id = v_org
              and t.week_start_date = v_week and t.status <> 'Draft')) then
      raise exception 'ATT_SUBMITTED: this week is submitted; return it through the timesheet correction path to change it'
        using errcode = '55000';
    end if;
    -- Nobody gives a second opinion on a day they recorded themselves.
    select * into v_day from public.attendance_days a
     where a.worker_id = r.worker_id and a.work_order_id = p_work_order_id and a.work_date = p_work_date;
    if v_day.id is not null and v_uid = any (v_day.recorded_by_ids) then
      raise exception 'ATT_SECOND_SAME_PERSON: you recorded this day; a second record comes from someone else' using errcode = '42501';
    end if;
    select * into v_cur from public.attendance_second_records s
     where s.worker_id = r.worker_id and s.work_order_id = p_work_order_id and s.work_date = p_work_date for update;
    if v_cur.id is null then
      insert into public.attendance_second_records (org_id, worker_id, work_order_id, work_date, status, hours, overtime_hours, note, recorded_by_ids)
      values (v_org, r.worker_id, p_work_order_id, p_work_date, v_status, v_hours, v_ot, nullif(btrim(r.note), ''), array[v_uid]);
    else
      if v_cur.decided_at is not null then
        raise exception 'ATT_DECIDED: this day is already decided' using errcode = '55000';
      end if;
      update public.attendance_second_records
         set status = v_status, hours = v_hours, overtime_hours = v_ot, note = nullif(btrim(r.note), ''), recorded_at = now(),
             recorded_by_ids = case when v_uid = any (recorded_by_ids) then recorded_by_ids else recorded_by_ids || v_uid end
       where id = v_cur.id;
    end if;
    v_n := v_n + 1;
    v_cur := null; v_day := null;
  end loop;
  perform public.log_audit('attendance.second_record', v_org, v_uid, p_work_order_id,
            jsonb_build_object('work_date', p_work_date, 'rows', p_rows));
  return v_n;
end $function$;

-- drops: guard_attendance_day() | "v_other, v_other_wo using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.guard_attendance_day()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_lock_cols text[] := array['locked_at', 'approved_by', 'approved_at', 'timesheet_entry_id'];
  v_other numeric;
  v_other_wo text;
begin
  if tg_op = 'DELETE' then
    if old.locked_at is not null then
      raise exception 'ATT_LOCKED: approved attendance cannot be changed; correct it through the timesheet correction path'
        using errcode = '55000';
    end if;
    return old;
  end if;
  -- AC-CRW-011 / FR-CRW-017: locked attendance is immutable. The one exception is the approval trigger re-opening it
  -- (a nested trigger changing nothing but the lock columns), which is the correction path.
  if tg_op = 'UPDATE' and old.locked_at is not null then
    if not (pg_trigger_depth() > 1 and new.locked_at is null
            and (to_jsonb(new) - v_lock_cols) = (to_jsonb(old) - v_lock_cols)) then
      raise exception 'ATT_LOCKED: approved attendance cannot be changed; correct it through the timesheet correction path'
        using errcode = '55000';
    end if;
    return new;
  end if;

  select w.project_id into new.project_id from public.work_orders w
   where w.id = new.work_order_id and w.org_id = new.org_id;
  if new.project_id is null then
    raise exception 'ATT_REF: the work order is not in this organisation' using errcode = '23514';
  end if;
  if not exists (select 1 from public.people w where w.id = new.worker_id and w.org_id = new.org_id) then
    raise exception 'ATT_REF: the person is not in this organisation' using errcode = '23514';
  end if;

  -- AC-CRW-007 / FR-CRW-012: at most 24 hours a day per person across work orders. Serialised per person-day.
  if new.status = 'present' then
    perform pg_advisory_xact_lock(hashtextextended('att-day:' || new.worker_id::text || ':' || new.work_date::text, 0));
    select coalesce(sum(a.hours + coalesce(a.overtime_hours, 0)), 0),
           string_agg(coalesce(w.wo_number, w.title), ', ' order by w.title)
      into v_other, v_other_wo
      from public.attendance_days a join public.work_orders w on w.id = a.work_order_id
     where a.worker_id = new.worker_id and a.work_date = new.work_date and a.status = 'present' and a.id <> new.id;
    if v_other + new.hours + coalesce(new.overtime_hours, 0) > 24 then
      raise exception 'ATT_DAY_CEILING: this person already has % hours on % that day; a day holds at most 24',
        v_other, v_other_wo using errcode = '23514', detail = jsonb_build_object('hours', v_other::text, 'workOrder', coalesce(v_other_wo, ''))::text;
    end if;
  end if;
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
  end if;
  return new;
end $function$;

-- drops: guard_attendance_day_undecided() | "to_char(new.work_date, 'YYYY-MM-DD') using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.guard_attendance_day_undecided()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if (old.timesheet_entry_id is null and new.timesheet_entry_id is not null)
     or (old.submitted_at is null and new.submitted_at is not null)
     or (old.approved_at is null and new.approved_at is not null)
     or (old.locked_at is null and new.locked_at is not null) then
    if public.attendance_day_undecided(new.worker_id, new.work_order_id, new.work_date) then
      raise exception 'ATT_UNDECIDED: the site report and the second record disagree on %; decide which hours stand first',
        to_char(new.work_date, 'YYYY-MM-DD') using errcode = '23514', detail = jsonb_build_object('date', to_char(new.work_date, 'YYYY-MM-DD'))::text;
    end if;
  end if;
  return new;
end $function$;

-- drops: guard_crew_loan() | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.guard_crew_loan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row public.crew_loans;
  o_from date; o_to date; n_from date; n_to date;
  v_locked date;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  if tg_op <> 'DELETE' then
    if tg_op = 'INSERT' then
      -- FR-LOAN-002: both crews are live crews of this organisation; the home crew holds the worker for the whole
      -- period (checked at creation only; a later placement edit does not re-check it).
      if not exists (select 1 from public.crews c where c.id = new.home_crew_id and c.org_id = new.org_id and c.archived_at is null)
         or not exists (select 1 from public.crews c where c.id = new.host_crew_id and c.org_id = new.org_id and c.archived_at is null) then
        raise exception 'LOAN_CREW: both crews must be live crews of this organisation' using errcode = '23514';
      end if;
      if not exists (select 1 from public.people w where w.id = new.worker_id and w.org_id = new.org_id) then
        raise exception 'LOAN_CREW: the person is not in this organisation' using errcode = '23514';
      end if;
      if not exists (select 1 from public.crew_members m
                      where m.worker_id = new.worker_id and m.crew_id = new.home_crew_id
                        and m.valid_from <= new.valid_from and coalesce(m.valid_to, 'infinity'::date) >= new.valid_to) then
        raise exception 'LOAN_HOME: the person must be placed in the home crew for the whole loan period' using errcode = '23514';
      end if;
    end if;
  end if;
  -- FR-LOAN-007: approved, locked or submitted hours never move. Refuse a change to any day whose crew would change.
  if tg_op <> 'INSERT' then o_from := old.valid_from; o_to := old.valid_to; end if;
  if tg_op <> 'DELETE' then n_from := new.valid_from; n_to := new.valid_to; end if;
  select min(a.work_date) into v_locked
    from public.attendance_days a
   where a.worker_id = v_row.worker_id
     and (a.approved_at is not null or a.locked_at is not null or a.submitted_at is not null)
     and coalesce(a.work_date between n_from and n_to, false) is distinct from coalesce(a.work_date between o_from and o_to, false);
  if v_locked is not null then
    raise exception 'LOAN_HOURS_LOCKED: hours on % are already submitted or approved and cannot move', to_char(v_locked, 'YYYY-MM-DD')
      using errcode = '23514', detail = jsonb_build_object('date', to_char(v_locked, 'YYYY-MM-DD'))::text;
  end if;
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    perform public.log_audit('crew_loans.correct', new.org_id, auth.uid(), new.id,
              jsonb_build_object('before', to_jsonb(old) - 'org_id', 'after', to_jsonb(new) - 'org_id'));
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $function$;

-- drops: record_headcount_day(uuid,uuid,date,uuid,integer) | "raise exception 'HC_DATE_OLD: the earliest date open for a head count is %', to_char(v_earliest, 'YYYY-MM-DD') using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.record_headcount_day(p_work_order_id uuid, p_crew_id uuid, p_work_date date, p_class_id uuid, p_count integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.auth_org_id();
  v_backdate int;
  v_earliest date;
  v_today date;
  v_cur public.headcount_days;
  v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org)
     or not exists (select 1 from public.crews c where c.id = p_crew_id and c.org_id = v_org) then
    raise exception 'work order or crew not found' using errcode = 'P0002';   -- another organisation's id reads as absent
  end if;
  if not (public.attendance_can_record(p_crew_id) or public.actor_holds_job_role('project_administrator')) then  -- mut:rr_admin_headcount
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_count is null or p_count not between 1 and 500 then
    raise exception 'HC_COUNT: a head count is a whole number from 1 to 500' using errcode = '22023';
  end if;
  if not exists (select 1 from public.labour_cost_classes k where k.id = p_class_id and k.org_id = v_org and k.archived_at is null) then
    raise exception 'HC_CLASS: choose a labour class that is not archived' using errcode = '22023';
  end if;
  select o.attendance_backdate_days into v_backdate from public.organizations o where o.id = v_org;
  v_today := public.equipment_org_today(v_org);
  v_earliest := v_today - v_backdate;
  if p_work_date is null or p_work_date > v_today then
    raise exception 'HC_DATE_FUTURE: a head count cannot be recorded for a future date' using errcode = '23514';
  end if;
  if p_work_date < v_earliest then
    raise exception 'HC_DATE_OLD: the earliest date open for a head count is %', to_char(v_earliest, 'YYYY-MM-DD') using errcode = '23514', detail = jsonb_build_object('date', to_char(v_earliest, 'YYYY-MM-DD'))::text;
  end if;
  if not exists (select 1 from public.work_order_crews r
                  where r.work_order_id = p_work_order_id and r.crew_id = p_crew_id and r.org_id = v_org
                    and p_work_date between r.valid_from and coalesce(r.valid_to, 'infinity'::date)) then
    raise exception 'HC_CREW_NOT_ROSTERED: that crew is not on this work order on that date' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hc:' || p_work_order_id::text || p_crew_id::text || p_work_date::text || p_class_id::text, 0));
  select * into v_cur from public.headcount_days h
   where h.work_order_id = p_work_order_id and h.crew_id = p_crew_id and h.work_date = p_work_date and h.class_id = p_class_id;
  if found and v_cur.approved_at is not null then
    raise exception 'HC_LOCKED: this head count is approved and final' using errcode = '23514';
  end if;
  if found then
    update public.headcount_days h
       set head_count = p_count, recorded_at = now(),
           recorded_by_ids = case when v_uid = any(h.recorded_by_ids) then h.recorded_by_ids else h.recorded_by_ids || v_uid end
     where h.id = v_cur.id returning h.id into v_id;
  else
    insert into public.headcount_days (org_id, work_order_id, crew_id, class_id, work_date, head_count, recorded_by_ids)
    values (v_org, p_work_order_id, p_crew_id, p_class_id, p_work_date, p_count, array[v_uid])
    returning id into v_id;
  end if;
  perform public.log_audit('headcount_day.record', v_org, v_uid, v_id,
            jsonb_build_object('work_order_id', p_work_order_id, 'crew_id', p_crew_id, 'class_id', p_class_id,
                               'work_date', p_work_date, 'head_count', p_count));
  return v_id;
end $function$;

-- drops: guard_procurement_purchase_type() | "using errcode = '22023';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.guard_procurement_purchase_type()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare v_type public.purchase_types%rowtype; v_parent public.procurements%rowtype; v_parent_type public.purchase_types%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.purchase_type_id is distinct from old.purchase_type_id or new.rental_from is distinct from old.rental_from
       or new.rental_to is distinct from old.rental_to or new.extends_procurement_id is distinct from old.extends_procurement_id then
      raise exception 'PTYPE_FIXED: a purchase''s type, rental period and extension link are set when it is created' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.purchase_type_id is null and new.rental_from is null and new.extends_procurement_id is null then
    return new;                                     -- no type: exactly as before
  end if;
  if not public.purchase_types_enabled(new.org_id) then
    raise exception 'PTYPE_OFF: purchase types are not turned on' using errcode = '22023';
  end if;
  if new.purchase_type_id is not null then
    select * into v_type from public.purchase_types where id = new.purchase_type_id and org_id = new.org_id;
    if not found or not v_type.active then
      raise exception 'PTYPE_UNAVAILABLE: type not available' using errcode = '23503';
    end if;
  end if;
  if new.extends_procurement_id is not null then   -- the rental to extend must exist and be live before anything about the new period is judged
    select * into v_parent from public.procurements where id = new.extends_procurement_id and org_id = new.org_id;
    if not found then raise exception 'PTYPE_EXT_NOT_FOUND: the rental to extend is not available' using errcode = '23503'; end if;
    select * into v_parent_type from public.purchase_types where id = v_parent.purchase_type_id and org_id = new.org_id;
    if not found or not v_parent_type.is_rental or v_parent.rental_to is null
       or v_parent.status in ('Cancelled','Rejected') then
      raise exception 'PTYPE_EXT_NOT_LIVE_RENTAL: only a live rental can be extended' using errcode = '22023';
    end if;
  end if;
  -- The rental period belongs to a type that is flagged rental, and a rental type needs one. The flag decides, never the name.
  if coalesce(v_type.is_rental, false) and new.rental_from is null then
    raise exception 'PTYPE_PERIOD_REQUIRED: a rental purchase needs a rental period' using errcode = '22023';
  end if;
  if not coalesce(v_type.is_rental, false) and new.rental_from is not null then
    raise exception 'PTYPE_PERIOD_NOT_ALLOWED: only a rental purchase carries a rental period' using errcode = '22023';
  end if;
  if new.extends_procurement_id is not null then
    if new.purchase_type_id is distinct from v_parent.purchase_type_id then
      raise exception 'PTYPE_EXT_SAME_TYPE: an extension keeps the type of the rental it extends' using errcode = '22023';
    end if;
    if new.rental_from <= v_parent.rental_to then
      raise exception 'PTYPE_EXT_ORDER: the extension must start after % (the end of the rental it extends)', v_parent.rental_to
        using errcode = '22023', detail = jsonb_build_object('date', to_char(v_parent.rental_to, 'YYYY-MM-DD'))::text;
    end if;
    if exists (select 1 from public.procurements s
                where s.extends_procurement_id = v_parent.id and s.id <> new.id and s.status not in ('Cancelled','Rejected')
                  and s.rental_from <= new.rental_to and s.rental_to >= new.rental_from) then
      raise exception 'PTYPE_EXT_OVERLAP: another extension of this rental already covers part of that period' using errcode = '22023';
    end if;
  end if;
  return new;
end $function$;

-- drops: enforce_claim_line_cap() | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
-- drops: enforce_claim_line_cap() | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.enforce_claim_line_cap()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_wo uuid; v_mode text; v_ceiling numeric; v_basis text; v_head numeric; v_unit text; v_project uuid; v_claimed numeric;
begin
  select c.work_order_id, c.project_id into v_wo, v_project from public.progress_claims c where c.id = new.claim_id;
  select o.claim_quantity_over_cap into v_mode from public.organizations o where o.id = new.org_id;
  if v_mode is distinct from 'block' then return new; end if;
  select b.unit into v_unit from public.boq_items b where b.id = new.boq_item_id and b.earning_basis <> 'lump_sum';
  if not found then return new; end if;                                  -- a lump-sum line is a fraction of one lot
  if v_wo is null then                                                   -- 3111: the contract quantity is the ceiling   -- mut:project_claim_cap
    perform 1 from public.projects p where p.id = v_project for update;   -- create_progress_claim already holds this lock
    select b.quantity into v_ceiling from public.boq_items b where b.id = new.boq_item_id;
    v_claimed := public.project_line_claimed_quantity(new.boq_item_id, new.claim_id);
    if round(new.quantity * 1000) > round(greatest(v_ceiling - v_claimed, 0) * 1000) then
      raise exception 'CLM_OVER_CONTRACT: only % % still claimable on this contract line (contract %, already claimed %); lower the quantity',
        trim_scale(greatest(v_ceiling - v_claimed, 0)), v_unit, trim_scale(v_ceiling), trim_scale(v_claimed)
        using errcode = '23514', detail = jsonb_build_object('headroom', trim_scale(greatest(v_ceiling - v_claimed, 0))::text)::text;
    end if;
    return new;
  end if;
  perform public.lock_work_order_billing(v_wo);
  select h.ceiling, h.basis, h.headroom into v_ceiling, v_basis, v_head
    from public.work_order_line_headroom(v_wo, new.boq_item_id, new.claim_id) h;
  if not found then return new; end if;
  if round(new.quantity * 1000) > round(v_head * 1000) then
    raise exception 'CLM_OVER_CAP: only % % still claimable on this work-order line (% %, already claimed %); lower the quantity or confirm the next acceptance',
      trim_scale(v_head), v_unit, v_basis, trim_scale(v_ceiling),
      trim_scale(public.work_order_line_claimed_quantity(v_wo, new.boq_item_id, new.claim_id))
      using errcode = '23514', detail = jsonb_build_object('headroom', trim_scale(v_head)::text)::text;
  end if;
  return new;
end; $function$;

-- drops: guard_section_material_plan() | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
-- drops: guard_section_material_plan() | "if v_others + new.quantity > v_plan and not (public.is_active_member() and public.auth_role() = 'Admin' and exists (select 1 from public.owner_material_import_witness x where x.transaction_id=txid_current() and x.backend_pid=pg_backend_pid() and x.org_id=new.org_id and x.actor_id=auth.uid() and x.batch_id=new.import_batch_id)) then" | the same line, with the caller read once for the statement
CREATE OR REPLACE FUNCTION public.guard_section_material_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row public.work_order_section_material_plan := case when tg_op = 'DELETE' then old else new end;
  v_org uuid; v_status public.work_order_status; v_archived timestamptz;
  v_plan numeric; v_others numeric;
begin
  select w.org_id, w.status into v_org, v_status from public.work_orders w where w.id = v_row.work_order_id;
  if v_org is null or v_org is distinct from v_row.org_id then
    raise exception 'WOS_WO: the work order is not in your organisation' using errcode = '23514'; end if;
  if v_status = 'Cancelled' then
    raise exception 'WOS_CANCELLED: a cancelled work order''s plan is frozen' using errcode = '23514'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and (new.work_order_id is distinct from old.work_order_id or new.section_id is distinct from old.section_id
                           or new.item_id is distinct from old.item_id or new.org_id is distinct from old.org_id) then
    raise exception 'WOS_KEY: an allocation keeps its work order, section and item' using errcode = '23514'; end if;
  if v_status not in ('Draft', 'Issued') then
    raise exception 'WOS_STATUS: a closed work order takes no allocation changes' using errcode = '23514'; end if;
  select s.archived_at into v_archived from public.work_order_sections s where s.id = new.section_id;
  if v_archived is not null then
    raise exception 'WOS_SECTION_ARCHIVED: an archived section takes no allocation' using errcode = '23514'; end if;
  if not exists (select 1 from public.stock_items i where i.id = new.item_id and i.org_id = new.org_id
                  and (i.archived_at is null or tg_op = 'UPDATE')) then
    raise exception 'WOS_ITEM: the item is not a live stock item of this organisation' using errcode = '23514'; end if;
  -- Serialize allocations of one item on one work order before summing, so two writers cannot both fit.
  perform pg_advisory_xact_lock(hashtextextended('wos-alloc:' || new.work_order_id::text || ':' || new.item_id::text, 0));
  v_plan := public.mrq_plan_quantity(new.work_order_id, new.item_id);
  select coalesce(sum(a.quantity), 0) into v_others from public.work_order_section_material_plan a
   where a.work_order_id = new.work_order_id and a.item_id = new.item_id and a.id is distinct from new.id;
  if v_others + new.quantity > v_plan and not (public.is_active_member() and (select public.auth_role()) = 'Admin' and exists (select 1 from public.owner_material_import_witness x where x.transaction_id=txid_current() and x.backend_pid=pg_backend_pid() and x.org_id=new.org_id and x.actor_id=(select auth.uid()) and x.batch_id=new.import_batch_id)) then                                                               -- mut:alloc_cap
    raise exception 'WOS_ALLOCATION_CAP: the allocations would be % against a work-order plan of %', v_others + new.quantity, v_plan
      using errcode = '23514', detail = jsonb_build_object('total', (v_others + new.quantity)::text, 'plan', v_plan::text)::text;
  end if;
  if tg_op = 'INSERT' then new.created_by := auth.uid(); new.created_at := now(); end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $function$;

-- drops: guard_work_order_section() | "raise exception 'WOS_ARCHIVE_BLOCKED: %', v_blockers using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.guard_work_order_section()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row public.work_order_sections := case when tg_op = 'DELETE' then old else new end;
  v_org uuid; v_project uuid; v_status public.work_order_status;
  v_writer boolean := coalesce(public.auth_role() in ('Admin', 'Executive', 'Finance', 'Project Manager')
                               or public.actor_holds_job_role('planner'), false);                       -- mut:rr_planner_sections_guard
  v_blockers text;
  v_structure_changed boolean;
begin
  select w.org_id, w.project_id, w.status into v_org, v_project, v_status
    from public.work_orders w where w.id = v_row.work_order_id;
  if v_org is null or v_org is distinct from v_row.org_id then
    raise exception 'WOS_WO: the work order is not in your organisation' using errcode = '23514';
  end if;

  if tg_op = 'DELETE' then
    if v_status = 'Cancelled' then
      raise exception 'WOS_CANCELLED: a cancelled work order''s sections are frozen' using errcode = '23514';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    new.project_id := v_project;
    if v_status in ('Cancelled', 'Closed') then
      raise exception 'WOS_STATUS: a % work order takes no new sections', lower(v_status::text) using errcode = '23514';
    end if;
    if (select count(*) from public.work_order_sections s where s.work_order_id = new.work_order_id) >= 200 then
      raise exception 'WOS_LIMIT: a work order has 200 sections at most' using errcode = '23514';
    end if;
    -- A section is created not ready, with no readiness author yet; the creation is the first history row.
    new.readiness := 'not_ready'; new.readiness_note := null;
    new.readiness_set_by := auth.uid(); new.readiness_set_at := clock_timestamp();
    new.archived_at := null;
    new.created_by := auth.uid(); new.updated_by := auth.uid(); new.created_at := now(); new.updated_at := now();
  else
    -- FR-WOS-007: where it lives is fixed once created.
    if new.work_order_id is distinct from old.work_order_id or new.project_id is distinct from old.project_id
       or new.org_id is distinct from old.org_id then
      raise exception 'WOS_KEY: a section keeps its work order and project' using errcode = '23514';
    end if;
    if v_status = 'Cancelled' then
      raise exception 'WOS_CANCELLED: a cancelled work order''s sections are frozen' using errcode = '23514';
    end if;
    v_structure_changed := (new.code, new.name, new.location_note, new.foreman_id, new.sort_order)
                           is distinct from (old.code, old.name, old.location_note, old.foreman_id, old.sort_order);
    -- FR-WOS-023: a caller who is not a structure role (the foreman) may change readiness and its note only.
    if auth.uid() is not null and not v_writer
       and (v_structure_changed or new.archived_at is distinct from old.archived_at) then
      raise exception 'WOS_FOREMAN_COLUMNS: a foreman may set readiness and its note only' using errcode = '42501';
    end if;
    if v_status = 'Closed' and v_structure_changed then
      raise exception 'WOS_STATUS: a closed work order''s sections allow readiness and archive only' using errcode = '23514';
    end if;
    if new.archived_at is not null and old.archived_at is null then
      v_blockers := public.wos_archive_blockers(new.id);
      if v_blockers is not null then
        raise exception 'WOS_ARCHIVE_BLOCKED: %', v_blockers using errcode = '23514', detail = jsonb_build_object(
          'tasks', (select count(*) from public.tasks x where x.section_id = new.id and x.status <> 'Done')::text,
          'requests', (select count(*) from public.material_requests r where r.section_id = new.id and r.status in ('draft', 'pending'))::text)::text;
      end if;
    end if;
    -- Readiness author and time are stamped here, never taken from the client.
    if (new.readiness, new.readiness_note) is distinct from (old.readiness, old.readiness_note) then
      new.readiness_set_by := auth.uid(); new.readiness_set_at := clock_timestamp();
    else
      new.readiness_set_by := old.readiness_set_by; new.readiness_set_at := old.readiness_set_at;
    end if;
    new.created_by := old.created_by; new.created_at := old.created_at;
    new.updated_by := auth.uid(); new.updated_at := now();
  end if;

  -- FR-WOS-002: the foreman is an active user of the same organisation.
  if new.foreman_id is not null and (tg_op = 'INSERT' or new.foreman_id is distinct from old.foreman_id)
     and not exists (select 1 from public.profiles p
                      where p.id = new.foreman_id and p.org_id = new.org_id and p.status = 'active') then
    raise exception 'WOS_FOREMAN: the foreman must be an active user of this organisation' using errcode = '23514';
  end if;
  return new;
end $function$;

-- drops: set_shared_cost_split(uuid,jsonb,jsonb) | "raise exception 'WPVA_SPLIT_SUM: the percentages add up to %, not 100', v_sum using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.set_shared_cost_split(p_project_id uuid, p_split jsonb, p_expected_split jsonb DEFAULT NULL::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_before jsonb;
  v_n int;
  v_bad int;
  v_sum numeric;
  v_ids text[];
  v_pcts text[];
  v_wo uuid[];
  v_pct numeric[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.auth_role() is null or public.auth_role() not in ('Admin', 'Executive', 'Finance') then
    raise exception 'WPVA_SPLIT_ROLE: only Admin, Executive or Finance set a shared-cost split' using errcode = '42501';
  end if;
  perform 1 from public.projects p where p.id = p_project_id and p.org_id = v_org for update;
  if not found then
    raise exception 'project not found' using errcode = 'P0002';   -- SECURITY: another org's project reads as absent
  end if;
  if p_split is null or jsonb_typeof(p_split) <> 'array' or jsonb_array_length(p_split) = 0 then
    raise exception 'WPVA_SPLIT_SHAPE: name each work order with its percentage' using errcode = '22023';
  end if;

  select array_agg(btrim(e->>'work_order_id')), array_agg(btrim(e->>'percent'))
    into v_ids, v_pcts from jsonb_array_elements(p_split) e;
  if exists (select 1 from unnest(v_ids) i where i is null or i !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'WPVA_SPLIT_SHAPE: name each work order once' using errcode = '22023';
  end if;
  select count(*) filter (where pct is null or pct !~ '^\d{1,3}(\.\d{1,4})?$' or pct::numeric > 100)
    into v_bad from unnest(v_pcts) pct;
  if v_bad > 0 then
    raise exception 'WPVA_SPLIT_PERCENT: each percentage is 0 to 100 with up to 4 decimals' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct i) from unnest(v_ids) i) then
    raise exception 'WPVA_SPLIT_SHAPE: name each work order once' using errcode = '22023';
  end if;
  v_wo := v_ids::uuid[];
  v_pct := v_pcts::numeric[];
  -- Exactly the project's live work orders: none missing, none foreign, none cancelled.
  if exists (select 1 from unnest(v_wo, v_pct) as s(work_order_id, percent)
              where not exists (select 1 from public.work_orders w
                                 where w.id = s.work_order_id and w.org_id = v_org and w.project_id = p_project_id
                                   and w.status <> 'Cancelled'))
     or exists (select 1 from public.work_orders w
                 where w.org_id = v_org and w.project_id = p_project_id and w.status <> 'Cancelled'
                   and not exists (select 1 from unnest(v_wo, v_pct) as s(work_order_id, percent) where s.work_order_id = w.id)) then
    raise exception 'WPVA_SPLIT_WORK_ORDERS: the split names every live work order of this project, and only those' using errcode = '23514';
  end if;
  select sum(x) into v_sum from unnest(v_pct) x;
  if v_sum <> 100 then
    raise exception 'WPVA_SPLIT_SUM: the percentages add up to %, not 100', v_sum using errcode = '23514', detail = jsonb_build_object('sum', v_sum::text)::text;
  end if;

  -- 3110: the split the person opened must still be the saved split. The project row is locked above, so two saves take turns.
  if p_expected_split is not null and exists (
       select 1 from jsonb_to_recordset(p_expected_split) as e(work_order_id uuid, percent numeric)
         full join (select work_order_id, percent from public.project_shared_cost_splits where project_id = p_project_id) c on c.work_order_id = e.work_order_id
        where e.work_order_id is distinct from c.work_order_id or e.percent is distinct from c.percent) then
    raise exception 'SAV_CHANGED: this split changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:split_stale
  select coalesce(jsonb_agg(jsonb_build_object('work_order_id', work_order_id, 'percent', percent) order by work_order_id), '[]')
    into v_before from public.project_shared_cost_splits where project_id = p_project_id and org_id = v_org;
  delete from public.project_shared_cost_splits where project_id = p_project_id and org_id = v_org;
  insert into public.project_shared_cost_splits (org_id, project_id, work_order_id, percent, saved_by)
    select v_org, p_project_id, s.work_order_id, s.percent, v_uid from unnest(v_wo, v_pct) as s(work_order_id, percent);
  get diagnostics v_n = row_count;
  perform public.log_audit('shared_cost_split.set', v_org, v_uid, p_project_id,
    jsonb_build_object('before', v_before,
      'after', (select jsonb_agg(jsonb_build_object('work_order_id', work_order_id, 'percent', percent) order by work_order_id)
                  from unnest(v_wo, v_pct) as x(work_order_id, percent))));
  return v_n;
end $function$;

-- drops: mrq_submit(uuid,uuid) | "to_char(v_cutoff, 'HH24:MI'), v_earliest using errcode = 'P0001';" | the same refusal, now with its figures in DETAIL
-- drops: mrq_submit(uuid,uuid) | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
-- drops: mrq_submit(uuid,uuid) | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
-- drops: mrq_submit(uuid,uuid) | "using errcode = '23514';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.mrq_submit(p_request_id uuid, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); r public.material_requests; v_wo_status public.work_order_status;
  v_cutoff time; v_tz text; v_earliest date; l record; v_plan numeric; v_src text; v_prior numeric; v_over boolean := false;
  v_splan numeric; v_sprior numeric;
  v_round integer; v_steps integer;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  perform public.assert_feature_on(v_org, 'stock');
  select * into r from public.material_requests x where x.id = p_request_id and x.org_id = v_org for update;
  if not found then raise exception 'MRQ_NOT_FOUND: the request is not in your organisation' using errcode = 'P0001'; end if;
  if r.created_by <> v_uid then
    raise exception 'MRQ_NOT_AUTHOR: only the person who raised the request can change or submit it' using errcode = '42501'; end if;
  if p_client_request_id is not null and exists (
    select 1 from public.material_request_events e where e.request_id = r.id and e.action = 'submitted'
      and e.client_request_id = p_client_request_id
  ) then
    return;                                                                 -- FR-MRQ-004 replay, including earlier rounds
  end if;
  if r.status <> 'draft' then
    raise exception 'MRQ_NOT_DRAFT: only a draft request can be changed or submitted' using errcode = 'P0001'; end if;
  select w.status into v_wo_status from public.work_orders w where w.id = r.work_order_id;
  if v_wo_status not in ('Draft','Issued') then
    raise exception 'MRQ_WORK_ORDER: the work order is closed or cancelled' using errcode = 'P0001'; end if;

  select s.cutoff_time into v_cutoff from public.material_request_settings s where s.org_id = v_org;
  select o.default_timezone into v_tz from public.organizations o where o.id = v_org;
  v_earliest := public.mrq_cutoff_earliest(v_cutoff, v_tz, r.needed_by, now());
  if v_earliest is not null then
    raise exception 'MRQ_CUTOFF: requests for tomorrow close at %; the earliest date you can request is %',
      to_char(v_cutoff, 'HH24:MI'), v_earliest using errcode = 'P0001', detail = jsonb_build_object('time', to_char(v_cutoff, 'HH24:MI'), 'date', to_char(v_earliest, 'YYYY-MM-DD'))::text;
  end if;

  -- #3098: the earliest request day is a setting (0 = today allowed). Org-local today, as the cut-off reads it.
  if r.needed_by < (now() at time zone coalesce(v_tz, 'UTC'))::date
       + coalesce((select s.min_lead_days from public.material_request_settings s where s.org_id = v_org), 0) then
    raise exception 'MRQ_NEEDED_BY: the earliest date you can request is %',
      (now() at time zone coalesce(v_tz, 'UTC'))::date
        + coalesce((select s.min_lead_days from public.material_request_settings s where s.org_id = v_org), 0) using errcode = 'P0001';
  end if;

  -- Serialize submissions sharing a work order before reading prior quantities.
  perform pg_advisory_xact_lock(hashtextextended('mrq-plan:' || r.work_order_id::text, 0));
  for l in select * from public.material_request_lines x where x.request_id = r.id order by x.line_no for update loop
    select f.plan_qty, f.plan_source into v_plan, v_src from public.mrq_plan_figure(r.work_order_id, l.item_id) f;
    v_prior := public.mrq_prior_quantity(r.work_order_id, l.item_id, r.id);
    if v_prior + l.quantity > v_plan then
      v_over := true;
      if l.over_plan_reason is null then                                                               -- mut:over_plan
        if v_src = 'none' then                                                                         -- mut:no_plan
          raise exception 'MRQ_NO_PLAN_REASON: line % has no plan yet and needs a reason (1 to 500 characters)', l.line_no
            using errcode = '23514', detail = jsonb_build_object('line', l.line_no::text)::text;
        end if;
        raise exception 'MRQ_OVER_PLAN_REASON: line % is over plan and needs a reason (1 to 500 characters)', l.line_no
          using errcode = '23514', detail = jsonb_build_object('line', l.line_no::text)::text;
      end if;
    end if;
    -- #2576 FR-WOS-015: the section's own allocation, when one is set, is a second check beside the work order's;
    -- the stricter applies, and both ask for the one existing over-plan reason. A section with no allocation for the
    -- item is checked against the work order's plan only.
    v_splan := null; v_sprior := null;
    if r.section_id is not null then
      v_splan := public.mrq_section_plan_quantity(r.section_id, l.item_id);
      if v_splan is not null then
        v_sprior := public.mrq_section_prior_quantity(r.section_id, l.item_id, r.id);
        if v_sprior + l.quantity > v_splan then                                                          -- mut:section_plan
          v_over := true;
          if l.over_plan_reason is null then
            raise exception 'MRQ_OVER_PLAN_REASON: line % is over its section''s plan and needs a reason (1 to 500 characters)', l.line_no
              using errcode = '23514', detail = jsonb_build_object('line', l.line_no::text)::text;
          end if;
        end if;
      end if;
    end if;
    update public.material_request_lines set plan_qty = v_plan, plan_source = v_src, prior_qty = v_prior,
           section_plan_qty = v_splan, section_prior_qty = v_sprior where id = l.id;
  end loop;

  perform public.mrq_usage_check(r.id);                                    -- 1332 carried: #2686 warns only; a no-op while both thresholds are unset

  v_round := r.round + 1;
  insert into public.material_request_steps (org_id, request_id, round, position, role, job_role, label, status)
  select v_org, r.id, v_round, row_number() over (order by c.position), c.role, c.job_role, c.label, 'waiting'   -- mut:snapshot_job_role
    from public.approval_chain_steps c
   where c.org_id = v_org and (not c.only_over_plan or v_over);
  get diagnostics v_steps = row_count;
  if v_steps = 0 then
    raise exception 'MRQ_NO_CHAIN: no approval chain is set up for material requests; ask an Admin' using errcode = 'P0001'; end if;
  update public.material_request_steps set status = 'open' where request_id = r.id and round = v_round and position = 1;
  update public.material_requests
     set status = 'pending', round = v_round, submitted_at = now(), submit_request_id = p_client_request_id,
         decided_at = null, updated_at = now()
   where id = r.id;
  insert into public.material_request_events (org_id, request_id, action, from_status, to_status, actor_id, client_request_id)
  values (v_org, r.id, 'submitted', 'draft', 'pending', v_uid, p_client_request_id);
end $function$;

-- drops: mrq_decide_step(uuid,integer,text,text,uuid) | "using errcode = 'P0001';" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.mrq_decide_step(p_request_id uuid, p_step_position integer, p_decision text, p_reason text DEFAULT NULL::text, p_source_warehouse_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); r public.material_requests; s public.material_request_steps;
  v_ok boolean; v_for uuid; v_reason text := nullif(btrim(p_reason), ''); v_next integer;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  select * into r from public.material_requests x where x.id = p_request_id and x.org_id = v_org for update;
  if not found then raise exception 'MRQ_NOT_FOUND: the request is not in your organisation' using errcode = 'P0001'; end if;
  if r.status <> 'pending' then
    raise exception 'MRQ_NOT_PENDING: the request is not waiting for approval' using errcode = 'P0001'; end if;
  select * into s from public.material_request_steps x
   where x.request_id = r.id and x.round = r.round and x.status = 'open';
  if s.position is distinct from p_step_position then                                                  -- mut:order
    raise exception 'MRQ_OUT_OF_ORDER: step % is not the open step; steps are decided in order', p_step_position
      using errcode = 'P0001', detail = jsonb_build_object('step', p_step_position::text)::text;
  end if;
  if r.created_by = v_uid then                                                                         -- mut:author
    raise exception 'MRQ_SOD_AUTHOR: you cannot decide a request you raised' using errcode = '42501';
  end if;
  select a.ok, a.acting_for into v_ok, v_for from public.mrq_step_authority(v_org, v_uid, s.role, s.job_role, r.created_by,
                                                                              public.mrq_pinned_to(r.project_id, s.position, s.role, s.job_role)) a;
  if not v_ok then
    if public.mrq_pinned_to(r.project_id, s.position, s.role, s.job_role) is not null
       and (select a.ok from public.mrq_step_authority(v_org, v_uid, s.role, s.job_role, r.created_by, null) a) then
      raise exception 'MRQ_NOT_PINNED: this step is pinned to another approver on this project' using errcode = '42501';
    end if;
    if s.job_role is not null then
      raise exception 'MRQ_NOT_JOB_ROLE: this step is for a job role you do not hold, and you stand in for no one who holds it today'
        using errcode = '42501';
    end if;
    raise exception 'MRQ_NOT_APPROVER: you do not hold this step''s role and stand in for no one who does today'
      using errcode = '42501';
  end if;
  if exists (select 1 from public.material_request_steps x                                             -- mut:twice
              where x.request_id = r.id and x.id <> s.id and x.status in ('approved','returned','rejected')
                and (x.round = r.round or (x.position, x.role, x.job_role, x.label) is distinct from (s.position, s.role, s.job_role, s.label))
                and (x.decided_by = any(array_remove(array[v_uid, v_for], null))
                     or x.acted_for = any(array_remove(array[v_uid, v_for], null)))) then
    raise exception 'MRQ_SOD_TWICE: you already decided another step of this request' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve','return','reject') then
    raise exception 'MRQ_INVALID: a decision is approve, return or reject' using errcode = 'P0001'; end if;
  if p_decision in ('return','reject') and (v_reason is null or length(v_reason) > 500) then
    raise exception 'MRQ_REASON_REQUIRED: a return or rejection needs a reason (1 to 500 characters)' using errcode = 'P0001'; end if;

  if p_decision = 'approve' then
    update public.material_request_steps
       set status = 'approved', decided_by = v_uid, acted_for = v_for, decided_at = now(), reason = v_reason
     where id = s.id;
    select min(x.position) into v_next from public.material_request_steps x
     where x.request_id = r.id and x.round = r.round and x.status = 'waiting';
    if v_next is not null then
      update public.material_request_steps set status = 'open'
       where request_id = r.id and round = r.round and position = v_next;
      perform public.mrq_log(r, 'approved_step', 'pending', 'pending', s.position, v_uid, v_for, v_reason);
    else
      -- Final step: approve; when a source warehouse is named, create the transfer draft in this one transaction
      -- (FR-MRQ-011). Any failure in the transfer path raises and rolls the whole decision back, leaving the step open.
      update public.material_requests set status = 'approved', decided_at = now(), updated_at = now() where id = r.id;
      perform public.mrq_log(r, 'approved_step', 'pending', 'pending', s.position, v_uid, v_for, v_reason);
      perform public.mrq_log(r, 'approved', 'pending', 'approved', s.position, v_uid, v_for, null);
      if p_source_warehouse_id is not null then perform public.mrq_create_transfer_core(r.id, p_source_warehouse_id); end if;   -- 1640 the keeper makes it later, via mrq_retry_transfer
    end if;
  else
    update public.material_request_steps
       set status = case p_decision when 'return' then 'returned' else 'rejected' end,
           decided_by = v_uid, acted_for = v_for, decided_at = now(), reason = v_reason
     where id = s.id;
    update public.material_request_steps set status = 'superseded'
     where request_id = r.id and round = r.round and status = 'waiting';
    update public.material_requests
       set status = case p_decision when 'return' then 'draft' else 'rejected' end,
           decided_at = case p_decision when 'reject' then now() end, updated_at = now()
     where id = r.id;
    perform public.mrq_log(r, case p_decision when 'return' then 'returned' else 'rejected' end, 'pending',
                           case p_decision when 'return' then 'draft' else 'rejected' end, s.position, v_uid, v_for, v_reason);
  end if;
end $function$;

-- drops: csr_record_reservation(uuid,numeric,text,date,text,uuid) | "raise exception 'CSR_OVER_REQUESTED: Reserved would exceed requested by %', trim_scale(f.reserved + p_quantity - f.requested)::text using errcode = 'P0001'; end if;" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.csr_record_reservation(p_line_id uuid, p_quantity numeric, p_client_reference text, p_reserved_on date DEFAULT NULL::date, p_note text DEFAULT NULL::text, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid; l public.client_requisition_lines; r public.client_requisitions; f record; v_whole boolean; v_id uuid; v_ref text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  perform public.assert_feature_on(v_org, 'stock');
  perform public.csr_assert_recorder();
  if p_client_request_id is not null then
    select e.id into v_id from public.client_requisition_events e
     where e.line_id = p_line_id and e.org_id = v_org and e.kind = 'reserved' and e.client_request_id = p_client_request_id;
    if v_id is not null then return v_id; end if;
  end if;
  l := public.csr_lock_line(v_org, p_line_id);
  select * into r from public.client_requisitions x where x.id = l.requisition_id;
  select u.whole_only into v_whole from public.stock_items i join public.stock_units u on u.id = i.unit_id where i.id = l.stock_item_id;
  v_ref := nullif(btrim(p_client_reference), '');
  if v_ref is null or length(v_ref) > 200 then
    raise exception 'CSR_INVALID: a reservation needs the client''s reference (200 characters at most)' using errcode = 'P0001'; end if;
  if not public.csr_valid_quantity(p_quantity, coalesce(v_whole, false)) then
    raise exception 'CSR_INVALID: a reservation needs a quantity above 0 (3 decimals at most, whole units where the unit demands it)' using errcode = 'P0001'; end if;
  if p_note is not null and length(p_note) > 1000 then
    raise exception 'CSR_INVALID: a note is 1000 characters at most' using errcode = 'P0001'; end if;
  select * into f from public.csr_line_figures(l.id);
  if f.reserved + p_quantity > f.requested then                                                                -- mut:over_requested
    raise exception 'CSR_OVER_REQUESTED: Reserved would exceed requested by %', trim_scale(f.reserved + p_quantity - f.requested)::text using errcode = 'P0001', detail = jsonb_build_object('n', trim_scale(f.reserved + p_quantity - f.requested)::text)::text; end if;
  v_id := public.csr_log(v_org, r.id, l.id, 'reserved', p_quantity, v_ref, coalesce(p_reserved_on, public.stock_org_today(v_org)),
                         left(nullif(btrim(p_note), ''), 1000), null, p_client_request_id);
  perform public.notify_workflow_user(v_org, r.created_by, 'Client reserved material',
    'Requisition ' || r.number || ': ' || trim_scale(p_quantity)::text || ' reserved (' || v_ref || ')', 'info', 'client_requisition', r.id, r.number);
  return v_id;
end $function$;

-- drops: csr_record_pickup(uuid,numeric,uuid,date,text,text,uuid) | "raise exception 'CSR_OVER_COLLECT: only % is still to collect', trim_scale(greatest(v_still, 0))::text using errcode = 'P0001'; end if;" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.csr_record_pickup(p_line_id uuid, p_quantity numeric, p_warehouse_id uuid, p_picked_up_on date DEFAULT NULL::date, p_collector text DEFAULT NULL::text, p_paper_reference text DEFAULT NULL::text, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); l public.client_requisition_lines; r public.client_requisitions; f record;
  v_zero boolean; v_whole boolean; v_on date; v_doc uuid; v_pickup uuid; v_still numeric; v_collector text; v_paper text;
  v_header jsonb; v_lines jsonb; v_stock public.stock_documents; v_override boolean;
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();
  v_org := public.auth_org_id();
  perform public.assert_feature_on(v_org, 'stock');
  if p_client_request_id is not null then                                                                      -- FR-CSR-015: a replay returns the original
    select p.id into v_pickup from public.client_requisition_pickups p
     where p.org_id = v_org and p.recorded_by = v_uid and p.client_request_id = p_client_request_id;
    if v_pickup is not null then return v_pickup; end if;
  end if;
  perform public.stock_assert_standalone(v_org);                                                               -- FR-CSR-016: before any row
  l := public.csr_lock_line(v_org, p_line_id);
  select * into r from public.client_requisitions x where x.id = l.requisition_id;
  select coalesce(t.zero_cost, false), u.whole_only into v_zero, v_whole
    from public.stock_items i join public.stock_units u on u.id = i.unit_id left join public.stock_tags t on t.id = i.tag_id
   where i.id = l.stock_item_id;
  if not coalesce(v_zero, false) then                                                                          -- mut:zero_cost_tag
    raise exception 'CSR_NOT_CLIENT_SUPPLIED: This item is not client-supplied' using errcode = 'P0001'; end if;
  if not public.csr_valid_quantity(p_quantity, coalesce(v_whole, false)) then
    raise exception 'CSR_INVALID: a pickup needs a quantity above 0 (3 decimals at most, whole units where the unit demands it)' using errcode = 'P0001'; end if;
  v_collector := nullif(btrim(p_collector), '');
  v_paper := nullif(btrim(p_paper_reference), '');
  if length(coalesce(v_collector, '')) > 200 or length(coalesce(v_paper, '')) > 200 then
    raise exception 'CSR_INVALID: the collector and the delivery paper reference are 200 characters at most' using errcode = 'P0001'; end if;
  select * into f from public.csr_line_figures(l.id);
  v_still := f.reserved - f.collected;
  if p_quantity > v_still then                                                                                 -- mut:still_to_collect
    raise exception 'CSR_OVER_COLLECT: only % is still to collect', trim_scale(greatest(v_still, 0))::text using errcode = 'P0001', detail = jsonb_build_object('n', trim_scale(greatest(v_still, 0))::text)::text; end if;
  v_on := coalesce(p_picked_up_on, public.stock_org_today(v_org));
  -- The receipt uses the shared stock validation, keeper, date, line and posting primitives (0413/0534).
  -- Unit cost is 0 by construction (spec FR-CSR-012); the payload carries no client cost.
  v_header := jsonb_build_object('kind', 'receive', 'warehouse_id', p_warehouse_id, 'occurred_on', v_on,
                       'note', left(concat_ws(' · ', r.number, v_paper, v_collector), 500));
  v_lines := jsonb_build_array(jsonb_build_object('item_id', l.stock_item_id, 'quantity', p_quantity, 'unit_cost', 0));
  perform public.stock_validate_payload(v_org, 'receive', v_header, v_lines);
  v_override := public.stock_assert_keeper(v_org, p_warehouse_id, v_uid);
  perform public.stock_assert_dates(v_org, v_on);
  insert into public.stock_documents(org_id,number,kind,warehouse_id,occurred_on,note,created_by)
    values(v_org,public.next_procurement_doc_number(v_org,public.stock_doc_prefix('receive')),
           'receive',p_warehouse_id,v_on,v_header->>'note',v_uid) returning * into v_stock;
  v_doc := v_stock.id;
  perform public.stock_insert_lines(v_stock, v_lines);
  if v_override then
    perform public.log_audit('stock.admin_author', v_org, v_uid, v_doc,
      jsonb_build_object('kind','receive','warehouse_id',p_warehouse_id,'number',v_stock.number));
  end if;
  -- Check 1161's rule trigger: the receiving location's project must be the work order's.
  update public.stock_documents set work_order_id = r.work_order_id where id = v_doc;
  insert into public.client_requisition_pickups (org_id, requisition_id, line_id, quantity, picked_up_on, collector, paper_reference,
                                                 warehouse_id, stock_document_id, client_request_id, recorded_by)
  values (v_org, r.id, l.id, p_quantity, v_on, v_collector, v_paper, p_warehouse_id, v_doc, p_client_request_id, v_uid)
  returning id into v_pickup;
  -- The private pickup witness and its zero-cost line exist before the stock engine posts; one transaction owns both.
  perform public.post_stock_document(v_doc);
  perform public.csr_log(v_org, r.id, l.id, 'pickup', p_quantity, null, v_on, null, v_pickup, p_client_request_id);
  return v_pickup;
end $function$;

-- drops: csr_record_release(uuid,numeric,text,uuid) | "trim_scale(p_quantity)::text, trim_scale(f.collected)::text using errcode = 'P0001'; end if;" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.csr_record_release(p_line_id uuid, p_quantity numeric, p_reason text, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid; l public.client_requisition_lines; r public.client_requisitions; f record; v_whole boolean; v_id uuid; v_reason text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  perform public.assert_feature_on(v_org, 'stock');
  perform public.csr_assert_recorder();
  if p_client_request_id is not null then
    select e.id into v_id from public.client_requisition_events e
     where e.line_id = p_line_id and e.org_id = v_org and e.kind = 'released' and e.client_request_id = p_client_request_id;
    if v_id is not null then return v_id; end if;
  end if;
  l := public.csr_lock_line(v_org, p_line_id);
  select * into r from public.client_requisitions x where x.id = l.requisition_id;
  select u.whole_only into v_whole from public.stock_items i join public.stock_units u on u.id = i.unit_id where i.id = l.stock_item_id;
  v_reason := nullif(btrim(p_reason), '');
  if v_reason is null or length(v_reason) > 1000 then
    raise exception 'CSR_INVALID: a release needs a reason' using errcode = 'P0001'; end if;
  if not public.csr_valid_quantity(p_quantity, coalesce(v_whole, false)) then
    raise exception 'CSR_INVALID: a release needs a quantity above 0 (3 decimals at most, whole units where the unit demands it)' using errcode = 'P0001'; end if;
  select * into f from public.csr_line_figures(l.id);
  if p_quantity > f.reserved then
    raise exception 'CSR_INVALID: a release cannot exceed the reserved quantity of %', trim_scale(f.reserved)::text using errcode = 'P0001'; end if;
  if f.reserved - p_quantity < f.collected then                                                                -- mut:below_collected
    raise exception 'CSR_RELEASE_BELOW_COLLECTED: a release of % would take reserved below the % already collected',
      trim_scale(p_quantity)::text, trim_scale(f.collected)::text using errcode = 'P0001', detail = jsonb_build_object('n', trim_scale(f.collected)::text)::text; end if;
  return public.csr_log(v_org, r.id, l.id, 'released', p_quantity, null, public.stock_org_today(v_org), v_reason, null, p_client_request_id);
end $function$;

-- drops: reserve_stock(uuid,uuid,uuid,numeric,date,text,uuid) | "raise exception 'RSV_EXCEEDS_FREE: only % is free at this location', trim_scale(v_free) using errcode = 'P0001'; end if;" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.reserve_stock(p_work_order_id uuid, p_item_id uuid, p_warehouse_id uuid, p_quantity numeric, p_expires_on date DEFAULT NULL::date, p_note text DEFAULT NULL::text, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_wo_status public.work_order_status; v_kind text; v_arch timestamptz; v_whole boolean;
  v_item_ok boolean; v_free numeric; v_res public.stock_reservations; v_admin boolean; v_id uuid; v_note text := nullif(btrim(p_note), '');
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if not public.stock_reservations_on(v_org) then                                                        -- mut:rsv_off
    raise exception 'RSV_OFF: reservations are not turned on for your organisation' using errcode = 'P0001'; end if;
  perform public.stock_assert_standalone(v_org);
  if p_client_request_id is not null then
    select e.reservation_id into v_id from public.stock_reservation_events e
     where e.org_id = v_org and e.actor_id = v_uid and e.client_request_id = p_client_request_id;
    if v_id is not null then return v_id; end if;
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity >= 100000000000 or p_quantity <> round(p_quantity, 3) then
    raise exception 'RSV_INVALID: the quantity must be a positive number with at most three decimals' using errcode = 'P0001'; end if;
  if v_note is not null and length(v_note) > 1000 then
    raise exception 'RSV_INVALID: the note is too long' using errcode = 'P0001'; end if;
  select w.status into v_wo_status from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org;
  if not found then raise exception 'RSV_NOT_FOUND: the work order is not in your organisation' using errcode = 'P0001'; end if;
  if v_wo_status not in ('Draft', 'Issued') then
    raise exception 'RSV_WORK_ORDER: the work order is closed or cancelled' using errcode = 'P0001'; end if;
  select i.archived_at is null, u.whole_only into v_item_ok, v_whole
    from public.stock_items i join public.stock_units u on u.id = i.unit_id where i.id = p_item_id and i.org_id = v_org;
  if v_item_ok is null then raise exception 'RSV_NOT_FOUND: the item is not in your organisation' using errcode = 'P0001'; end if;
  if not v_item_ok then raise exception 'RSV_NOT_FOUND: the item is archived' using errcode = 'P0001'; end if;
  if v_whole and p_quantity <> trunc(p_quantity) then
    raise exception 'RSV_INVALID: this item is counted in whole units' using errcode = 'P0001'; end if;
  select w.kind, w.archived_at into v_kind, v_arch from public.stock_warehouses w where w.id = p_warehouse_id and w.org_id = v_org;
  if v_kind is null then raise exception 'RSV_NOT_FOUND: the location is not in your organisation' using errcode = 'P0001'; end if;
  if v_kind not in ('central', 'site', 'yard', 'staging') or v_arch is not null then
    raise exception 'RSV_LOCATION: reservations are held at central, site, yard or staging locations that are not archived' using errcode = 'P0001'; end if;
  if p_expires_on is not null and p_expires_on < public.rsv_today(v_org) then
    raise exception 'RSV_INVALID: the expiry date is in the past' using errcode = 'P0001'; end if;
  v_admin := public.rsv_assert_may(v_org, p_warehouse_id, v_uid);

  perform pg_advisory_xact_lock(hashtextextended('rsv:' || v_org::text || ':' || p_item_id::text || ':' || p_warehouse_id::text, 0));
  perform public.rsv_sweep(v_org);
  v_free := public.rsv_free(v_org, p_item_id, p_warehouse_id);
  if p_quantity > v_free then                                                                           -- mut:rsv_exceeds_free
    raise exception 'RSV_EXCEEDS_FREE: only % is free at this location', trim_scale(v_free) using errcode = 'P0001', detail = jsonb_build_object('n', trim_scale(v_free)::text)::text; end if;

  select * into v_res from public.stock_reservations x
   where x.org_id = v_org and x.work_order_id = p_work_order_id and x.item_id = p_item_id and x.warehouse_id = p_warehouse_id and x.status = 'active' for update;
  if found then
    update public.stock_reservations set quantity = quantity + p_quantity, expires_on = coalesce(p_expires_on, expires_on), note = coalesce(v_note, note)
     where id = v_res.id returning id into v_id;
    insert into public.stock_reservation_events (org_id, reservation_id, action, qty, actor_id, client_request_id)
    values (v_org, v_id, 'adjust', p_quantity, v_uid, p_client_request_id);
  else
    insert into public.stock_reservations (org_id, work_order_id, item_id, warehouse_id, quantity, expires_on, note, created_by)
    values (v_org, p_work_order_id, p_item_id, p_warehouse_id, p_quantity, p_expires_on, v_note, v_uid) returning id into v_id;
    insert into public.stock_reservation_events (org_id, reservation_id, action, qty, actor_id, client_request_id)
    values (v_org, v_id, 'reserve', p_quantity, v_uid, p_client_request_id);
  end if;
  if v_admin then perform public.log_audit('stock.reservation_admin', v_org, v_uid, v_id, jsonb_build_object('action', 'reserve', 'qty', p_quantity)); end if;
  return v_id;
end $function$;

-- drops: release_reservation(uuid,numeric,text) | "raise exception 'RSV_EXCEEDS_REMAINING: only % remains on this reservation' , trim_scale(v_rem) using errcode = 'P0001'; end if;" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.release_reservation(p_reservation_id uuid, p_quantity numeric DEFAULT NULL::numeric, p_reason text DEFAULT NULL::text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid; v_uid uuid := auth.uid(); r public.stock_reservations; v_rem numeric; v_take numeric; v_reason text := nullif(btrim(p_reason), ''); v_admin boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if not public.stock_reservations_on(v_org) then
    raise exception 'RSV_OFF: reservations are not turned on for your organisation' using errcode = 'P0001'; end if;
  select * into r from public.stock_reservations x where x.id = p_reservation_id and x.org_id = v_org for update;
  if not found then raise exception 'RSV_NOT_FOUND: the reservation is not in your organisation' using errcode = 'P0001'; end if;
  v_admin := public.rsv_assert_may(v_org, r.warehouse_id, v_uid);
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'RSV_INVALID: a release needs a reason (1 to 500 characters)' using errcode = 'P0001'; end if;
  if r.status <> 'active' then raise exception 'RSV_NOT_ACTIVE: the reservation is no longer active' using errcode = 'P0001'; end if;
  v_rem := r.quantity - r.consumed_qty - r.released_qty;
  v_take := coalesce(p_quantity, v_rem);
  if v_take <= 0 or v_take <> round(v_take, 3) then
    raise exception 'RSV_INVALID: the quantity must be a positive number with at most three decimals' using errcode = 'P0001'; end if;
  if v_take > v_rem then                                                                                 -- consumed quantity is never released
    raise exception 'RSV_EXCEEDS_REMAINING: only % remains on this reservation' , trim_scale(v_rem) using errcode = 'P0001', detail = jsonb_build_object('n', trim_scale(v_rem)::text)::text; end if;
  update public.stock_reservations
     set released_qty = released_qty + v_take,
         status = case when quantity - consumed_qty - (released_qty + v_take) = 0 then 'released' else 'active' end
   where id = r.id;
  insert into public.stock_reservation_events (org_id, reservation_id, action, qty, actor_id, reason) values (v_org, r.id, 'release', v_take, v_uid, v_reason);
  if v_admin then perform public.log_audit('stock.reservation_admin', v_org, v_uid, r.id, jsonb_build_object('action', 'release', 'qty', v_take)); end if;
  return v_take;
end $function$;

-- drops: load_stock_opening_history(date,jsonb,uuid,text) | "declare v_org uuid := public.auth_org_id(); v_n integer; v_plan jsonb; v_msg text; w record; v_ids uuid[] := '{}';" | the same refusal, now with its figures in DETAIL
-- drops: load_stock_opening_history(date,jsonb,uuid,text) | "select x.message into v_msg from jsonb_to_recordset(v_plan) x(row_no integer, verdict text, message text)" | the same refusal, now with its figures in DETAIL
-- drops: load_stock_opening_history(date,jsonb,uuid,text) | "if v_msg is not null then raise exception '%', v_msg using errcode = 'P0001'; end if;" | the same refusal, now with its figures in DETAIL
CREATE OR REPLACE FUNCTION public.load_stock_opening_history(p_as_of date, p_lines jsonb, p_client_request_id uuid, p_note text DEFAULT NULL::text)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_n integer; v_plan jsonb; v_msg text; w record; v_row integer; v_ids uuid[] := '{}';
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is distinct from 'Admin' then                                                   -- mut:admin
    raise exception 'OPN_NOT_ADMIN: only an Admin loads opening stock' using errcode = '42501'; end if;
  if p_client_request_id is null then raise exception 'a request id is required' using errcode = '23514'; end if;
  v_n := case when jsonb_typeof(p_lines) = 'array' then jsonb_array_length(p_lines) else 0 end;
  if v_n < 1 or v_n > 5000 then raise exception 'OPN_TOO_MANY_ROWS: a file holds 1 to 5000 rows' using errcode = '23514'; end if;
  perform public.opening_assert_load(v_org, p_as_of);                                                   -- org lock, go-live date rules
  perform public.assert_feature_on(v_org, 'stock');
  perform public.stock_assert_standalone(v_org);
  -- The same file again: the openings it made are returned, nothing is posted twice (FR-OSH-006).
  if exists (select 1 from public.opening_balances o where o.org_id = v_org and o.client_request_id = p_client_request_id) then   -- mut:idempotent
    return query select o.id from public.opening_balances o where o.org_id = v_org and o.client_request_id = p_client_request_id order by o.warehouse_id;
    return;
  end if;
  perform 1 from public.stock_warehouses sw where sw.org_id = v_org
     and lower(sw.code) in (select lower(btrim(e->>'location')) from jsonb_array_elements(p_lines) e) order by sw.id for update;
  select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) into v_plan from public.opening_history_plan(v_org, p_as_of, p_lines) p;
  select x.message, x.row_no into v_msg, v_row from jsonb_to_recordset(v_plan) x(row_no integer, verdict text, message text)
   where x.verdict = 'refused' order by x.row_no limit 1;
  if v_msg is not null then raise exception '%', v_msg using errcode = 'P0001', detail = jsonb_build_object('row', v_row::text)::text; end if;                -- nothing posts when any row is refused
  for w in select x.warehouse_id as wh,
                  jsonb_agg(jsonb_build_object('item_id', x.item_id, 'direction', x.direction, 'quantity', x.quantity, 'unit_cost', x.unit_cost,
                                               'occurred_on', x.occurred_on, 'reference', x.reference) order by x.occurred_on, x.row_no) as rows
             from jsonb_to_recordset(v_plan) x(row_no integer, warehouse_id uuid, item_id uuid, occurred_on date, direction text, quantity numeric, unit_cost numeric, reference text)
            group by x.warehouse_id order by x.warehouse_id
  loop
    v_ids := v_ids || public.opening_post_location(v_org, w.wh, p_as_of, w.rows, p_note, false, p_client_request_id);
  end loop;
  return query select unnest(v_ids);
end $function$;

-- drops: import_work_orders(uuid,jsonb) | "raise exception 'IMPORT_ROW: row %: %', n, sqlerrm using errcode = sqlstate;" | the same refusal, now with its figures in DETAIL
-- drops: import_work_orders(uuid,jsonb) | "if not coalesce((select s.enabled from public.org_setup_workflow_settings s where s.org_id = public.auth_org_id()), false) then" | the same line, with the caller read once for the statement
-- drops: import_work_orders(uuid,jsonb) | "if public.auth_role() = 'Project Manager'" | the same line, with the caller read once for the statement
-- drops: import_work_orders(uuid,jsonb) | "and not exists (select 1 from public.projects p where p.id = p_project and p.org_id = public.auth_org_id()" | the same line, with the caller read once for the statement
-- drops: import_work_orders(uuid,jsonb) | "and p.project_manager_id = auth.uid()) then" | the same line, with the caller read once for the statement
CREATE OR REPLACE FUNCTION public.import_work_orders(p_project uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r jsonb;
  s jsonb;
  n int := 0;
  v_id uuid;
  v_ids uuid[] := '{}';
  v_lines int := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'IMPORT_EMPTY: there are no work orders to import' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'IMPORT_TOO_MANY: import at most 500 work orders at a time' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects where id = p_project) then
    raise exception 'IMPORT_PROJECT: the project was not found' using errcode = 'P0002';
  end if;
  if public.auth_role() not in ('Admin', 'Project Manager') then
    raise exception 'only the assigned Project Manager or an Admin may import work orders' using errcode = '42501';
  end if;
  if not coalesce((select s.enabled from public.org_setup_workflow_settings s where s.org_id = (select public.auth_org_id())), false) then
    raise exception 'setup workflows are disabled for this organisation' using errcode = '42501';
  end if;
  if (select public.auth_role()) = 'Project Manager'
     and not exists (select 1 from public.projects p where p.id = p_project and p.org_id = (select public.auth_org_id())
       and p.project_manager_id = (select auth.uid())) then
    raise exception 'only the assigned Project Manager may import work orders for this project' using errcode = '42501';
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    n := n + 1;
    begin
      insert into public.work_orders (project_id, title, client_po_number, description, order_value, tax_treatment, tax_amount,
                                      currency, start_date, end_date)
      values (p_project, r->>'title', nullif(btrim(r->>'client_po_number'), ''), nullif(btrim(r->>'description'), ''),
              (r->>'order_value')::numeric, r->>'tax_treatment', coalesce((r->>'tax_amount')::numeric, 0),
              coalesce(nullif(btrim(r->>'currency'), ''), 'XXX'),
              nullif(r->>'start_date', '')::date, nullif(r->>'end_date', '')::date)
      returning id into v_id;

      if nullif(r->>'area_id', '') is not null then
        perform public.set_work_order_area_group(v_id, (r->>'area_id')::uuid, null, true, false);
      end if;

      for s in select value from jsonb_array_elements(coalesce(r->'lines', '[]'::jsonb)) loop
        insert into public.work_order_lines (work_order_id, boq_item_id, quantity)
        values (v_id, (s->>'boq_item_id')::uuid, (s->>'quantity')::numeric);
        v_lines := v_lines + 1;
      end loop;
      v_ids := v_ids || v_id;
    exception when others then
      -- Name the row ("IMPORT_ROW: row 3: …"), keep the original error class: the whole call rolls back, so nothing is saved.
      raise exception 'IMPORT_ROW: row %: %', n, sqlerrm using errcode = sqlstate, detail = jsonb_build_object('row', n::text, 'reason', sqlerrm)::text;
    end;
  end loop;

  return jsonb_build_object('created', n, 'lines', v_lines, 'ids', to_jsonb(v_ids));
end $function$;
