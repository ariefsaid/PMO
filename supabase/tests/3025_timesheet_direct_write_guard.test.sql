-- Direct table changes cannot bypass the week RPC's compare-and-swap preimages.
begin;
select plan(16);
insert into organizations (id, name) values ('30250000-0000-0000-0000-000000000001','Timesheet direct guard');
insert into auth.users (id, email) values ('30250000-0000-0000-0000-0000000000a1','ts-guard@example.test'), ('30250000-0000-0000-0000-0000000000a2','ts-finance@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('30250000-0000-0000-0000-0000000000a1','30250000-0000-0000-0000-000000000001','Engineer','ts-guard@example.test','Engineer','active'),
 ('30250000-0000-0000-0000-0000000000a2','30250000-0000-0000-0000-000000000001','Finance','ts-finance@example.test','Finance','active');
insert into projects (id, org_id, name, status) values ('30250000-0000-0000-0000-0000000000d1','30250000-0000-0000-0000-000000000001','Internal','Ongoing Project');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
 ('30250000-0000-0000-0000-000000000701','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-0000000000a1','2026-06-01','Draft'),
 ('30250000-0000-0000-0000-000000000702','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-0000000000a1','2026-06-08','Draft'),
 ('30250000-0000-0000-0000-000000000704','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-0000000000a1','2026-06-22','Draft');
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours, notes) values
 ('30250000-0000-0000-0000-000000000711','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000701','30250000-0000-0000-0000-0000000000d1','2026-06-01',4,'old'),
 ('30250000-0000-0000-0000-000000000712','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000702','30250000-0000-0000-0000-0000000000d1','2026-06-08',2,null),
 ('30250000-0000-0000-0000-000000000714','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000704','30250000-0000-0000-0000-0000000000d1','2026-06-23',2,null);
-- Historical approved work remains correctable by the finance-capable path.
set local session_replication_role = replica;
insert into cost_disciplines (id,org_id,code,name) values
 ('30250000-0000-0000-0000-000000000501','30250000-0000-0000-0000-000000000001','TSC','Civil');
insert into timesheets (id,org_id,user_id,week_start_date,status) values
 ('30250000-0000-0000-0000-000000000703','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-0000000000a1','2026-06-15','Approved');
insert into timesheet_entries (id,org_id,timesheet_id,project_id,entry_date,hours) values
 ('30250000-0000-0000-0000-000000000713','30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000703','30250000-0000-0000-0000-0000000000d1','2026-06-15',3);
set local session_replication_role = origin;
-- Test-only fixture adapter supplies the observed row to the guarded RPC.
create function pg_temp.attribute_timesheet(p_source text, p_ids uuid[], p_work_order uuid, p_discipline uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_entries jsonb;
begin
  select jsonb_agg(jsonb_build_object('id',e.id,'timesheet_id',e.timesheet_id,
    'project_id',e.project_id,'entry_date',e.entry_date,'hours',e.hours,'notes',e.notes,
    'work_order_id',e.work_order_id,'discipline_id',e.discipline_id)) into v_entries
  from public.timesheet_entries e where e.id = any(p_ids);
  return public.set_timesheet_attribution_guarded(v_entries,p_work_order,p_discipline);
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"30250000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok($$ update public.timesheet_entries set hours=8 where id='30250000-0000-0000-0000-000000000711' $$,
 '42501',null,'Direct update is refused without a preimage');
select throws_ok($$ delete from public.timesheet_entries where id='30250000-0000-0000-0000-000000000711' $$,
 '42501',null,'Direct delete is refused without a preimage');
select throws_ok($$ insert into public.timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours)
 values ('30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000701','30250000-0000-0000-0000-0000000000d1','2026-06-01',9)
 on conflict (timesheet_id,project_id,entry_date,work_order_id,discipline_id) do update set hours=excluded.hours $$,
 '42501',null,'Direct upsert cannot overwrite an existing cell');
