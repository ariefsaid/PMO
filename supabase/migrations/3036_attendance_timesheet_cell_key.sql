-- 3036_attendance_timesheet_cell_key.sql — keep attendance generation compatible with 3022 composite cell keys.
-- An attendance day owns its linked line; an unlinked day owns only the full project/day/work-order/discipline key.
-- A same-key manual cell still refuses, and a sibling with different attribution is left untouched.
-- Rollback: supabase/migrations/rollback/3036_attendance_timesheet_cell_key_down.sql
-- drops: attendance_generate_timesheet(uuid,date) | "where e.timesheet_id = v_sheet and e.project_id = r.project_id and e.entry_date = r.work_date;" | Attendance selects its linked row or the full composite cell key.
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
