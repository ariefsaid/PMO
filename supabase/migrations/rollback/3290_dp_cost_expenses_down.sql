-- Rollback of 3290: the empty body of 3271 comes back and the rules of linked lines and of purchases with a cost go. No table changed.
create or replace function public.dp_cost_expenses(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
drop function if exists public.dp_lines_paid_by_purchase(uuid, uuid[], date, date);
drop function if exists public.dp_purchases_with_cost(uuid, uuid[], date);
