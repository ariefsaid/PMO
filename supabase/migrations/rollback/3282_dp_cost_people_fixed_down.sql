-- Rollback of 3282: dp_cost_people gets the empty contract body of 3271 back and dp_people_places goes. Run the rollbacks of 3284 and 3283 first.
-- No table changed.
create or replace function public.dp_cost_people(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
drop function if exists public.dp_people_places(uuid, uuid[], date, date);
