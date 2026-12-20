-- The composite cell key, legacy callers, stale editors, and authorization of week saves.
begin;
select plan(53);
insert into organizations (id, name) values
 ('30220000-0000-0000-0000-000000000001','Row Key A'),
 ('30220000-0000-0000-0000-000000000002','Row Key B');
insert into auth.users (id, email) values
 ('30220000-0000-0000-0000-0000000000a1','row-key-a@example.com'),
 ('30220000-0000-0000-0000-0000000000a2','row-key-other@example.com'),
 ('30220000-0000-0000-0000-0000000000a3','row-key-fin@example.com'),
 ('30220000-0000-0000-0000-0000000000b1','row-key-b@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('30220000-0000-0000-0000-0000000000a1','30220000-0000-0000-0000-000000000001','Engineer','row-key-a@example.com','Engineer','active'),
 ('30220000-0000-0000-0000-0000000000a2','30220000-0000-0000-0000-000000000001','Other','row-key-other@example.com','Engineer','active'),
 ('30220000-0000-0000-0000-0000000000a3','30220000-0000-0000-0000-000000000001','Finance','row-key-fin@example.com','Finance','active'),
 ('30220000-0000-0000-0000-0000000000b1','30220000-0000-0000-0000-000000000002','Foreign','row-key-b@example.com','Engineer','active');
insert into projects (id, org_id, name, status) values
 ('30220000-0000-0000-0000-0000000000d1','30220000-0000-0000-0000-000000000001','Site','Ongoing Project'),
 ('30220000-0000-0000-0000-0000000000d2','30220000-0000-0000-0000-000000000002','Foreign site','Ongoing Project'),
 ('30220000-0000-0000-0000-0000000000d3','30220000-0000-0000-0000-000000000001','Internal site','Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
 ('30220000-0000-0000-0000-000000000401','30220000-0000-0000-0000-000000000001','30220000-0000-0000-0000-0000000000d1','Order 1','Issued',100,'exclusive',0),
 ('30220000-0000-0000-0000-000000000402','30220000-0000-0000-0000-000000000001','30220000-0000-0000-0000-0000000000d1','Order 2','Issued',100,'exclusive',0),
 ('30220000-0000-0000-0000-000000000409','30220000-0000-0000-0000-000000000002','30220000-0000-0000-0000-0000000000d2','Foreign order','Issued',100,'exclusive',0);
insert into cost_disciplines (id, org_id, code, name) values
 ('30220000-0000-0000-0000-000000000501','30220000-0000-0000-0000-000000000001','RKA','Civil'),
 ('30220000-0000-0000-0000-000000000502','30220000-0000-0000-0000-000000000001','RKB','Piping');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
 ('30220000-0000-0000-0000-000000000701','30220000-0000-0000-0000-000000000001','30220000-0000-0000-0000-0000000000a1','2026-06-01','Draft'),
 ('30220000-0000-0000-0000-000000000702','30220000-0000-0000-0000-000000000001','30220000-0000-0000-0000-0000000000a2','2026-06-01','Draft'),
 ('30220000-0000-0000-0000-000000000703','30220000-0000-0000-0000-000000000001','30220000-0000-0000-0000-0000000000a1','2026-06-08','Draft');
insert into timesheet_entries (id, org_id, timesheet_id, project_id, entry_date, hours) values
 ('30220000-0000-0000-0000-000000000799','30220000-0000-0000-0000-000000000001',
 '30220000-0000-0000-0000-000000000702','30220000-0000-0000-0000-0000000000d3','2026-06-01',7);
set local role authenticated;
set local request.jwt.claims = '{"sub":"30220000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"is_new":true,"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":2,"work_order_id":"30220000-0000-0000-0000-000000000401","discipline_id":"30220000-0000-0000-0000-000000000501"},
 {"is_new":true,"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":3,"work_order_id":"30220000-0000-0000-0000-000000000402","discipline_id":"30220000-0000-0000-0000-000000000501"},
 {"is_new":true,"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":4,"work_order_id":"30220000-0000-0000-0000-000000000401","discipline_id":"30220000-0000-0000-0000-000000000502"},
 {"is_new":true,"project_id":"30220000-0000-0000-0000-0000000000d3","entry_date":"2026-06-01","hours":1,"work_order_id":null,"discipline_id":null}]'::jsonb) $$, 'Distinct keys on one day save together');
select is((select count(*)::int from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701'),4,'All four keys are retained');
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"id":"30220000-0000-0000-0000-000000000788","is_new":true,"project_id":"30220000-0000-0000-0000-0000000000d3","entry_date":"2026-06-05","hours":1,"work_order_id":null,"discipline_id":null}]') $$,
 'A new cell can use its client-generated id');
select is((select count(*)::int from timesheet_entries where id='30220000-0000-0000-0000-000000000788'),1,'The generated id is persisted');
-- Remove the extra day before the copy assertions below.
select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"delete":true,"id":"30220000-0000-0000-0000-000000000788","project_id":"30220000-0000-0000-0000-0000000000d3","entry_date":"2026-06-05","original_work_order_id":null,"original_discipline_id":null,"original_hours":1,"original_notes":null}]');
select is((select sum(hours) from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701'),10::numeric,'Hours remain separate');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"is_new":true,"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":9,"work_order_id":"30220000-0000-0000-0000-000000000401","discipline_id":"30220000-0000-0000-0000-000000000501"}]') $$,
 '23505',null,'Retrying an already committed insert refuses to overwrite the cell');
