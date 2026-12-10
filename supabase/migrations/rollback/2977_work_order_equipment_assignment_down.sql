-- Reverse 2977_work_order_equipment_assignment.sql: the assignment record and the unit's two client facts.
drop policy if exists work_order_equipment_delete on public.work_order_equipment;
drop policy if exists work_order_equipment_update on public.work_order_equipment;
drop policy if exists work_order_equipment_insert on public.work_order_equipment;
drop policy if exists work_order_equipment_select on public.work_order_equipment;
drop table if exists public.work_order_equipment;
drop function if exists public.check_work_order_equipment();
alter table public.equipment_assets drop column if exists client_pass_status;
alter table public.equipment_assets drop column if exists client_ref;
