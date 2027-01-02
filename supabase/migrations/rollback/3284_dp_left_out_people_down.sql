-- Rollback of 3284: dp_left_out_people gets the empty contract body of 3271 back. No table changed.
create or replace function public.dp_left_out_people(p_org uuid, p_from date, p_to date)
  returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
