-- 3192: publication has its own time limit. The API's 8 s limit stopped every publication of a full catalogue.
-- PostgREST applies a function's own statement_timeout to the call. A later "create or replace" without the setting
-- removes it without a warning, so this test holds the setting on the newest definition.
begin;
create extension if not exists pgtap;
select plan(3);

select ok((select proconfig @> array['statement_timeout=30s'] from pg_proc
  where oid='public.publish_erp_financial_statements(uuid,uuid,uuid)'::regprocedure),
  'SPT-01 publication may run for 30 s');
select ok((select prosecdef and proconfig @> array['search_path=public, pg_temp'] from pg_proc
  where oid='public.publish_erp_financial_statements(uuid,uuid,uuid)'::regprocedure),
  'SPT-02 publication keeps its owner rights and fixed search path');
select ok(has_function_privilege('service_role','public.publish_erp_financial_statements(uuid,uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.publish_erp_financial_statements(uuid,uuid,uuid)','execute')
  and not has_function_privilege('anon','public.publish_erp_financial_statements(uuid,uuid,uuid)','execute'),
  'SPT-03 only the service role may publish');

select * from finish();
rollback;
