-- Rollback of 3286: dp_cost_fuel answers with no row again (3271). No table changed.
create or replace function public.dp_cost_fuel(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
