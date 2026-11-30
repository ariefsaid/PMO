-- #1130: the stock on-hand screen, before (get_stock_on_hand: every balance) and after (get_stock_on_hand_page: one page + summary).
-- NOT part of `supabase test db`. LOCAL stack only, on the large-org seed (scripts/perf/large-org-seed.sql + large-org-field-seed.sql), under the lock:
--   scripts/with-db-lock.sh bash -c 'psql "$DB_URL" -f scripts/perf/stock_on_hand_page_explain.sql'
-- Run as a storekeeper-class member: set the JWT claims below to the seed's storekeeper id, then the two reads and the reply size of each.
\timing on
begin;
select set_config('request.jwt.claims', json_build_object('sub', :'storekeeper_id', 'role', 'authenticated')::text, true);
set local role authenticated;
-- reply size (bytes) and rows
select 'before' as read, octet_length(get_stock_on_hand(null, null, false)::text) as bytes, jsonb_array_length(get_stock_on_hand(null, null, false)) as rows;
select 'after, page 1' as read, octet_length(get_stock_on_hand_page(null, false, null, null, 1, 25)::text) as bytes, get_stock_on_hand_page(null, false, null, null, 1, 25)->>'total' as total;
-- time in the database, five of each (read the Execution Time lines)
explain (analyze, buffers) select get_stock_on_hand(null, null, false);
explain (analyze, buffers) select get_stock_on_hand_page(null, false, null, null, 1, 25);
explain (analyze, buffers) select get_stock_on_hand_page(null, false, 'pipa', null, 1, 25);
explain (analyze, buffers) select get_stock_on_hand_page(null, false, null, null, 40, 25);
-- the statement inside the function, to see the plan (run as superuser with the org id of the seed)
rollback;
