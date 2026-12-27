-- Removes the 3114 calendar read. calendar_tasks (3094) is unchanged.
drop function if exists public.calendar_tasks_compact(date, date, uuid);
