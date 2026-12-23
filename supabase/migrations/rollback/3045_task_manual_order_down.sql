-- Rollback of 3045_task_manual_order.sql: drops the function and the column; every hand-set order is lost.
begin;
drop function if exists public.reorder_tasks(uuid[]);
update public.record_history_config set omit_cols = array_remove(omit_cols, 'sort_order') where entity_type = 'task';
alter table public.tasks drop column if exists sort_order;
commit;
