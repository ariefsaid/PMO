-- Owner ruling 22 Dec 2026 (3044): a Draft row may be saved without its SPK. Submission, every other status and a cancelled SPK keep the refusal.
begin;
select plan(38);
insert into organizations (id, name) values
 ('30240000-0000-0000-0000-000000000001','SPK requirement A'),
 ('30240000-0000-0000-0000-000000000002','SPK requirement B');
insert into auth.users (id, email) values
 ('30240000-0000-0000-0000-0000000000a1','spk-eng@example.test'),
 ('30240000-0000-0000-0000-0000000000b1','spk-foreign@example.test'),
 ('30240000-0000-0000-0000-0000000000a2','spk-admin@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('30240000-0000-0000-0000-0000000000a1','30240000-0000-0000-0000-000000000001','Engineer','spk-eng@example.test','Engineer','active'),
 ('30240000-0000-0000-0000-0000000000b1','30240000-0000-0000-0000-000000000002','Foreign','spk-foreign@example.test','Engineer','active'),
 ('30240000-0000-0000-0000-0000000000a2','30240000-0000-0000-0000-000000000001','Admin','spk-admin@example.test','Admin','active');
insert into projects (id, org_id, name, status) values
 ('30240000-0000-0000-0000-0000000000d1','30240000-0000-0000-0000-000000000001','With orders','Ongoing Project'),
 ('30240000-0000-0000-0000-0000000000d4','30240000-0000-0000-0000-000000000001','Cancelled orders only','Ongoing Project'),
 ('30240000-0000-0000-0000-0000000000d2','30240000-0000-0000-0000-000000000001','Internal','Ongoing Project'),
 ('30240000-0000-0000-0000-0000000000d3','30240000-0000-0000-0000-000000000002','Foreign','Ongoing Project');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
 ('30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000a1','2026-06-01','Draft'),
 ('30240000-0000-0000-0000-000000000702','30240000-0000-0000-0000-000000000002','30240000-0000-0000-0000-0000000000b1','2026-06-01','Draft'),
 ('30240000-0000-0000-0000-000000000703','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000a1','2026-06-08','Draft'),
 ('30240000-0000-0000-0000-000000000704','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000a1','2026-06-15','Submitted'),
 ('30240000-0000-0000-0000-000000000705','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000a1','2026-06-22','Approved'),
 ('30240000-0000-0000-0000-000000000706','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-0000000000a1','2026-06-29','Rejected');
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
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours, work_order_id) values
 ('30240000-0000-0000-0000-000000000741','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000704','30240000-0000-0000-0000-0000000000d1','2026-06-15',2,'30240000-0000-0000-0000-000000000401'),
 ('30240000-0000-0000-0000-000000000751','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000705','30240000-0000-0000-0000-0000000000d1','2026-06-22',2,'30240000-0000-0000-0000-000000000401'),
 ('30240000-0000-0000-0000-000000000761','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000706','30240000-0000-0000-0000-0000000000d1','2026-06-29',2,'30240000-0000-0000-0000-000000000401');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30240000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*)::int from timesheet_entries where id='30240000-0000-0000-0000-000000000711'),1,'Historical project-level row remains readable');
select lives_ok($$ insert into timesheet_entries (id,org_id,timesheet_id,project_id,entry_date,hours) values
 ('30240000-0000-0000-0000-000000000721','30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000703','30240000-0000-0000-0000-0000000000d1','2026-06-08',3) $$,
 'A Draft row without an SPK saves by direct insert');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000703','2026-06-08',
 '[{"is_new":true,"id":"30240000-0000-0000-0000-000000000722","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-09","hours":3,"work_order_id":null,"discipline_id":null}]') $$,
 'A Draft row without an SPK saves through the week save');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000703','2026-06-08',
 '[{"id":"30240000-0000-0000-0000-000000000722","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-09","hours":6,"notes":null,"work_order_id":null,"discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":3,"original_notes":null}]') $$,
 'An edit of a Draft row without an SPK saves');
select is((select hours from timesheet_entries where id='30240000-0000-0000-0000-000000000722'),6::numeric,'The edit changed the hours');
select throws_ok($$ select public.transition_timesheet('30240000-0000-0000-0000-000000000703','Submitted') $$,
 '23514','Pilih SPK. Proyek ini memakai SPK.','Submit is refused while a row has no SPK');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000703','2026-06-08',
 '[{"is_new":true,"id":"30240000-0000-0000-0000-000000000723","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-10","hours":2,"work_order_id":"30240000-0000-0000-0000-000000000401","discipline_id":null}]') $$,
 'A row with its SPK saves beside the rows without one');
select throws_ok($$ select public.transition_timesheet('30240000-0000-0000-0000-000000000703','Submitted') $$,
 '23514','Pilih SPK. Proyek ini memakai SPK.','Submit is still refused when only some rows have no SPK');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000701','2026-06-01',
 '[{"is_new":true,"project_id":"30240000-0000-0000-0000-0000000000d2","entry_date":"2026-06-02","hours":3,"work_order_id":null,"discipline_id":null}]') $$,
 'A project without orders still accepts project-level time');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000701','2026-06-01',
 '[{"id":"30240000-0000-0000-0000-000000000711","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":5,"notes":null,"work_order_id":null,"discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":4,"original_notes":null}]') $$,
 'A historical Draft row can be edited before it is attributed');
