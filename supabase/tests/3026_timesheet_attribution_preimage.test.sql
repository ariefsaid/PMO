-- Direct table changes cannot bypass the week RPC's compare-and-swap preimages.
begin;
select plan(13);
insert into organizations (id, name) values ('30250000-0000-0000-0000-000000000001','Timesheet direct guard');
insert into auth.users (id, email) values ('30250000-0000-0000-0000-0000000000a1','ts-guard@example.test'), ('30250000-0000-0000-0000-0000000000a2','ts-finance@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('30250000-0000-0000-0000-0000000000a1','30250000-0000-0000-0000-000000000001','Engineer','ts-guard@example.test','Engineer','active'),
 ('30250000-0000-0000-0000-0000000000a2','30250000-0000-0000-0000-000000000001','Finance','ts-finance@example.test','Finance','active');
insert into projects (id, org_id, name, status) values ('30250000-0000-0000-0000-0000000000d1','30250000-0000-0000-0000-000000000001','Internal','Ongoing Project');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
 ('30250000-0000-0000-0000-000000000701','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-0000000000a1','2026-06-01','Draft'),
 ('30250000-0000-0000-0000-000000000702','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-0000000000a1','2026-06-08','Draft'),
 ('30250000-0000-0000-0000-000000000704','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-0000000000a1','2026-06-16','Draft');
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours, notes) values
 ('30250000-0000-0000-0000-000000000711','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000701','30250000-0000-0000-0000-0000000000d1','2026-06-01',4,'old'),
 ('30250000-0000-0000-0000-000000000712','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000702','30250000-0000-0000-0000-0000000000d1','2026-06-08',2,null),
 ('30250000-0000-0000-0000-000000000714','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000704','30250000-0000-0000-0000-0000000000d1','2026-06-17',2,null);
-- Historical approved work remains correctable by the finance-capable path.
set local session_replication_role = replica;
insert into cost_disciplines (id,org_id,code,name) values
 ('30250000-0000-0000-0000-000000000501','30250000-0000-0000-0000-000000000001','TSC','Civil');
insert into timesheets (id,org_id,user_id,week_start_date,status) values
 ('30250000-0000-0000-0000-000000000703','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-0000000000a1','2026-06-15','Approved');
insert into timesheet_entries (id,org_id,timesheet_id,project_id,entry_date,hours) values
 ('30250000-0000-0000-0000-000000000713','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000703','30250000-0000-0000-0000-0000000000d1','2026-06-15',3);
set local session_replication_role = origin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"30250000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$ select public.set_cost_attribution('timesheet_entry',array['30250000-0000-0000-0000-000000000713']::uuid[],null,null) $$,
 '22023',null,'Legacy timesheet attribution requires a preimage');
select throws_ok($$ select public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000713","timesheet_id":"30250000-0000-0000-0000-000000000703","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-15","hours":2,"notes":null,"work_order_id":null,"discipline_id":null}]',null,'30250000-0000-0000-0000-000000000501') $$,
 '40001',null,'A stale hours snapshot is refused');
select throws_ok($$ select public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000713"}]',null,null) $$,
 '22023',null,'Incomplete snapshots are refused');
select is(public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000713","timesheet_id":"30250000-0000-0000-0000-000000000703","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-15","hours":3,"notes":null,"work_order_id":null,"discipline_id":null}]',null,'30250000-0000-0000-0000-000000000501'),1,'Finance can correct approved time with a current snapshot');
select throws_ok($$ select public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000713","timesheet_id":"30250000-0000-0000-0000-000000000703","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-15","hours":3,"notes":null,"work_order_id":null,"discipline_id":null}]',null,null) $$,
 '40001',null,'A stale attribution cannot overwrite a correction');
select ok(not has_function_privilege('anon','public.set_timesheet_attribution_guarded(jsonb,uuid,uuid)','EXECUTE'),'Anonymous cannot call the guarded RPC');
set local request.jwt.claims = '{"sub":"30250000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok($$ select public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000713","timesheet_id":"30250000-0000-0000-0000-000000000703","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-15","hours":3,"notes":null,"work_order_id":null,"discipline_id":"30250000-0000-0000-0000-000000000501"}]',null,null) $$,
 '42501',null,'The owner cannot correct approved time');
select is(public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000711","timesheet_id":"30250000-0000-0000-0000-000000000701","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":4,"notes":"old","work_order_id":null,"discipline_id":null}]',null,'30250000-0000-0000-0000-000000000501'),1,'The owner can correct their Draft');
select throws_ok($$ select public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000711","timesheet_id":"30250000-0000-0000-0000-000000000701","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":4,"notes":"old","work_order_id":null,"discipline_id":"30250000-0000-0000-0000-000000000501"},{"id":"30250000-0000-0000-0000-000000000712","timesheet_id":"30250000-0000-0000-0000-000000000702","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-08","hours":9,"notes":null,"work_order_id":null,"discipline_id":null}]',null,null) $$,'40001',null,'One stale snapshot refuses the entire batch');
select is((select discipline_id from timesheet_entries where id='30250000-0000-0000-0000-000000000711'),'30250000-0000-0000-0000-000000000501'::uuid,'A refused batch leaves the other entry unchanged');
select throws_ok($$ select public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000999","timesheet_id":"30250000-0000-0000-0000-000000000701","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":4,"notes":null,"work_order_id":null,"discipline_id":null}]',null,null) $$,'P0002',null,'A missing or foreign entry is absent');
select throws_ok($$ select public.set_timesheet_attribution_guarded('[{"id":"30250000-0000-0000-0000-000000000711","timesheet_id":"30250000-0000-0000-0000-000000000701","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":4,"notes":"old","work_order_id":null,"discipline_id":"30250000-0000-0000-0000-000000000501"},{"id":"30250000-0000-0000-0000-000000000711","timesheet_id":"30250000-0000-0000-0000-000000000701","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":4,"notes":"old","work_order_id":null,"discipline_id":"30250000-0000-0000-0000-000000000501"}]',null,null) $$,'22023',null,'Duplicate ids are refused');
reset role;
select is((select count(*)::int from public.audit_events where action='cost_attribution.set' and entity_id='30250000-0000-0000-0000-000000000713'),1,'The successful finance correction is audited once');
select * from finish();
rollback;
