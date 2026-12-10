-- 2967_clock_in_or_absence_report.sql — #3238: a phone clock-in says "I am here today" and an absence report says "I am not
-- coming in today". A person's day holds one of the two. The database refuses the second, whichever comes first and whoever
-- writes it, so a day never carries present and reported absent together.
-- Three guard triggers, separate like the ones in 1752, so report_absence, phone_check_in, phone_check_in_decide and
-- attendance_record are not restated. A trigger on the table holds for every writer (1702, 1752).
-- What stays open on purpose:
--   - the roster keeper's own record. A roster tick or a manual correction is not a clock-in: the keeper settles a day whose
--     report was already sent (1631: a report is a statement, not attendance).
--   - a request waiting for a supervisor. It is not a clock-in, so the person can still report. The approval is then refused.
--   - a day written with both before this migration. The guards act on a new phone record and on a report written to a day
--     that is clocked in. They do not act on a tick, a correction, or a phone record written again.
-- Concurrency: the report (1) and the phone record (3) of one person-day take the same lock before they read the other table,
-- so a write that waits for the lock reads what the first one committed. It is `att-day`, the lock guard_attendance_day already
-- takes (1036). A request (2) takes no lock: a waiting request does not block a report, and its approval passes through (3).
-- No row-level policy and no grant changes.
-- Proven by supabase/tests/2967_clock_in_or_absence_report.test.sql.
-- Rollback: supabase/migrations/rollback/2967_clock_in_or_absence_report_down.sql

-- 1. A report is not written to a day that is clocked in.
create function public.guard_absence_report_day() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('att-day:' || new.person_id::text || ':' || new.work_date::text, 0));
  -- The day is clocked in as the phone home reads it (1552): a check-in recorded or approved, or a present day with phone hours.
  if exists (select 1 from public.phone_check_ins q
               where q.worker_id = new.person_id and q.work_date = new.work_date and q.status in ('recorded', 'approved'))
     or exists (select 1 from public.attendance_days a
                 where a.worker_id = new.person_id and a.work_date = new.work_date
                   and a.status = 'present' and a.phone_hours is not null) then
    raise exception 'ABS_CLOCKED_IN: this person clocked in that day; a day holds a clock-in or an absence report, not both'
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.guard_absence_report_day() from public, anon, authenticated;
create trigger zz_absence_reports_clocked_in_day before insert or update on public.absence_reports
  for each row execute function public.guard_absence_report_day();

-- 2. A check-in or a request is not started on a day that carries a report. A request could never be approved on that day.
create function public.guard_phone_check_in_day() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.absence_reports a where a.person_id = new.worker_id and a.work_date = new.work_date) then
    raise exception 'PCI_REPORTED_ABSENT: this person reported not coming in that day, so their check-in is not recorded'
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.guard_phone_check_in_day() from public, anon, authenticated;
create trigger zz_phone_check_ins_reported_day before insert on public.phone_check_ins
  for each row execute function public.guard_phone_check_in_day();

-- 3. The phone record of a clock-in is not written on a day that carries a report. This is the path of a work order with no
--    area and of a supervisor's approval. A phone record is a write that gives the day its phone hours: a new row, or the phone
--    hours written onto a day the roster keeper had already ticked. That row keeps the tick's source, so the source cannot say it.
create function public.guard_phone_record_day() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.phone_hours is null or (tg_op = 'UPDATE' and old.phone_hours is not null
      and (old.status = 'present' or new.source <> 'phone_check_in')) then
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
revoke all on function public.guard_phone_record_day() from public, anon, authenticated;
create trigger zz_attendance_days_reported_day before insert or update on public.attendance_days
  for each row execute function public.guard_phone_record_day();
