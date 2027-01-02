-- Rollback of 3288: the empty body of 3271 comes back and the helpers go. Roll 3289 to 3291 back first. No table changed.
create or replace function public.dp_cost_subcontract(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
drop function if exists public.dp_certificate_work(uuid, uuid[]);
drop function if exists public.dp_vendor_work(uuid, uuid[], date, date, uuid[], uuid[]);
drop function if exists public.dp_vendor_lines(uuid, uuid[], date, date, uuid[], uuid[]);
drop function if exists public.dp_bills(uuid, uuid[]);
drop function if exists public.dp_cost_fold(public.dp_cost_row[]);
drop function if exists public.dp_cost_entry(uuid, date, text, text, text, text, numeric, numeric, numeric, integer);
