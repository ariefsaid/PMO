-- A row without an SPK may be saved while its week is still a Draft, so the SPK can be chosen later.
-- Every other status keeps the refusal, and submission still refuses a week with such a row (3024).
-- The parent row is read FOR SHARE: a concurrent submit waits for this write, and a write that
-- starts after the submit sees the new status and is refused.
-- Rollback: supabase/migrations/rollback/3044_timesheet_draft_without_work_order_down.sql
create or replace function public.require_timesheet_work_order() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status public.timesheet_status;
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
      and w.status is distinct from 'Cancelled'
  ) then
    select t.status into v_status from public.timesheets t
     where t.id = new.timesheet_id and t.org_id = new.org_id for share;
    if v_status is distinct from 'Draft' then
      raise exception 'Pilih SPK. Proyek ini memakai SPK.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.require_timesheet_work_order() from public, anon, authenticated;
