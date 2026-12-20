-- Work-order event reads follow the work-order panel's money scope.
begin;
create extension if not exists pgtap;
select plan(15);
insert into organizations (id,name,built_in_roles_enabled,hide_prices_from_requesters) values
 ('30280000-0000-0000-0000-000000000001','History A',true,true),
 ('30280000-0000-0000-0000-000000000002','History B',true,true);
insert into auth.users (id,email) values
 ('30280000-0000-0000-0000-0000000000a1','3028-admin@example.invalid'),
 ('30280000-0000-0000-0000-0000000000a2','3028-pm@example.invalid'),
 ('30280000-0000-0000-0000-0000000000a3','3028-engineer@example.invalid'),
 ('30280000-0000-0000-0000-0000000000b1','3028-other@example.invalid');
insert into profiles (id,org_id,full_name,email,role,status) values
 ('30280000-0000-0000-0000-0000000000a1','30280000-0000-0000-0000-000000000001','Admin','3028-admin@example.invalid','Admin','active'),
 ('30280000-0000-0000-0000-0000000000a2','30280000-0000-0000-0000-000000000001','PM','3028-pm@example.invalid','Project Manager','active'),
 ('30280000-0000-0000-0000-0000000000a3','30280000-0000-0000-0000-000000000001','Engineer','3028-engineer@example.invalid','Engineer','active'),
 ('30280000-0000-0000-0000-0000000000b1','30280000-0000-0000-0000-000000000002','Other','3028-other@example.invalid','Admin','active');
insert into projects (id,org_id,name,status,project_manager_id) values
 ('30280000-0000-0000-0000-0000000000c1','30280000-0000-0000-0000-000000000001','Managed','Ongoing Project','30280000-0000-0000-0000-0000000000a2'),
 ('30280000-0000-0000-0000-0000000000c2','30280000-0000-0000-0000-000000000001','Other','Ongoing Project','30280000-0000-0000-0000-0000000000a1');
insert into work_orders (id,org_id,project_id,title,status,order_value,tax_treatment,tax_amount,currency) values
 ('30280000-0000-0000-0000-0000000000d1','30280000-0000-0000-0000-000000000001','30280000-0000-0000-0000-0000000000c1','Managed','Draft',100,'exclusive',0,'IDR'),
 ('30280000-0000-0000-0000-0000000000d2','30280000-0000-0000-0000-000000000001','30280000-0000-0000-0000-0000000000c2','Other','Draft',100,'exclusive',0,'IDR');
delete from record_changes where org_id='30280000-0000-0000-0000-000000000001';
insert into record_changes (org_id,entity_type,entity_id,parent_type,parent_id,op,actor_id,changes,currency)
select '30280000-0000-0000-0000-000000000001','work_order',w.id,'project',w.project_id,'update',
 '30280000-0000-0000-0000-0000000000a1',
 '{"closing_value":{"old":100,"new":200},"order_value":{"old":100,"new":200},"tax_amount":{"old":0,"new":20},"tax_rate":{"old":0,"new":10},"currency":{"old":"IDR","new":"USD"},"tax_template":{"old":"A","new":"B"},"tax_treatment":{"old":"exclusive","new":"inclusive"},"status":{"old":"Draft","new":"Issued"},"title":{"old":"Old","new":"New"}}'::jsonb,'USD'
from work_orders w where w.id in ('30280000-0000-0000-0000-0000000000d1','30280000-0000-0000-0000-0000000000d2');
insert into record_changes (org_id,entity_type,entity_id,parent_type,parent_id,op,changes,currency) values
 ('30280000-0000-0000-0000-000000000001','work_order','30280000-0000-0000-0000-0000000000d1','project','30280000-0000-0000-0000-0000000000c1','update', '{"order_value":{"old":200,"new":300}}','IDR');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30280000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok((select changes ? 'order_value' and currency='USD' from list_record_history('work_order','30280000-0000-0000-0000-0000000000d1') where source='change' and changes ? 'status'), 'Admin retains money');
select ok((select changes ? 'order_value' from record_changes where entity_id='30280000-0000-0000-0000-0000000000d1' and changes ? 'status'), 'Admin direct read retains money');
set local request.jwt.claims = '{"sub":"30280000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select ok((select changes ? 'order_value' from list_record_history('work_order','30280000-0000-0000-0000-0000000000d1') where source='change' and changes ? 'status'), 'PM retains managed project money');
select ok((select not (changes ?| array['order_value','tax_amount','tax_rate','currency','tax_template','tax_treatment','closing_value']) and currency is null from list_record_history('work_order','30280000-0000-0000-0000-0000000000d2') where source='change' and changes ? 'status'), 'PM other project masks money');
select ok((select changes ? 'status' and changes ? 'title' and actor_id='30280000-0000-0000-0000-0000000000a1' from list_record_history('work_order','30280000-0000-0000-0000-0000000000d2') where source='change' and changes ? 'status'), 'PM other project keeps event and actor');
select ok((select not (changes ? 'order_value') and currency is null from list_record_history('project','30280000-0000-0000-0000-0000000000c2',true) where entity_type='work_order'), 'Project child uses same scope');
select ok((select not (changes ? 'order_value') and currency is null from record_changes where entity_id='30280000-0000-0000-0000-0000000000d2'), 'Direct read uses same scope');
set local request.jwt.claims = '{"sub":"30280000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select ok((select not (changes ?| array['order_value','tax_amount','tax_rate','currency','tax_template','tax_treatment','closing_value']) and currency is null from list_record_history('work_order','30280000-0000-0000-0000-0000000000d1') where source='change' and changes ? 'status'), 'Engineer masks money');
select is((select count(*)::int from list_record_history('work_order','30280000-0000-0000-0000-0000000000d1') where source='change'),1,'Engineer sees no money-only event');
select ok((select changes ? 'status' and actor_id='30280000-0000-0000-0000-0000000000a1' from list_record_history('work_order','30280000-0000-0000-0000-0000000000d1') where source='change' and changes ? 'status'), 'Engineer keeps status and actor');
select ok((select not (changes ? 'order_value') and currency is null from list_record_history('project','30280000-0000-0000-0000-0000000000c1',true) where entity_type='work_order'), 'Engineer project child masks money');
select ok((select not (changes ? 'order_value') and currency is null from record_changes where entity_id='30280000-0000-0000-0000-0000000000d1' and changes ? 'status'), 'Engineer direct read masks money');
reset role;
update organizations set hide_prices_from_requesters=false where id='30280000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"30280000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select ok((select not (changes ? 'order_value') from list_record_history('work_order','30280000-0000-0000-0000-0000000000d1') where source='change' and changes ? 'status'), 'Engineer scope holds with setting off');
set local request.jwt.claims = '{"sub":"30280000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from list_record_history('work_order','30280000-0000-0000-0000-0000000000d1')),0,'Other tenant gets no history');
select is((select count(*)::int from record_changes where entity_id='30280000-0000-0000-0000-0000000000d1' and changes ? 'status'),0,'Other tenant gets no direct events');
select * from finish();
rollback;
