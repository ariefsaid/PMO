-- Rollback of 3151_save_procurement_line_planning.sql: drops the function; no data is touched.
begin;
drop function if exists public.save_procurement_line_planning(jsonb, jsonb, jsonb);
commit;
