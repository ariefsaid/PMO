-- 3084: the waiting list of the accounting sync returns the same rows with and without the index of failed rows.
-- Migration under test: 3084_outbox_failed_rows_index.sql.
begin;
create extension if not exists pgtap;
select plan(5);

insert into organizations (id, name, default_currency) values
  ('30840000-0000-0000-0000-000000000001', '3084 org', 'IDR'),
  ('30840000-0000-0000-0000-000000000002', '3084 other org', 'IDR');
set local session_replication_role = replica;
insert into external_command_outbox (org_id, domain, pmo_record_id, idempotency_key, external_tier, operation, state, attempt_count, created_at, updated_at, reconcile_after, payload)
select ('30840000-0000-0000-0000-00000000000' || (1 + g % 2))::uuid, 'procurement', 'rec' || g, 'key' || g, 'erpnext',
       case when g % 11 = 0 then 'transition' else 'create' end,
       (array['confirmed', 'failed', 'pending', 'committed', 'committing', 'quarantined', 'held', 'confirmed', 'failed', 'failed'])[1 + g % 10],
       g % 7, now() - (g % 60) * interval '1 hour', now() - (g % 40) * interval '1 minute',
       case when g % 6 = 0 then now() - interval '1 hour' end, '{}'::jsonb
  from generate_series(1, 600) g;
set local session_replication_role = origin;
analyze external_command_outbox;

select ok(exists (select 1 from pg_indexes where indexname = 'external_command_outbox_failed_idx'
                    and indexdef like '%(org_id) WHERE (state = ''failed''::text)%'), 'the index holds the failed rows by organisation');

set local enable_indexscan = off; set local enable_bitmapscan = off; set local enable_indexonlyscan = off;
create temp table seq_candidates as select id from outbox_reconcile_candidates('30840000-0000-0000-0000-000000000001');
create temp table seq_retry as select outbox_retry_pending as id from outbox_retry_pending('30840000-0000-0000-0000-000000000001');
set local enable_indexscan = on; set local enable_bitmapscan = on; set local enable_indexonlyscan = on; set local enable_seqscan = off;
select is((select coalesce(array_agg(id order by id), '{}') from outbox_reconcile_candidates('30840000-0000-0000-0000-000000000001')),
          (select coalesce(array_agg(id order by id), '{}') from seq_candidates), 'the waiting list holds the same rows when the indexes are used');
select is((select coalesce(array_agg(x order by x), '{}') from outbox_retry_pending('30840000-0000-0000-0000-000000000001') x),
          (select coalesce(array_agg(id order by id), '{}') from seq_retry), 'the list of rows waiting out their delay is the same');
select ok((select count(*) from seq_candidates) > 0 and (select count(*) from seq_retry) > 0, 'both lists have rows, so the comparison means something');
select ok(not exists (select 1 from outbox_reconcile_candidates('30840000-0000-0000-0000-000000000001') c where c.org_id <> '30840000-0000-0000-0000-000000000001'),
          'no row of another organisation is returned');
select * from finish();
rollback;
