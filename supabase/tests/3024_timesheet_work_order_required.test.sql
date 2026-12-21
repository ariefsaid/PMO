-- The guard covers direct writes, the week RPC and submission without rewriting history.
begin;
select plan(21);
insert into organizations (id, name) values
 ('30240000-0000-0000-0000-000000000001','SPK requirement A'),
 ('30240000-0000-0000-0000-000000000002','SPK requirement B');
insert into auth.users (id, email) values
 ('30240000-0000-0000-0000-0000000000a1','spk-eng@example.test'),
 ('30240000-0000-0000-0000-0000000000b1','spk-foreign@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('30240000-0000-0000-0000-0000000000a1','30240000-0000-0000-0000-000000000001','Engineer','spk-eng@example.test','Engineer','active'),
 ('30240000-0000-0000-0000-0000000000b1','30240000-0000-0000-0000-000000000002','Foreign','spk-foreign@example.test','Engineer','active');
insert into projects (id, org_id, name, status) values
 ('30240000-0000-0000-0000-0000000000d1','30240000-0000-0000-0000-000000000001','With orders','Ongoing Project'),
 ('30240000-0000-0000-0000-0000000000d4','30240000-0000-0000-0000-000000000001','Cancelled orders only','Ongoing Project'),
 ('30240000-0000-0000-0000-0000000000d2','30240000-0000-0000-0000-000000000001','Internal','Ongoing Project'),
 ('30240000-0000-0000-0000-0000000000d3','30240000-0000-0000-0000-000000000002','Foreign','Ongoing Project');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
 ('30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000a1','2026-06-01','Draft'),
 ('30240000-0000-0000-0000-000000000702','30240000-0000-0000-0000-000000000002','30240000-0000-0000-0000-0000000000b1','2026-06-01','Draft');
-- This historical project-level entry predates its project's work order.
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours) values
 ('30240000-0000-0000-0000-000000000711','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-0000000000d1','2026-06-01',4);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
 ('30240000-0000-0000-0000-000000000401','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000d1','Draft SPK','Draft',100,'exclusive',0),
 ('30240000-0000-0000-0000-000000000409','30240000-0000-0000-0000-000000000002','30240000-0000-0000-0000-0000000000d3','Foreign SPK','Draft',100,'exclusive',0);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, cancelled_at) values
 ('30240000-0000-0000-0000-000000000402','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000d1','Cancelled beside draft','Cancelled',100,'exclusive',0,now()),
 ('30240000-0000-0000-0000-000000000403','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000d4','Cancelled one','Cancelled',100,'exclusive',0,now()),
 ('30240000-0000-0000-0000-000000000404','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000d4','Cancelled two','Cancelled',100,'exclusive',0,now());
set local role authenticated;
set local request.jwt.claims = '{"sub":"30240000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*)::int from timesheet_entries where id='30240000-0000-0000-0000-000000000711'),1,'Historical project-level row remains readable');
select throws_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours) values
 ('30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-0000000000d1','2026-06-02',3) $$,
 '23514',null,'Direct insert requires an SPK when a draft and a cancelled SPK are linked');
select throws_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000701','2026-06-01',
 '[{"is_new":true,"project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-02","hours":3,"work_order_id":null,"discipline_id":null}]') $$,
 '23514',null,'Week save requires an SPK');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000701','2026-06-01',
 '[{"is_new":true,"project_id":"30240000-0000-0000-0000-0000000000d2","entry_date":"2026-06-02","hours":3,"work_order_id":null,"discipline_id":null}]') $$,
 'A project without orders still accepts project-level time');
select throws_ok($$ update timesheet_entries set hours=5 where id='30240000-0000-0000-0000-000000000711' $$,
 '23514',null,'A historical row must be attributed before an edit');
select throws_ok($$ select public.transition_timesheet('30240000-0000-0000-0000-000000000701','Submitted') $$,
 '23514',null,'A historical unattributed row prevents submission');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000701','2026-06-01',
 '[{"id":"30240000-0000-0000-0000-000000000711","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":4,"notes":null,"work_order_id":"30240000-0000-0000-0000-000000000401","discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":4,"original_notes":null}]') $$,
 'A historical row can be attributed without replacing it');
select is((select hours from timesheet_entries where id='30240000-0000-0000-0000-000000000711'),4::numeric,'Attribution preserves historical hours and id');
select lives_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours,work_order_id) values
 ('30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-0000000000d1','2026-06-03',2,'30240000-0000-0000-0000-000000000401') $$,
 'An attributed row is accepted');
select throws_ok($$ update timesheet_entries set work_order_id=null where id='30240000-0000-0000-0000-000000000711' $$,
 '23514',null,'An existing row cannot clear its required SPK');
select throws_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours,work_order_id) values
 ('30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-0000000000d1','2026-06-04',2,'30240000-0000-0000-0000-000000000409') $$,
 '23514',null,'A foreign work order remains forbidden');
select throws_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours) values
 ('30240000-0000-0000-0000-000000000002','30240000-0000-0000-0000-000000000702','30240000-0000-0000-0000-0000000000d3','2026-06-04',2) $$,
 '42501',null,'A foreign insert is rejected without exposing the foreign project work-order state');
select throws_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000702','2026-06-01','[]') $$,
 '42501',null,'Another tenant sheet remains protected');
select lives_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours) values
 ('30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-0000000000d4','2026-06-04',2) $$,
 'Direct project-level time is allowed when all work orders are cancelled');
select throws_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours,work_order_id) values
 ('30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-0000000000d4','2026-06-05',2,'30240000-0000-0000-0000-000000000403') $$,
 '23514','COST_WO_CANCELLED: the work order is cancelled','New time cannot be assigned to a cancelled order');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000701','2026-06-01',
 '[{"is_new":true,"project_id":"30240000-0000-0000-0000-0000000000d4","entry_date":"2026-06-05","hours":3,"work_order_id":null,"discipline_id":null}]') $$,
 'Week save permits project-level hours when all work orders are cancelled');
select is((select sum(hours) from timesheet_entries where project_id='30240000-0000-0000-0000-0000000000d4' and work_order_id is null),5::numeric,
 'Both entries remain at project level');
select throws_ok($$ update timesheets set status='Submitted' where id='30240000-0000-0000-0000-000000000701' $$,
 '42501',null,'Direct status updates still cannot submit a week');
select lives_ok($$ select public.transition_timesheet('30240000-0000-0000-0000-000000000701','Submitted') $$,
 'A week with project-level hours on an all-cancelled project can be submitted');
select is((select status::text from timesheets where id='30240000-0000-0000-0000-000000000701'),'Submitted',
 'The owner submitted the week through the transition procedure');
reset role;
select is((select count(*)::int from timesheet_entries where id='30240000-0000-0000-0000-000000000711'),1,'The migration does not erase historical rows');
select * from finish();
rollback;
