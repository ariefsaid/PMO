-- The monthly assistant allowance ran once, at 01:13 on the 1st. A tick that failed that night left the month without its grant (#3805, REQ-38).
-- The tick now runs on each of the first seven days. It grants a month once: the grant row is unique per (organisation, month) and the
-- second run finds it and skips (plans_monthly_credits.test.sql). So a missed run is made up on the next night and nothing is granted twice.
-- An organisation that takes a plan with an allowance in those seven days gets that month's grant on the next night: it is the same grant it
-- would have had on the 1st had the plan been in place. After the 7th a missed month is not made up automatically.
-- Test: supabase/tests/3106_ai_allowance_catch_up.test.sql. Rollback: rollback/3106_ai_allowance_catch_up_down.sql.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'plan-monthly-ai-allowance') then
    perform cron.alter_job(job_id := (select jobid from cron.job where jobname = 'plan-monthly-ai-allowance'), schedule := '13 1 1-7 * *');
  end if;
end $$;
