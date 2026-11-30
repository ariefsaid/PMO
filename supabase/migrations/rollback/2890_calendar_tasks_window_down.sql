-- Undo 2890: the calendar goes back to the paged table read (the client change is reverted with it).
drop function if exists public.calendar_tasks(date, date, uuid);
