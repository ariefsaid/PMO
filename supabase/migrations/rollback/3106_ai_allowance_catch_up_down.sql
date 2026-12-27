-- Rollback of 3106: the allowance tick runs once a month again.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'plan-monthly-ai-allowance') then
    perform cron.alter_job(job_id := (select jobid from cron.job where jobname = 'plan-monthly-ai-allowance'), schedule := '13 1 1 * *');
  end if;
end $$;
