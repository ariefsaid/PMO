-- 2957_stock_item_needs_heat_number.sql — #3292 (map #3277): the material master carries a "needs heat number" flag.
-- A yes/no mark on each material: a receipt of it asks for the heat number that traces the steel back to its mill
-- certificate. Default false, so every existing item reads exactly as it does today; nothing else changes.
-- Write rights are the sibling item columns' (0412, 1029, 1305, 1590): authenticated may insert and update this one
-- column. Row security is unchanged — who may write an item row is still decided by the existing policies.
-- Reversal: rollback/2957_stock_item_needs_heat_number_down.sql.
alter table public.stock_items add column needs_heat_number boolean not null default false;
grant insert (needs_heat_number) on public.stock_items to authenticated;
grant update (needs_heat_number) on public.stock_items to authenticated;
