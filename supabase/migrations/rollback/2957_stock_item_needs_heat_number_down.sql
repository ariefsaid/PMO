-- 2957_stock_item_needs_heat_number_down.sql
revoke insert (needs_heat_number), update (needs_heat_number) on public.stock_items from authenticated;
alter table public.stock_items drop column needs_heat_number;
