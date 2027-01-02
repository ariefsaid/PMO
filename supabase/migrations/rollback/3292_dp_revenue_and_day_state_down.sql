-- Rollback of 3292: dp_revenue_days, dp_day_state get the bodies of 3271 back. No table changed.
create or replace function public.dp_revenue_days(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, validated numeric, waiting numeric, foreign_revenue_count integer, no_rate_count integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
create or replace function public.dp_day_state(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, has_validated boolean, pending_reports integer, pending_attendance integer,
                 pending_timesheets integer, pending_machine_use integer, complete boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