select is((select hours from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-01'
 and work_order_id='30220000-0000-0000-0000-000000000401' and discipline_id='30220000-0000-0000-0000-000000000501'),2::numeric,'Retry leaves saved hours unchanged');
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('id',id,'project_id',project_id,'entry_date',entry_date,'hours',6,'notes',null,
 'work_order_id',null,'discipline_id',null,'original_work_order_id',null,'original_discipline_id',null,
 'original_hours',hours,'original_notes',notes)) from timesheet_entries
 where timesheet_id='30220000-0000-0000-0000-000000000701' and work_order_id is null and discipline_id is null)) $$,'Explicit null key updates the null row');
select is((select count(*)::int from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701'),4,'Null keys do not duplicate');
select is((select hours from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and work_order_id is null and discipline_id is null),6::numeric,'Null row hours updated');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-01","hours":9}]') $$,'40001',null,'Ambiguous legacy save refuses to overwrite an arbitrary row');
select is((select sum(hours) from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701'),15::numeric,'Ambiguous save changes nothing');
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000703','2026-06-08',
 (select jsonb_agg(jsonb_build_object('is_new',true,'project_id',project_id,'entry_date','2026-06-08','hours',hours,'work_order_id',work_order_id,'discipline_id',discipline_id)) from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701')) $$,'Copied rows preserve all keys');
select is((select count(*)::int from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000703'),4,'Copied week has all rows');
select is((select sum(hours) from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000703'),15::numeric,'Copied week retains hours');
select is((select count(*)::int from (
 select project_id, work_order_id, discipline_id, hours from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701'
 except
 select project_id, work_order_id, discipline_id, hours from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000703'
 ) missing),0,'Copied week retains each exact key and its hours');
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-02","hours":4,"work_order_id":"30220000-0000-0000-0000-000000000401","discipline_id":null}]') $$,'Create a singly attributed cell');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-02","hours":5}]') $$,'40001',null,'Legacy save refuses to overwrite the sole matching cell');
select is((select work_order_id from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02'),'30220000-0000-0000-0000-000000000401'::uuid,'Legacy save retains attribution');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"id":"30220000-0000-0000-0000-000000000999","project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-02","hours":5,"work_order_id":null,"discipline_id":null,"original_work_order_id":null,"original_discipline_id":null,"original_hours":5,"original_notes":null}]') $$,'40001',null,'A stale entry id cannot create a row');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-03","hours":5,"work_order_id":"30220000-0000-0000-0000-000000000409","discipline_id":null}]') $$,'23514','COST_WO_PROJECT: the work order belongs to another project','Foreign work order rejected');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000702','2026-06-01','[]') $$,'42501','not authorized','Another user sheet is protected');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-08','[]') $$,'22023',null,'Wrong week rejected');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d2","entry_date":"2026-06-01","hours":1}]') $$,'42501','not authorized','Foreign project rejected');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-09","hours":1}]') $$,'23514',null,'Out of week date rejected');
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01','[]',
 array['30220000-0000-0000-0000-000000000799']::uuid[]) $$, 'Foreign entry id in deletes is ignored');
reset role;
select is((select count(*)::int from timesheet_entries where id='30220000-0000-0000-0000-000000000799'),1,
 'Delete stays pinned to the owner sheet');
set local role authenticated;
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d3","entry_date":"2026-06-03","hours":2,"work_order_id":null,"discipline_id":null},
 {"project_id":"30220000-0000-0000-0000-0000000000d3","entry_date":"2026-06-04","hours":25,"work_order_id":null,"discipline_id":null}]') $$,
 '23514',null,'An invalid later entry rejects the entire save');
select is((select count(*)::int from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-03'),0,
 'The earlier entry is rolled back');
-- An edit sends the persisted id and original key; changing attribution preserves the id.
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('id',id,'project_id',project_id,'entry_date',entry_date,'hours',hours,
 'work_order_id',null,'discipline_id',null,'original_work_order_id',null,'original_discipline_id',null,'original_hours',hours,'original_notes',notes))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02')) $$,
 '40001',null,'A stale original key cannot overwrite the entry');
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('id',id,'project_id',project_id,'entry_date',entry_date,'hours',hours,
 'work_order_id','30220000-0000-0000-0000-000000000402','discipline_id',null,
 'original_work_order_id',work_order_id,'original_discipline_id',discipline_id,'original_hours',hours,'original_notes',notes))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02')) $$,
 'An entry can move to a different attribution');
