-- Conditional budget map writes compare the entire observed category.
begin;
select plan(18);
insert into organizations (id, name) values ('30340000-0000-0000-0000-000000000001','Map A'), ('30340000-0000-0000-0000-000000000002','Map B');
insert into auth.users (id, email) values ('30340000-0000-0000-0000-0000000000a1','map3034a@example.com'), ('30340000-0000-0000-0000-0000000000a2','map3034f@example.com'), ('30340000-0000-0000-0000-0000000000b1','map3034b@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('30340000-0000-0000-0000-0000000000a1','30340000-0000-0000-0000-000000000001','Admin A','map3034a@example.com','Admin','active'),
 ('30340000-0000-0000-0000-0000000000a2','30340000-0000-0000-0000-000000000001','Finance A','map3034f@example.com','Finance','active'),
 ('30340000-0000-0000-0000-0000000000b1','30340000-0000-0000-0000-000000000002','Admin B','map3034b@example.com','Admin','active');
insert into public.budget_category_account_map (id,org_id,category,erp_account,is_push_target) values ('30341111-0000-0000-0000-000000000001','30340000-0000-0000-0000-000000000002','Labor','Other org',false);
set local role authenticated;
set local request.jwt.claims = '{"sub":"30340000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$select public.write_budget_account_map_if_unchanged('Labor','[]','create',null,'Salary',true)$$, 'create from empty category');
select is((select count(*)::int from public.budget_category_account_map where category='Labor' and erp_account='Salary' and is_push_target and updated_by=auth.uid()),1,'create stamps actor and push');
select throws_ok($$select public.write_budget_account_map_if_unchanged('Labor','[]','create',null,'Phantom',false)$$,'40001','budget account mapping changed','phantom insert is stale');
select lives_ok($$select public.write_budget_account_map_if_unchanged('Labor', (select jsonb_agg(jsonb_build_array(id,erp_account,is_push_target) order by id) from public.budget_category_account_map where category='Labor'), 'rename', (select id from public.budget_category_account_map where erp_account='Salary'), 'Wages',null)$$,'rename observed row');
select lives_ok($$select public.write_budget_account_map_if_unchanged('Labor', (select jsonb_agg(jsonb_build_array(id,erp_account,is_push_target) order by id) from public.budget_category_account_map where category='Labor'), 'create',null,'Allowance',false)$$,'create second account');
select throws_ok($$select public.write_budget_account_map_if_unchanged('Labor','[]','rename',null,'Lost',null)$$,'40001','budget account mapping changed','stale rename refused');
select lives_ok($$select public.write_budget_account_map_if_unchanged('Labor', (select jsonb_agg(jsonb_build_array(id,erp_account,is_push_target) order by id) from public.budget_category_account_map where category='Labor'), 'push', (select id from public.budget_category_account_map where erp_account='Allowance'),null,null)$$,'set push');
select is((select count(*)::int from public.budget_category_account_map where category='Labor' and is_push_target and erp_account='Allowance'),1,'push target moved');
select throws_ok($$select public.write_budget_account_map_if_unchanged('Labor', (select jsonb_agg(jsonb_build_array(id,erp_account,not is_push_target) order by id) from public.budget_category_account_map where category='Labor'), 'remove', (select id from public.budget_category_account_map where erp_account='Wages'),null,null)$$,'40001','budget account mapping changed','changed push state is stale');
select lives_ok($$select public.write_budget_account_map_if_unchanged('Labor', (select jsonb_agg(jsonb_build_array(id,erp_account,is_push_target) order by id) from public.budget_category_account_map where category='Labor'), 'remove', (select id from public.budget_category_account_map where erp_account='Wages'),null,null)$$,'remove observed row');
select throws_ok($$select public.write_budget_account_map_if_unchanged('Labor','[]','create',null,'Allowance',false)$$,'40001','budget account mapping changed','absent observation rejects existing row');
select throws_ok($$select public.write_budget_account_map_if_unchanged('Materials','[]','create',null,'Allowance',false)$$,'23505','duplicate key value violates unique constraint "budget_category_account_map_org_id_erp_account_key"','account remains unique across categories');
select throws_ok($$select public.write_budget_account_map_if_unchanged('Labor',(select jsonb_agg(jsonb_build_array(id,erp_account,is_push_target) order by id) from public.budget_category_account_map where category='Labor'),'create',null,'Second push',true)$$,'23505','duplicate key value violates unique constraint "budget_category_account_map_one_push_per_category"','second push remains forbidden');
select throws_ok($$select public.write_budget_account_map_if_unchanged('Materials','[["30341111-0000-0000-0000-000000000002","Removed",false]]','create',null,'New',false)$$,'40001','budget account mapping changed','removed observed row is stale');
set local request.jwt.claims = '{"sub":"30340000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$select public.write_budget_account_map_if_unchanged('Materials','[]','create',null,'Denied',false)$$,'42501','not authorized to write budget account mapping','Finance denied');
set local request.jwt.claims = '{"sub":"30340000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok($$select public.write_budget_account_map_if_unchanged('Labor',(select jsonb_agg(jsonb_build_array(id,erp_account,is_push_target) order by id) from public.budget_category_account_map where category='Labor'),'remove','30341111-0000-0000-0000-000000000001',null,null)$$,'P0002','budget account mapping not found','other org row cannot be addressed');
set local request.jwt.claims = '{"sub":"30340000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.budget_category_account_map where category='Labor' and erp_account='Other org'),1,'other org row remains intact and isolated');
reset role;
select ok(not has_function_privilege('anon','public.write_budget_account_map_if_unchanged(public.budget_category,jsonb,text,uuid,text,boolean)','execute'),'anon cannot execute');
select finish();
rollback;
