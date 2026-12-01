-- 2879_stock_on_hand_page_down.sql — reverse 2879: the paged read and its collation go; get_stock_on_hand was never edited.
drop function if exists public.get_stock_on_hand_page(uuid, boolean, text, text, integer, integer);
drop collation if exists public.stock_natural;
