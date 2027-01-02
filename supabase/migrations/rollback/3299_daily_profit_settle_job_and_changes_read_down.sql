-- Rollback of 3299: the nightly job goes, and daily_profit_settle_all and daily_profit_changes get the bodies of 3271 back. No table changed.
select cron.unschedule('daily-profit-settle') where exists (select 1 from cron.job where jobname = 'daily-profit-settle');
create or replace function public.daily_profit_settle_all() returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$ begin return 0; end $$;
create or replace function public.daily_profit_changes(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.dp_may_read((p ->> 'project_id')::uuid) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  return '[]'::jsonb;
end $$;
