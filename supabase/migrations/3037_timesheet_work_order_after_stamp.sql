-- The stamp runs before the guards that read NEW.org_id; the work-order guard keeps its
-- precedence over the direct-mutation guard. Trigger names only: bodies, events, timing,
-- enable state and privileges are unchanged.
-- Rollback: supabase/migrations/rollback/3037_timesheet_work_order_after_stamp_down.sql
alter trigger a0_timesheet_work_order_required on public.timesheet_entries
  rename to timesheet_entries_stamp_org_id_1_work_order_required;
alter trigger a1_timesheet_direct_mutation on public.timesheet_entries
  rename to timesheet_entries_stamp_org_id_2_direct_mutation;
