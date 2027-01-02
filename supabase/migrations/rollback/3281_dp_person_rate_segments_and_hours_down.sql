-- Rollback of 3281: the two functions get the empty contract bodies of 3271 back and dp_people_lines goes. Run the rollbacks of 3284, 3283 and 3282 first. No table changed.
create or replace function public.dp_people_hours(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, project_id uuid, work_date date, hours numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
create or replace function public.dp_person_rate_segments(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, valid_from date, valid_to date, basis text, amount numeric, day_hours numeric, month_hours numeric,
                 overtime_multiplier numeric, source text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
drop function if exists public.dp_people_lines(uuid, uuid[], date, date);
