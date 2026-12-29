-- 3144_finance_report_one_read_down.sql: reverse of 3144. The three separate reads were not changed, so nothing is restored.
-- Put the earlier app version back first: the report calls this function.
drop function public.management_pack_earned_billed();
