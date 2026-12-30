-- reverse 3183_work_order_types_and_line_columns.sql
update public.record_history_config set captured = captured - 'short_name' - 'work_order_type_id' where table_name = 'work_orders';
drop function if exists public.set_work_order_type_short_name(uuid, uuid, text, boolean, boolean);
drop trigger if exists work_orders_type_live on public.work_orders;
drop function if exists public.check_work_order_type_live();
drop index if exists public.work_orders_type_idx;
alter table public.work_orders drop constraint if exists work_orders_type_same_org, drop constraint if exists work_orders_short_name_len;
alter table public.work_orders drop column if exists work_order_type_id, drop column if exists short_name;
drop table if exists public.dsr_line_columns;
drop function if exists public.dsr_line_columns_guard();
drop table if exists public.work_order_types;
