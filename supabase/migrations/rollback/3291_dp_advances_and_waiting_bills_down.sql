-- Rollback of 3291: the empty bodies of 3271 come back. No table changed.
create or replace function public.dp_waiting_bills(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, rental_bills_waiting integer, bills_without_day integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
create or replace function public.dp_unsettled_advances(p_org uuid, p_project uuid) returns table (currency text, advance_count integer, outstanding numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
