-- Rollback of 3307: the index goes. No row and no function changed.
drop index if exists public.attendance_days_waiting_idx;
