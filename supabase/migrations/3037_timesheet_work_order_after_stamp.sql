-- The work-order guard reads NEW.org_id, so fire it after timesheet_entries_stamp_org_id.
-- Trigger name only: body, events, timing, enable state and privileges are unchanged.
-- Rollback: supabase/migrations/rollback/3037_timesheet_work_order_after_stamp_down.sql
alter trigger a0_timesheet_work_order_required on public.timesheet_entries
  rename to timesheet_entries_zz_work_order_required;
