begin;
select no_plan();
-- Fixtures: the seed organisation (Admin a5, Executive a1, PM a2, Finance a3, Engineer a4) and a second organisation.
insert into organizations (id, name) values ('29090000-0000-0000-0000-000000000002', 'WB Org B');
insert into auth.users (id, email) values ('29090000-0000-0000-0000-0000000000b1', 'wb-b-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29090000-0000-0000-0000-0000000000b1', '29090000-0000-0000-0000-000000000002', 'B Admin', 'wb-b-admin@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('29090000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000001', 'WB Project A', 'Ongoing Project', 'USD', '00000000-0000-0000-0000-0000000000a2'),
  ('29090000-0000-0000-0000-0000000000c2', '29090000-0000-0000-0000-000000000002', 'WB Project B', 'Ongoing Project', 'USD', '29090000-0000-0000-0000-0000000000b1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29090000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', 'WB WO A', 'Issued', 1000, 'exclusive', 0),
  ('29090000-0000-0000-0000-0000000000e2', '29090000-0000-0000-0000-000000000002', '29090000-0000-0000-0000-0000000000c2', 'WB WO B', 'Issued', 1000, 'exclusive', 0);
insert into work_order_areas (id, org_id, code, name, archived_at) values
  ('29090000-0000-0000-0000-000000000a11', '00000000-0000-0000-0000-000000000001', 'N', 'North', null),
  ('29090000-0000-0000-0000-000000000a12', '00000000-0000-0000-0000-000000000001', 'OLD', 'Old area', null),
  ('29090000-0000-0000-0000-000000000a13', '00000000-0000-0000-0000-000000000001', 'UNUSED', 'Unused archived area', null);
insert into work_order_groups (id, org_id, code, name, archived_at) values
  ('29090000-0000-0000-0000-000000000a21', '00000000-0000-0000-0000-000000000001', 'G', 'General', null),
  ('29090000-0000-0000-0000-000000000a22', '00000000-0000-0000-0000-000000000001', 'OLD', 'Old group', null),
  ('29090000-0000-0000-0000-000000000a23', '29090000-0000-0000-0000-000000000002', 'B', 'Other org group', null);
update work_orders set area_id = '29090000-0000-0000-0000-000000000a12', group_id = '29090000-0000-0000-0000-000000000a22'
where id = '29090000-0000-0000-0000-0000000000e1';
-- a live trigger refuses assigning an archived area/group, so archive after the order references them
update work_order_areas set archived_at = now() where id in ('29090000-0000-0000-0000-000000000a12','29090000-0000-0000-0000-000000000a13');
update work_order_groups set archived_at = now() where id = '29090000-0000-0000-0000-000000000a22';
insert into tasks (id, org_id, project_id, work_order_id, name, status, archived_at, tombstoned_at) values
  ('29090000-0000-0000-0000-000000000d01', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', '29090000-0000-0000-0000-0000000000e1', 'Open task', 'To Do', null, null),
  ('29090000-0000-0000-0000-000000000d02', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', '29090000-0000-0000-0000-0000000000e1', 'Done task', 'Done', null, null),
  ('29090000-0000-0000-0000-000000000d03', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', '29090000-0000-0000-0000-0000000000e1', 'Archived task', 'To Do', now(), null),
  ('29090000-0000-0000-0000-000000000d04', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', '29090000-0000-0000-0000-0000000000e1', 'Deleted task', 'To Do', null, now());
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis) values
  ('29090000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', 'WB-1', 'Allocated', 'm', 100, 50, 'unit_rate'),
  ('29090000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', 'WB-2', 'Not allocated', 'm', 100, 70, 'unit_rate'),
  ('29090000-0000-0000-0000-0000000000f3', '29090000-0000-0000-0000-000000000002', '29090000-0000-0000-0000-0000000000c2', 'WB-B', 'Other org', 'm', 100, 90, 'unit_rate');
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('29090000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000e1', '29090000-0000-0000-0000-0000000000f1', 60),
  ('29090000-0000-0000-0000-000000000012', '29090000-0000-0000-0000-000000000002', '29090000-0000-0000-0000-0000000000e2', '29090000-0000-0000-0000-0000000000f3', 10);
-- Acceptances are stated as already confirmed (the confirm workflow is not under test here): triggers off for these rows only.
set local session_replication_role = replica;
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, status, prepared_by, confirmed_by, confirmed_at, confirm_basis) values
  ('29090000-0000-0000-0000-000000000a01', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', '29090000-0000-0000-0000-0000000000e1', '2026-01-10', 'Confirmed', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a5', now(), 'standard'),
  ('29090000-0000-0000-0000-000000000a02', '00000000-0000-0000-0000-000000000001', '29090000-0000-0000-0000-0000000000c1', '29090000-0000-0000-0000-0000000000e1', '2026-01-11', 'Draft', '00000000-0000-0000-0000-0000000000a2', null, null, null),
  ('29090000-0000-0000-0000-000000000a03', '29090000-0000-0000-0000-000000000002', '29090000-0000-0000-0000-0000000000c2', '29090000-0000-0000-0000-0000000000e2', '2026-01-10', 'Confirmed', '29090000-0000-0000-0000-0000000000b1', '29090000-0000-0000-0000-0000000000b1', now(), 'standard');
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity) values
  ('29090000-0000-0000-0000-000000000a01', '29090000-0000-0000-0000-0000000000f1', 40),
  ('29090000-0000-0000-0000-000000000a02', '29090000-0000-0000-0000-0000000000f1', 50),
  ('29090000-0000-0000-0000-000000000a03', '29090000-0000-0000-0000-0000000000f3', 5);
set local session_replication_role = origin;
insert into projects(id,org_id,name,status,currency,project_manager_id) values
 ('29090000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-000000000001','Other manager','Ongoing Project','USD','00000000-0000-0000-0000-0000000000a5');
insert into work_orders(id,org_id,project_id,title,status,order_value,tax_treatment,tax_amount) values
 ('29090000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-000000000001','29090000-0000-0000-0000-0000000000c3','Other manager order','Issued',500,'exclusive',0);
insert into auth.users(id,email) values ('29090000-0000-0000-0000-0000000000b2','orders-field@example.com');
insert into profiles(id,org_id,full_name,email,role,status,built_in_role) values
 ('29090000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-000000000001','Order field','orders-field@example.com','Engineer','active','field_user');
set local session_replication_role = replica;
insert into work_order_billing_steps(org_id,project_id,work_order_id,position,name,started_on,target_days) values
 ('00000000-0000-0000-0000-000000000001','29090000-0000-0000-0000-0000000000c1','29090000-0000-0000-0000-0000000000e1',1,'Late',current_date-10,2),
 ('00000000-0000-0000-0000-000000000001','29090000-0000-0000-0000-0000000000c1','29090000-0000-0000-0000-0000000000e1',2,'Not started',null,2);
insert into work_order_closeout_items(org_id,project_id,work_order_id,position,name,required,target_days,due_on) values
 ('00000000-0000-0000-0000-000000000001','29090000-0000-0000-0000-0000000000c1','29090000-0000-0000-0000-0000000000e1',1,'Late closeout',true,2,current_date-3);
set local session_replication_role = origin;

-- Independent old composition: the same inputs, with the original per-row JS algorithm expressed procedurally.
create function pg_temp.old_progress(p_order uuid) returns numeric language plpgsql stable as $$
declare l record; b record; done numeric; allocated numeric:=0; accepted numeric:=0; priced boolean:=true;
begin
 for l in select * from work_order_lines where work_order_id=p_order order by id loop
  select * into b from boq_items where id=l.boq_item_id;
  if not found then priced:=false; continue; end if;
  select coalesce(sum(al.quantity),0) into done from work_order_acceptances a
    join work_order_acceptance_lines al on al.acceptance_id=a.id
    where a.work_order_id=p_order and a.status='Confirmed' and al.boq_item_id=l.boq_item_id;
  allocated:=allocated+coalesce(b.rate,0)*l.quantity;
  accepted:=accepted+coalesce(b.rate,0)*least(done,l.quantity);
 end loop;
 return case when priced and allocated>0 then accepted/allocated*100 end;
end $$;
create function pg_temp.legacy(p_project uuid,p_billing boolean,p_cost boolean) returns jsonb language sql stable as $$
 with costs as materialized (
  select value row from jsonb_array_elements(case when p_cost then work_order_dashboard_costs(array[p_project]) else '[]'::jsonb end)
 ), old_rows as (
 select w.id,w.created_at,
  (select count(*) from work_order_billing_steps s where s.work_order_id=w.id and w.status='Issued'
    and s.done_on is null and s.skipped_on is null and s.started_on is not null
    and s.target_days is not null and org_today(auth_org_id())-s.started_on>s.target_days)
  +(select count(*) from work_order_closeout_items c where c.work_order_id=w.id and w.status='Issued'
    and c.done_on is null and c.due_on<org_today(auth_org_id())) as late,
  jsonb_build_object('id',w.id,'wo_number',w.wo_number,'title',w.title,'status',w.status,
    'project_id',w.project_id,'project_name',null,'end_date',w.end_date,
    'disciplineIds',coalesce((select jsonb_agg(discipline_id order by first_line) from (
      select b.discipline_id,min(l.id::text) first_line from work_order_lines l join boq_items b on b.id=l.boq_item_id
      where l.work_order_id=w.id and b.discipline_id is not null group by b.discipline_id) ds),'[]'::jsonb),
    'progress',pg_temp.old_progress(w.id),
    'billing',(select jsonb_build_object('currency',b.currency,'invoiced',b.invoiced,'orderNet',b.order_net,'complete',b.figures_complete)
      from work_order_billing b where b.work_order_id=w.id and p_billing),
    'cost',(select jsonb_build_object('currency',c.row->'currency','direct',c.row->'direct','plan',c.row->'plan') from costs c where c.row->>'workOrderId'=w.id::text),
    'openTaskCount',(select count(*) from tasks t where t.work_order_id=w.id and t.project_id=p_project and t.status<>'Done' and t.archived_at is null and t.tombstoned_at is null
      and exists (select 1 from projects p where p.id=p_project)),
    'openSteps',(select count(*) from work_order_billing_steps s where s.work_order_id=w.id and w.status='Issued' and s.done_on is null and s.skipped_on is null)
  ) row from work_orders w where w.project_id=p_project
 ) select jsonb_build_object(
  'rows',coalesce((select jsonb_agg(row||jsonb_build_object('late',late) order by late desc,created_at desc,id) from old_rows),'[]'::jsonb),
  'disciplines',coalesce((select jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name) order by name,code) from cost_disciplines where archived_at is null),'[]'::jsonb),
  'areas',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'code',a.code,'name',a.name,'description',a.description,'archived_at',a.archived_at) order by a.name,a.code)
    from work_order_areas a where a.org_id=auth_org_id() and (a.archived_at is null or exists (select 1 from work_orders w where w.project_id=p_project and w.area_id=a.id))),'[]'::jsonb),
  'groups',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'code',g.code,'name',g.name,'archived_at',g.archived_at) order by g.name,g.code)
    from work_order_groups g where g.org_id=auth_org_id() and (g.archived_at is null or exists (select 1 from work_orders w where w.project_id=p_project and w.group_id=g.id))),'[]'::jsonb),
  'costError',false);
