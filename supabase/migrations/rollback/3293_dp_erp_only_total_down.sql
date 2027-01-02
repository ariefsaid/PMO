-- Rollback of 3293: dp_erp_only_total get the bodies of 3271 back. No table changed.
create or replace function public.dp_erp_only_total(p_org uuid, p_project uuid, p_from date, p_to date) returns table (amount numeric, as_of date)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
