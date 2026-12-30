-- Rollback of 3191: the function goes. Screens fall back to the catalogue read.
drop function if exists public.dsr_item_stages(uuid, date);
