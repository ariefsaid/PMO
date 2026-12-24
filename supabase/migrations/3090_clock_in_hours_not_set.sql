-- 3090_clock_in_hours_not_set.sql -- #3237: a phone clock-in proves presence only; it never sets paid hours.
-- Rule: the day is stored present with 0 hours, tick_hours null and phone_hours null. That state, with source phone_check_in, is "hours not
-- set yet" (attendance_hours_not_set, one predicate for every reader). The roster tick on such a day gives hours, overtime, status and
-- source. A clock-in on a day that already has a record adds only the phone record. A tick that says not present on a clocked-in day keeps
-- the present record and flags it for review. attendance_generate_timesheet refuses a week with such a day (ATT_HOURS_MISSING).
-- Restated whole from their latest definitions: attendance_record (2670), attendance_generate_timesheet (3036), guard_phone_record_day (2967).
-- drops: attendance_record: a phone clock-in no longer reads the hours in p_rows, no longer writes phone_hours, and no longer takes the
--   "same method again" or "neither wins" update on a day that has a record (it adds the phone record only). attendance_generate_timesheet:
--   nothing removed; one refusal added.
--   guard_phone_record_day: nothing removed; the condition that recognises a phone write also accepts the transaction marker.
-- drops: attendance_record(uuid,date,text,jsonb) | "case when p_source = 'phone_check_in' then coalesce(v_hours, 0) end," | A phone clock-in writes no phone hours.
-- drops: attendance_record(uuid,date,text,jsonb) | "if p_source = 'manual_correction' or p_source = v_cur.source" | The same test now follows the phone and roster branches as an elsif.
-- drops: guard_phone_record_day() | "if new.phone_hours is null or (tg_op = 'UPDATE' and old.phone_hours is not null" | The same test is written again with the transaction marker in front.
-- drops: guard_phone_record_day() | "and (old.status = 'present' or new.source <> 'phone_check_in')) then" | The same test is written again with the transaction marker in front.
-- Money routes checked (0 hours is right in each): labour_cost_attendance_days, labour_cost_class_lines and the work-order cost lines count
--   only approved days with hours above 0 (approval needs a submitted week, and generation refuses a day without hours); dsr_report_hours
--   sums hours, so a day without hours adds 0; the safety, head-count and attendance-rate readers count present days, not hours.
-- Attendance recorded before this migration keeps its values. A request pending before it is approved without hours.
-- Rollback: supabase/migrations/rollback/3090_clock_in_hours_not_set_down.sql

create function public.attendance_hours_not_set(p_source text, p_hours numeric, p_tick_hours numeric, p_phone_hours numeric)
  returns boolean language sql immutable as $$
  select p_source = 'phone_check_in' and p_tick_hours is null and p_phone_hours is null and coalesce(p_hours, 0) = 0
$$;
revoke all on function public.attendance_hours_not_set(text, numeric, numeric, numeric) from public, anon, authenticated;

create or replace function public.attendance_record(p_work_order_id uuid, p_work_date date, p_source text, p_rows jsonb)
  returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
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
      using errcode = '23514';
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
end $$;

create or replace function public.guard_phone_record_day() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- 3090: a phone clock-in writes no phone hours, so the write is also recognised by the marker phone_check_in and
  -- phone_check_in_decide set for their transaction.
  if coalesce(current_setting('pmo.phone_check_in', true), '') = ''
     and (new.phone_hours is null or (tg_op = 'UPDATE' and old.phone_hours is not null
          and (old.status = 'present' or new.source <> 'phone_check_in'))) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('att-day:' || new.worker_id::text || ':' || new.work_date::text, 0));
  if exists (select 1 from public.absence_reports a where a.person_id = new.worker_id and a.work_date = new.work_date) then
    -- The person tapping, or a supervisor approving the person's request.
    if exists (select 1 from public.people w where w.id = new.worker_id and w.profile_id = (select auth.uid())) then
      raise exception 'PCI_REPORTED_ABSENT: this person reported not coming in that day, so their check-in is not recorded'
        using errcode = '23514';
    end if;
    raise exception 'ATT_REPORTED_ABSENT: this person reported not coming in that day, so their check-in cannot be approved'
      using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function public.attendance_generate_timesheet(p_worker_id uuid, p_week_start date)
  returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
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
      using errcode = '23514';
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
        using errcode = '23514';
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
end $$;
revoke all on function public.attendance_generate_timesheet(uuid, date) from public, anon;
grant execute on function public.attendance_generate_timesheet(uuid, date) to authenticated;
