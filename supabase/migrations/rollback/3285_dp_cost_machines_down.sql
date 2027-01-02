-- Rollback of 3285: dp_cost_machines answers with no row again (3271), and the three internal reads go. Roll 3287 and 3286 back first,
-- because they read them. No table changed.
create or replace function public.dp_cost_machines(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
drop function public.dp_machine_days(uuid, uuid[], date, date);
drop function public.dp_live_bills(uuid, uuid[], uuid[], uuid[]);
drop function public.dp_live_payments(uuid, uuid[], uuid[]);