select throws_ok($$ select public.transition_timesheet('30240000-0000-0000-0000-000000000701','Submitted') $$,
 '23514',null,'A historical unattributed row prevents submission');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000701','2026-06-01',
 '[{"id":"30240000-0000-0000-0000-000000000711","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":4,"notes":null,"work_order_id":"30240000-0000-0000-0000-000000000401","discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":5,"original_notes":null}]') $$,
 'A historical row can be attributed without replacing it');
select is((select hours from timesheet_entries where id='30240000-0000-0000-0000-000000000711'),4::numeric,'Attribution preserves historical hours and id');
select lives_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours,work_order_id) values
 ('30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000701','30240000-0000-0000-0000-0000000000d1','2026-06-03',2,'30240000-0000-0000-0000-000000000401') $$,
 'An attributed row is accepted');
-- Row security hides other sheets from a direct update, so the trusted-writer path proves the trigger.
reset role;
select throws_ok($$ update timesheet_entries set work_order_id=null where id='30240000-0000-0000-0000-000000000741' $$,
 '23514','Pilih SPK. Proyek ini memakai SPK.','A submitted entry cannot lose its SPK');
select throws_ok($$ update timesheet_entries set work_order_id=null where id='30240000-0000-0000-0000-000000000751' $$,
 '23514','Pilih SPK. Proyek ini memakai SPK.','An approved entry cannot lose its SPK');
select throws_ok($$ update timesheet_entries set timesheet_id='30240000-0000-0000-0000-000000000704', entry_date='2026-06-17' where id='30240000-0000-0000-0000-000000000721' $$,
 '23514','Pilih SPK. Proyek ini memakai SPK.','A row without an SPK cannot move into a submitted week');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30240000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$ select public.transition_timesheet('30240000-0000-0000-0000-000000000706','Draft') $$,
 'A rejected week returns to Draft');
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000706','2026-06-29',
 '[{"id":"30240000-0000-0000-0000-000000000761","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-29","hours":2,"notes":null,"work_order_id":null,"discipline_id":null,"original_work_order_id":"30240000-0000-0000-0000-000000000401","original_discipline_id":null,"original_hours":2,"original_notes":null}]') $$,
 'A row of the returned week can lose its SPK while it is a Draft');
select throws_ok($$ select public.transition_timesheet('30240000-0000-0000-0000-000000000706','Submitted') $$,
 '23514','Pilih SPK. Proyek ini memakai SPK.','The returned week is refused at submit without its SPK');
select throws_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours) values
 ('30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000704','30240000-0000-0000-0000-0000000000d1','2026-06-16',1) $$,
 '23514','Pilih SPK. Proyek ini memakai SPK.','An entry without an SPK is refused on a submitted sheet');
select throws_ok($$ insert into timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours) values
 ('30240000-0000-0000-0000-000000000001','30240000-0000-0000-0000-000000000705','30240000-0000-0000-0000-0000000000d1','2026-06-23',1) $$,
 '23514','Pilih SPK. Proyek ini memakai SPK.','An entry without an SPK is refused on an approved sheet');
select throws_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000704','2026-06-15',
 '[{"is_new":true,"project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-16","hours":1,"work_order_id":null,"discipline_id":null}]') $$,
 'P0001',null,'The week save still refuses a submitted sheet');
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
set local request.jwt.claims = '{"sub":"30240000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.work_order_cost_amounts('30240000-0000-0000-0000-0000000000d1')
            where source='timesheet_entry' and record_id in ('30240000-0000-0000-0000-000000000721','30240000-0000-0000-0000-000000000722')
              and (amount is not null or reason = 'counted')), 0,
 'A Draft entry without an SPK is not counted in any work order cost');
select is((select count(*)::int from public.work_order_cost_amounts('30240000-0000-0000-0000-0000000000d1')
            where source='timesheet_entry' and record_id='30240000-0000-0000-0000-000000000722' and work_order_id is null), 1,
 'The project cost lists that draft only as unattributed hours without an amount');
set local request.jwt.claims = '{"sub":"30240000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$ select public.save_timesheet_week('30240000-0000-0000-0000-000000000703','2026-06-08',
 '[{"id":"30240000-0000-0000-0000-000000000721","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-08","hours":3,"notes":null,"work_order_id":"30240000-0000-0000-0000-000000000401","discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":3,"original_notes":null},
  {"id":"30240000-0000-0000-0000-000000000722","project_id":"30240000-0000-0000-0000-0000000000d1","entry_date":"2026-06-09","hours":6,"notes":null,"work_order_id":"30240000-0000-0000-0000-000000000401","discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":6,"original_notes":null}]') $$,
 'The SPK can be chosen later on the saved rows');
select lives_ok($$ select public.transition_timesheet('30240000-0000-0000-0000-000000000703','Submitted') $$,
 'Submit works after the SPK is chosen');
reset role;
select is((select count(*)::int from timesheet_entries where id='30240000-0000-0000-0000-000000000711'),1,'The migration does not erase historical rows');
select * from finish();
rollback;
