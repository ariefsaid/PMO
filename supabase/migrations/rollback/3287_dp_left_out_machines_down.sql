-- Rollback of 3287: dp_left_out_machines answers with no row again (3271). No table changed.
create or replace function public.dp_left_out_machines(p_org uuid, p_from date, p_to date)
  returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
