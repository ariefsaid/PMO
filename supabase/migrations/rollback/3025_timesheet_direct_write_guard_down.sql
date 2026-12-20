-- Roll back callers together with this change: old direct updates and deletes become available again.
drop function if exists public.save_timesheet_entries_batch(jsonb);
drop trigger if exists a1_timesheet_direct_mutation on public.timesheet_entries;
drop function if exists public.guard_timesheet_direct_mutation();
