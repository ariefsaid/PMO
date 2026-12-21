-- Require a work order on new or edited timesheet cells when the project has any linked order.
-- Existing entries are untouched; a historical project-level entry can be read or deleted, but
-- must be attributed before it is edited or its Draft sheet is submitted. All order statuses count.
-- Rollback: supabase/migrations/rollback/3024_timesheet_work_order_required_down.sql
create function public.require_timesheet_work_order() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Let RLS reject a foreign or unauthenticated direct write without revealing
  -- whether that organisation has work orders. Trusted background writers still
  -- receive the same invariant, and the week RPC has already resolved its org.
  if current_setting('role', true) in ('anon', 'authenticated')
     and (auth.uid() is null or new.org_id is distinct from public.auth_org_id()) then
    return new;
  end if;
  if new.work_order_id is null and exists (
    select 1 from public.work_orders w where w.org_id = new.org_id and w.project_id = new.project_id
  ) then
    raise exception 'Pilih SPK. Proyek ini memakai SPK.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.require_timesheet_work_order() from public, anon, authenticated;
create trigger a0_timesheet_work_order_required before insert or update on public.timesheet_entries
  for each row execute function public.require_timesheet_work_order();

-- Submitted history is not rewritten. This applies only when a sheet enters Submitted.
create function public.require_timesheet_work_orders_to_submit() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'Submitted' and old.status is distinct from new.status and exists (
    select 1 from public.timesheet_entries e
     where e.timesheet_id = new.id and e.org_id = new.org_id and e.work_order_id is null
       and exists (select 1 from public.work_orders w where w.org_id = e.org_id and w.project_id = e.project_id)
  ) then
    raise exception 'Pilih SPK. Proyek ini memakai SPK.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.require_timesheet_work_orders_to_submit() from public, anon, authenticated;
create trigger a0_timesheet_work_orders_to_submit before update of status on public.timesheets
  for each row execute function public.require_timesheet_work_orders_to_submit();