$$;
grant execute on function pg_temp.old_progress(uuid),pg_temp.legacy(uuid,boolean,boolean) to authenticated;

set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(project_orders_table('29090000-0000-0000-0000-0000000000c1'),pg_temp.legacy('29090000-0000-0000-0000-0000000000c1',true,true),'Admin: complete table equals old inputs');
select is(project_orders_table('29090000-0000-0000-0000-0000000000c1',false,false),pg_temp.legacy('29090000-0000-0000-0000-0000000000c1',false,false),'Admin: display flags restrict both money columns');
select is((project_orders_table('29090000-0000-0000-0000-0000000000c1')->'rows'->0->>'openSteps')::int,2,'both open steps counted');
select is((project_orders_table('29090000-0000-0000-0000-0000000000c1')->'rows'->0->>'openTaskCount')::int,1,'open task count excludes done, archived and tombstoned rows');
select ok(exists(select 1 from jsonb_array_elements(project_orders_table('29090000-0000-0000-0000-0000000000c1')->'areas') a where a->>'id'='29090000-0000-0000-0000-000000000a12'),'project board includes a referenced archived area');
select ok(not exists(select 1 from jsonb_array_elements(project_orders_table('29090000-0000-0000-0000-0000000000c1')->'areas') a where a->>'id'='29090000-0000-0000-0000-000000000a13'),'project board omits an unreferenced archived area');
select ok(not exists(select 1 from jsonb_array_elements(project_orders_table('29090000-0000-0000-0000-0000000000c1')->'groups') g where g->>'id'='29090000-0000-0000-0000-000000000a23'),'project board does not expose another organisation''s group');
select is((project_orders_table('29090000-0000-0000-0000-0000000000c1')->'rows'->0->>'late')::int,2,'late step and closeout counted once');
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(project_orders_table('29090000-0000-0000-0000-0000000000c1'),pg_temp.legacy('29090000-0000-0000-0000-0000000000c1',true,true),'PM own: complete parity');
select ok(exists(select 1 from jsonb_array_elements(project_orders_table('29090000-0000-0000-0000-0000000000c1')->'rows') r where r->'billing'<>'null'::jsonb and r->'cost'<>'null'::jsonb),'PM own: billing and cost figures present, not only equal to the old read');
select is(project_orders_table('29090000-0000-0000-0000-0000000000c3',false,false),pg_temp.legacy('29090000-0000-0000-0000-0000000000c3',false,false),'PM other: delivery parity');
select ok(not exists(select 1 from jsonb_array_elements(project_orders_table('29090000-0000-0000-0000-0000000000c3')->'rows') r where r->'billing'<>'null'::jsonb or r->'cost'<>'null'::jsonb),'PM other: caller flags cannot grant money');
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(project_orders_table('29090000-0000-0000-0000-0000000000c1'),pg_temp.legacy('29090000-0000-0000-0000-0000000000c1',true,true),'Finance: complete parity');
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select set_hide_prices_enabled(true);
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(project_orders_table('29090000-0000-0000-0000-0000000000c1',false,false),pg_temp.legacy('29090000-0000-0000-0000-0000000000c1',false,false),'Engineer hidden prices: complete parity');
select ok(not exists(select 1 from jsonb_array_elements(project_orders_table('29090000-0000-0000-0000-0000000000c1')->'rows') r where r->'billing'<>'null'::jsonb or r->'cost'<>'null'::jsonb),'Engineer: forged display flags never grant money');
set local request.jwt.claims='{"sub":"29090000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is(project_orders_table('29090000-0000-0000-0000-0000000000c1',false,false),pg_temp.legacy('29090000-0000-0000-0000-0000000000c1',false,false),'Field role: complete delivery parity');
set local request.jwt.claims='{"sub":"29090000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(project_orders_table('29090000-0000-0000-0000-0000000000c2'),pg_temp.legacy('29090000-0000-0000-0000-0000000000c2',true,true),'Other organisation: own table parity');
select is(project_orders_table('29090000-0000-0000-0000-0000000000c1')->'rows','[]'::jsonb,'Other organisation: no foreign work orders');
reset role;
select is((select prosecdef from pg_proc where oid='public.project_orders_table(uuid,boolean,boolean)'::regprocedure),false,'security invoker');
set local role anon;
select throws_ok($$select project_orders_table('29090000-0000-0000-0000-0000000000c1')$$,'42501',null,'Anonymous is refused');
reset role;
select * from finish();
rollback;

