-- Rollback of 3283: dp_cost_people gets the empty contract body of 3271 back. No table changed.
create or replace function public.dp_cost_people(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
