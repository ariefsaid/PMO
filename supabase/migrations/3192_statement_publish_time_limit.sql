-- 3192: give the publication of financial statements its own time limit.
-- Publication checks every report of the catalogue in one call, unchanged reports included. With 4,592 reports the checks
-- alone need more than the 8 s that the API role allows, so the database cancelled every publication and the statements
-- stayed at their last published state. PostgREST applies a function's own statement_timeout to the call.
-- 30 s: the sweep tries a failed publication twice inside its 75 s stage. All checks, rights and grants stay as they are.
-- Test: supabase/tests/3192_statement_publish_time_limit.test.sql. Rollback: rollback/3192_statement_publish_time_limit_down.sql.
alter function public.publish_erp_financial_statements(uuid,uuid,uuid) set statement_timeout = '30s';
notify pgrst, 'reload schema';
