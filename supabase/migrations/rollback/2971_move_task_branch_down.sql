-- Rollback of 2971_move_task_branch.sql: drops the function; no data is touched.
begin;
drop function if exists public.move_task_branch(uuid, jsonb);
commit;
