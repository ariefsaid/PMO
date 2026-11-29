-- Reverses 2877: the procurement list derives its figures in the browser again.
drop function if exists public.procurement_list_figures(jsonb);
drop function if exists public.procurement_list_page(jsonb, text, text, int, int);
drop function if exists public.procurement_list_rows(jsonb);
