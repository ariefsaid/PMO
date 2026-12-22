-- Restores the 3024 body: every row needs an SPK. Draft rows saved without one in the meantime
-- stay, and the next edit of such a row is refused until its SPK is chosen.
create or replace function public.require_timesheet_work_order() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if current_setting('role', true) in ('anon', 'authenticated')
     and (auth.uid() is null or new.org_id is distinct from public.auth_org_id()) then
    return new;
  end if;
  if new.work_order_id is null and exists (
    select 1 from public.work_orders w where w.org_id = new.org_id and w.project_id = new.project_id
      and w.status is distinct from 'Cancelled'
  ) then
    raise exception 'Pilih SPK. Proyek ini memakai SPK.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.require_timesheet_work_order() from public, anon, authenticated;
