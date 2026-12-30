-- Rollback of 3148: a rename saved under the added key is removed first (the foreign key would refuse the delete otherwise).
delete from public.org_terminology where term_key = 'workOrderPlan';
delete from public.org_term_keys where term_key = 'workOrderPlan';
