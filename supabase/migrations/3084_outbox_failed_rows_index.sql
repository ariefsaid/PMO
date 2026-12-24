-- 3084_outbox_failed_rows_index.sql: the accounting sync finds the failed rows of its waiting list through an index.
-- The sync reads its waiting list (outbox_reconcile_candidates, outbox_retry_pending) up to five times a minute. The existing partial index covers
-- pending, committing, committed, quarantined and held rows. The list also asks for failed rows, so the database read every row of the organisation
-- (about 14 ms with 6,000 rows, 24 ms with 60,000). A small index of the failed rows lets it combine the two indexes (about 1 ms and 2 ms).
-- The functions and the rows they return do not change.
-- Rollback: rollback/3084_outbox_failed_rows_index_down.sql.
create index if not exists external_command_outbox_failed_idx
  on public.external_command_outbox (org_id) where state = 'failed';
