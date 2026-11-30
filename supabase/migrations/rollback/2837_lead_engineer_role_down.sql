create or replace function public.actor_holds_job_role(p_key text) returns boolean
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(public.holds_job_role(auth.uid(), p_key)
                  and public.actor_built_in_role() is not distinct from p_key, false)                     -- mut:rr_held_only
$$;

update public.profiles set built_in_role = 'engineer' where built_in_role = 'lead_engineer';
delete from public.org_role_names where role_key = 'lead_engineer';
delete from public.built_in_role_capabilities where role_key = 'lead_engineer';
delete from public.built_in_roles where key = 'lead_engineer';
