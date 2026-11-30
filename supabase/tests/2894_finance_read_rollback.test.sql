begin;
create extension if not exists pgtap;
select no_plan();
create temp table s26_definitions as
select p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition,
       p.proacl::text as acl,p.proowner
from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
('get_project_finances','project_mapped_actuals_all','project_mapped_actuals','project_budget_positions',
 'cost_attribution_project_actuals_scoped','equipment_charge_project_actuals_scoped');
select is((select count(*)::int from s26_definitions),6,'AC-S26-ROLLBACK six reader definitions captured');
\ir ../migrations/rollback/2894_finance_read_shared_inputs_down.sql
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}',true);
create temp table s26_rollback_project as select id from projects where org_id=public.auth_org_id() order by id limit 1;
select lives_ok($$select get_project_finances((select id from s26_rollback_project))$$,'AC-S26-ROLLBACK original finance reader executes');
select lives_ok($$select * from project_budget_positions(null)$$,'AC-S26-ROLLBACK original budget positions execute');
select lives_ok($$select * from project_mapped_actuals((select id from s26_rollback_project),null)$$,'AC-S26-ROLLBACK original project actuals execute');
select lives_ok($$select * from project_mapped_actuals_all(null)$$,'AC-S26-ROLLBACK original organisation actuals execute');
select lives_ok($$select * from cost_attribution_project_actuals_scoped((select id from s26_rollback_project),null)$$,'AC-S26-ROLLBACK original attribution boundary executes');
select lives_ok($$select * from equipment_charge_project_actuals_scoped((select id from s26_rollback_project),null)$$,'AC-S26-ROLLBACK original equipment boundary executes');
reset role;
\ir ../migrations/2894_finance_read_shared_inputs.sql
select results_eq(
 $$select p.oid::regprocedure::text,pg_get_functiondef(p.oid),p.proacl::text,p.proowner from pg_proc p
   join s26_definitions d on d.signature=p.oid::regprocedure::text order by 1$$,
 $$select signature,definition,acl,proowner from s26_definitions order by 1$$,
 'AC-S26-ROLLBACK forward replay restores exact bodies, ownership and grants');
select * from finish();
rollback;