select is((select work_order_id from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02'),
 '30220000-0000-0000-0000-000000000402'::uuid,'The moved entry carries its new work order');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('id',id,'project_id',project_id,'entry_date',entry_date,'hours',hours,
 'work_order_id','30220000-0000-0000-0000-000000000402','discipline_id','30220000-0000-0000-0000-000000000501',
 'original_work_order_id',work_order_id,'original_discipline_id',discipline_id,'original_hours',hours,'original_notes',notes))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-01'
 and work_order_id='30220000-0000-0000-0000-000000000401' and discipline_id='30220000-0000-0000-0000-000000000501')) $$,
 '23505',null,'Moving onto another key refuses to merge the two cells');
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('delete',true,'id',id,'project_id',project_id,'entry_date',entry_date,
 'original_work_order_id',work_order_id,'original_discipline_id',discipline_id,'original_hours',hours,'original_notes',notes))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-01'
 and work_order_id='30220000-0000-0000-0000-000000000402' and discipline_id='30220000-0000-0000-0000-000000000501')) $$,
 'Deleting one cell succeeds');
select is((select count(*)::int from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-01'),3,
 'Deleting one key leaves its siblings');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d3","entry_date":"2026-06-03","hours":25,"work_order_id":null,"discipline_id":null}]') $$,
 '23514',null,'Hours bounds remain enforced');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"id":"30220000-0000-0000-0000-000000000999","project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-02","hours":5,"work_order_id":null,"discipline_id":null}]') $$,
 '22023',null,'An id requires an original attribution');
reset role;
select ok(exists (select 1 from public.audit_events a join public.timesheet_entries e on e.id=a.entity_id
 where e.timesheet_id='30220000-0000-0000-0000-000000000701' and e.entry_date='2026-06-02'
 and a.action='cost_attribution.set'), 'Attribution changes remain audited');
set local role authenticated;
-- Two editors read the same cell. The second must not overwrite the first editor's hours.
select lives_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('id',id,'project_id',project_id,'entry_date',entry_date,'hours',8,'notes',null,
 'work_order_id',work_order_id,'discipline_id',discipline_id,'original_work_order_id',work_order_id,
 'original_discipline_id',discipline_id,'original_hours',hours,'original_notes',notes))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02')) $$,
 'The first editor updates a cell with its complete preimage');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('id',id,'project_id',project_id,'entry_date',entry_date,'hours',9,'notes',null,
 'work_order_id',work_order_id,'discipline_id',discipline_id,'original_work_order_id',work_order_id,
 'original_discipline_id',discipline_id,'original_hours',4,'original_notes',null))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02')) $$,
 '40001',null,'The second editor cannot overwrite newer hours');
select is((select hours from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-01'
 and work_order_id='30220000-0000-0000-0000-000000000401' and discipline_id='30220000-0000-0000-0000-000000000501'),2::numeric,
 'A sibling remains unchanged after the stale write');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('id',id,'project_id',project_id,'entry_date',entry_date,'hours',9,'notes',null,
 'work_order_id',work_order_id,'discipline_id',discipline_id,'original_work_order_id',work_order_id,
 'original_discipline_id',discipline_id,'original_hours',hours,'original_notes','outdated note'))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02')) $$,
 '40001',null,'A stale note also prevents an update');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01','[]',
 array[(select id from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02')]) $$,
 '40001',null,'A bare legacy deletion fails closed for an owned cell');
select is((select count(*)::int from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02'),1,
 'The unguarded deletion leaves the cell in place');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('delete',true,'id',id,'project_id',project_id,'entry_date',entry_date,
 'original_work_order_id',work_order_id,'original_discipline_id',discipline_id,'original_hours',4,'original_notes',null))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02')) $$,
 '40001',null,'A stale delete cannot remove the newer value');
select is((select hours from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02'),8::numeric,
 'The newer value survives the stale update and delete');
select set_config('test.row_key_original_id', (select id::text from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02'), true);
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 '[{"project_id":"30220000-0000-0000-0000-0000000000d1","entry_date":"2026-06-02","hours":5,"work_order_id":"30220000-0000-0000-0000-000000000401","discipline_id":null}]') $$,
 '40001',null,'An older id-less attribution change cannot create a second cell');
select is((select count(*)::int from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02'),1,'Older caller leaves exactly one cell');
select is((select id::text from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02'),current_setting('test.row_key_original_id'),'Older caller leaves the original id');
select is((select hours from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02'),8::numeric,'Older caller leaves the original hours');
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01',
 (select jsonb_build_array(jsonb_build_object('delete',true,'id',id,'project_id',project_id,'entry_date',entry_date,
 'original_work_order_id','30220000-0000-0000-0000-000000000401','original_discipline_id',null,'original_hours',8,'original_notes',null))
 from timesheet_entries where timesheet_id='30220000-0000-0000-0000-000000000701' and entry_date='2026-06-02')) $$,
 '40001',null,'A stale delete cannot remove a cell moved to another work order');
set local request.jwt.claims = '{"sub":"30220000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01','[]') $$,'42501','not authorized','Finance cannot write a timesheet');
set local request.jwt.claims = '{"sub":"30220000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok($$ select public.save_timesheet_week('30220000-0000-0000-0000-000000000701','2026-06-01','[]') $$,'42501','not authorized','Foreign tenant cannot write a timesheet');
select * from finish();
rollback;
