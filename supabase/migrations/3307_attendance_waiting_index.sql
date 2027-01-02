-- 3307_attendance_waiting_index.sql — an index of the attendance that waits for approval.
-- Daily profit asks for it three times: the waiting cost of people (3283), the state of each day (3292) and the records of a day. A month of a large
-- organisation has some 80,000 approved rows and a few waiting ones, and without this index each of these questions reads all of them.
-- A row leaves the index when it is approved, so the index stays small.
-- Test: supabase/tests/3307_daily_profit_speed.test.sql. Rollback: rollback/3307_attendance_waiting_index_down.sql.
create index attendance_days_waiting_idx on public.attendance_days (org_id, work_date)
  where status = 'present' and submitted_at is not null and approved_at is null;