select lives_ok($$ insert into public.timesheet_entries (org_id,timesheet_id,project_id,entry_date,hours)
 values ('30250000-0000-0000-0000-000000000001','30250000-0000-0000-0000-000000000701','30250000-0000-0000-0000-0000000000d1','2026-06-02',1) $$,
 'Direct creation of a distinct cell remains available');
select throws_ok($$ select public.save_timesheet_entries_batch('[
 {"timesheet_id":"30250000-0000-0000-0000-000000000701","week_start_date":"2026-06-01","upserts":[{"id":"30250000-0000-0000-0000-000000000711","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":5,"notes":"new","work_order_id":null,"discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":4,"original_notes":"old"}]},
 {"timesheet_id":"30250000-0000-0000-0000-000000000702","week_start_date":"2026-06-08","upserts":[{"id":"30250000-0000-0000-0000-000000000712","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-08","hours":3,"notes":null,"work_order_id":null,"discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":9,"original_notes":null}]}]') $$,
 '40001',null,'A stale second sheet aborts the entire guarded batch');
select is((select hours from timesheet_entries where id='30250000-0000-0000-0000-000000000711'),4::numeric,'A failed batch leaves the first sheet unchanged');
select lives_ok($$ select public.save_timesheet_entries_batch('[{"timesheet_id":"30250000-0000-0000-0000-000000000704","upserts":[
 {"id":"30250000-0000-0000-0000-000000000714","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-23","hours":3,"notes":null,"work_order_id":null,"discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":2,"original_notes":null}]}]') $$,
 'The batch uses the stored week, including a historical non-Monday week');
select is((select hours from timesheet_entries where id='30250000-0000-0000-0000-000000000714'),3::numeric,
 'The non-Monday sheet is updated using its real week');
select lives_ok($$ select public.save_timesheet_week('30250000-0000-0000-0000-000000000701','2026-06-01',
 '[{"id":"30250000-0000-0000-0000-000000000711","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":6,"notes":"new","work_order_id":null,"discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":4,"original_notes":"old"}]') $$,
 'The owner can update a Draft using a valid preimage');
select throws_ok($$ select public.save_timesheet_week('30250000-0000-0000-0000-000000000701','2026-06-01',
 '[{"delete":true,"id":"30250000-0000-0000-0000-000000000711","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","original_work_order_id":null,"original_discipline_id":null,"original_hours":4,"original_notes":"old"}]') $$,
 '40001',null,'A stale preimage cannot delete the updated cell');
select is((select hours from timesheet_entries where id='30250000-0000-0000-0000-000000000711'),6::numeric,'The newer hours remain after the stale delete');
select lives_ok($$ select public.save_timesheet_week('30250000-0000-0000-0000-000000000701','2026-06-01',
 '[{"delete":true,"id":"30250000-0000-0000-0000-000000000711","project_id":"30250000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","original_work_order_id":null,"original_discipline_id":null,"original_hours":6,"original_notes":"new"}]') $$,
 'The owner can delete with the current preimage');
select is((select count(*)::int from timesheet_entries where id='30250000-0000-0000-0000-000000000711'),0,'The guarded delete removes the intended cell');
select ok(not has_function_privilege('anon','public.save_timesheet_entries_batch(jsonb)','EXECUTE'),'Anonymous callers cannot use the batch helper');
set local request.jwt.claims = '{"sub":"30250000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(pg_temp.attribute_timesheet('timesheet_entry',array['30250000-0000-0000-0000-000000000713']::uuid[],null,
 '30250000-0000-0000-0000-000000000501'),1,'Finance retains its authorized approved-time attribution correction');
reset role;
select is((select discipline_id from timesheet_entries where id='30250000-0000-0000-0000-000000000713'),
 '30250000-0000-0000-0000-000000000501'::uuid,'The authorized correction reaches the same historical entry');
select * from finish();
rollback;
