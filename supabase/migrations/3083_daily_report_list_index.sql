-- 3083_daily_report_list_index.sql: the daily report list reads its newest page from an index.
-- The list shows live reports, newest work date first, and ended with a sort of the whole organisation (about 20 ms with 20,000 reports, the
-- same plan at any filter). An index in that order lets the database stop after the first page (under 1 ms). No row and no order changes.
-- Rollback: rollback/3083_daily_report_list_index_down.sql.
create index if not exists daily_site_reports_org_date_idx
  on public.daily_site_reports (org_id, work_date desc, id desc) where archived_at is null;
