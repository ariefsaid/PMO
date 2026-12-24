-- Restores the 0074 body of stamp_org_id (search path as set by 2690).
create or replace function public.stamp_org_id() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth_org_id() is not null
     and (new.org_id is null or new.org_id = '00000000-0000-0000-0000-000000000001') then
    new.org_id := auth_org_id();
  end if;
  return new;
end $$;
