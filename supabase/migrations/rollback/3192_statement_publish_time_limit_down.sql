-- Rollback of 3192: publication uses the time limit of the API role again.
alter function public.publish_erp_financial_statements(uuid,uuid,uuid) reset statement_timeout;
notify pgrst, 'reload schema';
