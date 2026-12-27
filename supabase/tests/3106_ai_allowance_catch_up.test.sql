-- 3106_ai_allowance_catch_up.test.sql — #3805 REQ-38: a missed month is made up on a later night of the first week, and never granted twice.
begin;
create extension if not exists pgtap;
select plan(4);

select is((select schedule from cron.job where jobname = 'plan-monthly-ai-allowance'), '13 1 1-7 * *',
  'REQ-38 the allowance tick runs on each of the first seven days');
select is((select active from cron.job where jobname = 'plan-monthly-ai-allowance'), true, 'the job is active');

-- A first run grants the month. Every later run of the same month grants nothing: the grant is unique per organisation and month.
select public.plan_monthly_ai_allowance_tick('2026-06-01'::date);
select is(public.plan_monthly_ai_allowance_tick('2026-06-03'::date), 0, 'REQ-38 a second run in the same month grants nothing');
select is((select count(*)::int from (select org_id, period from public.org_ai_allowance_grants where period = '2026-06-01' group by 1, 2 having count(*) > 1) d), 0,
  'REQ-38 no organisation has two grants for the month');

select * from finish();
rollback;
