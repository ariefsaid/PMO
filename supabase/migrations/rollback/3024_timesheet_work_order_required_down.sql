-- No existing entry is changed by 3024; rollback only removes its guards.
drop trigger if exists a0_timesheet_work_orders_to_submit on public.timesheets;
drop function if exists public.require_timesheet_work_orders_to_submit();
drop trigger if exists a0_timesheet_work_order_required on public.timesheet_entries;
drop function if exists public.require_timesheet_work_order();
