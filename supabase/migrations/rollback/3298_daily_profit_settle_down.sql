-- Rollback of 3298: daily_profit_settle gets the body of 3271 back, and the hours of a day write no audit row. No table changed.
create or replace function public.daily_profit_settle(p_org uuid, p_from date, p_to date) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$ begin return 0; end $$;
drop trigger if exists organizations_audit_equipment_working_hours on public.organizations;
