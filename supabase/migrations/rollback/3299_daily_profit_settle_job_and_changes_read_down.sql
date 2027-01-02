-- Rollback of 3299: the nightly job goes, and daily_profit_settle_all gets the body of 3271 back. No table changed.
select cron.unschedule('daily-profit-settle') where exists (select 1 from cron.job where jobname = 'daily-profit-settle');
create or replace function public.daily_profit_settle_all() returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$ begin return 0; end $$;
