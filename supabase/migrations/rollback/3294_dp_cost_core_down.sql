-- Rollback of 3294: dp_cost_core, dp_day_figures get the bodies of 3271 back. No table changed.
create or replace function public.dp_cost_core(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
create or replace function public.dp_day_figures(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, working boolean, state text, cost_incomplete boolean, revenue_missing_count integer,
                 failed boolean, revenue_validated numeric, revenue_waiting numeric, fixed numeric, variable numeric, unused numeric,
                 estimate numeric, pending numeric, profit numeric, expected_profit numeric, counted boolean, by_group jsonb)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
drop function if exists public.dp_day_rows(uuid, uuid[], date, date, boolean);
