-- Rollback of 3289: the empty body of 3271 comes back and the helpers go. No table changed.
create or replace function public.dp_cost_materials(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
drop function if exists public.dp_direct_goods(uuid, uuid[], date, date, boolean);
drop function if exists public.dp_goods_cost(uuid, uuid[], uuid[], date, date);
drop function if exists public.dp_goods_purchases(uuid, uuid[], uuid[]);
