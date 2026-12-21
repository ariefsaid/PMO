-- Conditional interval writes compare complete observations under locks; no database run is implied.
begin;
create extension if not exists pgtap;
select plan(41);
insert into organizations (id,name,default_currency) values
 ('30310000-0000-0000-0000-000000000001','Interval A','IDR'),
 ('30310000-0000-0000-0000-000000000002','Interval B','IDR');
insert into auth.users (id,email) values
 ('30310000-0000-0000-0000-000000000011','interval-admin@example.com'),
 ('30310000-0000-0000-0000-000000000012','interval-engineer@example.com'),
 ('30310000-0000-0000-0000-000000000013','interval-other@example.com');
insert into profiles (id,org_id,full_name,email,role,status) values
 ('30310000-0000-0000-0000-000000000011','30310000-0000-0000-0000-000000000001','Admin','interval-admin@example.com','Admin','active'),
 ('30310000-0000-0000-0000-000000000012','30310000-0000-0000-0000-000000000001','Engineer','interval-engineer@example.com','Engineer','active'),
 ('30310000-0000-0000-0000-000000000013','30310000-0000-0000-0000-000000000002','Other','interval-other@example.com','Admin','active');
insert into people (id,org_id,kind,code,name) values
 ('30310000-0000-0000-0000-000000000021','30310000-0000-0000-0000-000000000001','own','I1','Worker');
insert into auth.users (id,email) values
 ('30310000-0000-0000-0000-000000000014','interval-field@example.com'),
 ('30310000-0000-0000-0000-000000000015','interval-disabled@example.com');
insert into profiles (id,org_id,full_name,email,role,status,built_in_role) values
 ('30310000-0000-0000-0000-000000000014','30310000-0000-0000-0000-000000000001','Field','interval-field@example.com','Engineer','active','field_user'),
 ('30310000-0000-0000-0000-000000000015','30310000-0000-0000-0000-000000000001','Disabled','interval-disabled@example.com','Admin','disabled',null);
create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
 select set_config('request.jwt.claims',json_build_object('sub',p_uid,'role','authenticated')::text,true)
$$;
select ok(not has_function_privilege('authenticated','public.labour_conditional_interval_gate()','EXECUTE'),
 'Only the interval writers can call the internal gate on behalf of a member');
select ok(not has_function_privilege('anon','public.labour_conditional_interval_gate()','EXECUTE'),
 'Anonymous calls cannot use the interval gate');
select ok(not has_function_privilege('anon','public.save_labour_rate_if_current(jsonb, jsonb)','EXECUTE'), 'Anonymous calls cannot use save_labour_rate_if_current');
select ok(not has_function_privilege('anon','public.end_labour_rate_if_current(jsonb, date, jsonb)','EXECUTE'), 'Anonymous calls cannot use end_labour_rate_if_current');
select ok(not has_function_privilege('anon','public.archive_labour_rate_if_current(jsonb, jsonb)','EXECUTE'), 'Anonymous calls cannot use archive_labour_rate_if_current');
select ok(not has_function_privilege('anon','public.save_labour_assignment_if_current(jsonb, jsonb)','EXECUTE'), 'Anonymous calls cannot use save_labour_assignment_if_current');
select ok(not has_function_privilege('anon','public.end_labour_assignment_if_current(jsonb, date, jsonb)','EXECUTE'), 'Anonymous calls cannot use end_labour_assignment_if_current');
select ok(not has_function_privilege('anon','public.archive_labour_assignment_if_current(jsonb, jsonb)','EXECUTE'), 'Anonymous calls cannot use archive_labour_assignment_if_current');
set local role authenticated;
select pg_temp.act_as('30310000-0000-0000-0000-000000000014');
select throws_ilike($$select public.save_labour_rate_if_current(null,null)$$,
 'LIGHT_ACCOUNT%', 'Field account is refused before save_labour_rate_if_current reads any data');
select throws_ilike($$select public.end_labour_rate_if_current(null,null,null)$$,
 'LIGHT_ACCOUNT%', 'Field account is refused before end_labour_rate_if_current reads any data');
select throws_ilike($$select public.archive_labour_rate_if_current(null,null)$$,
 'LIGHT_ACCOUNT%', 'Field account is refused before archive_labour_rate_if_current reads any data');
select throws_ilike($$select public.save_labour_assignment_if_current(null,null)$$,
 'LIGHT_ACCOUNT%', 'Field account is refused before save_labour_assignment_if_current reads any data');
select throws_ilike($$select public.end_labour_assignment_if_current(null,null,null)$$,
 'LIGHT_ACCOUNT%', 'Field account is refused before end_labour_assignment_if_current reads any data');
select throws_ilike($$select public.archive_labour_assignment_if_current(null,null)$$,
 'LIGHT_ACCOUNT%', 'Field account is refused before archive_labour_assignment_if_current reads any data');
select pg_temp.act_as('30310000-0000-0000-0000-000000000015');
select throws_ok($$select public.save_labour_rate_if_current(null,null)$$,
 '42501',null,'Disabled member cannot use save_labour_rate_if_current');
select throws_ok($$select public.end_labour_rate_if_current(null,null,null)$$,
 '42501',null,'Disabled member cannot use end_labour_rate_if_current');
select throws_ok($$select public.archive_labour_rate_if_current(null,null)$$,
 '42501',null,'Disabled member cannot use archive_labour_rate_if_current');
select throws_ok($$select public.save_labour_assignment_if_current(null,null)$$,
 '42501',null,'Disabled member cannot use save_labour_assignment_if_current');
select throws_ok($$select public.end_labour_assignment_if_current(null,null,null)$$,
 '42501',null,'Disabled member cannot use end_labour_assignment_if_current');
select throws_ok($$select public.archive_labour_assignment_if_current(null,null)$$,
 '42501',null,'Disabled member cannot use archive_labour_assignment_if_current');
select pg_temp.act_as('30310000-0000-0000-0000-000000000011');
select public.save_labour_cost_settings(true);
create temp table cls as select id from public.labour_cost_classes where code='direct';
create function pg_temp.rate(p_from text) returns jsonb language sql as $$
 select jsonb_build_object('subject_kind','class','class_id',(select id from cls),'basis','hourly','amount','25','effective_from',p_from)
$$;
create function pg_temp.assignment(p_from text) returns jsonb language sql as $$
 select jsonb_build_object('worker_id','30310000-0000-0000-0000-000000000021','class_id',(select id from cls),'effective_from',p_from)
$$;
create function pg_temp.rate_observation(p_id uuid) returns jsonb language sql as $$
 select jsonb_build_object('id',id,'subject_kind',subject_kind,'person_id',person_id,'role_key',role_key,
 'class_id',class_id,'basis',basis,'amount',amount::text,'overtime_multiplier',overtime_multiplier::text,
 'day_hours',day_hours::text,'month_hours',month_hours::text,'effective_from',effective_from,'effective_to',effective_to)
 from public.labour_cost_rates where id=p_id and archived_at is null
$$;
create function pg_temp.assignment_observation(p_id uuid) returns jsonb language sql as $$
 select jsonb_build_object('id',id,'worker_id',worker_id,'class_id',class_id,'effective_from',effective_from,'effective_to',effective_to)
 from public.labour_class_assignments where id=p_id and archived_at is null
$$;
select lives_ok($$select public.save_labour_rate_if_current(pg_temp.rate('2027-01-01'),'[]')$$,'New rate matches empty interval set');
select throws_ok($$select public.save_labour_rate_if_current(pg_temp.rate('2027-02-01'),'[]')$$,'40001','labour rate intervals changed','Overlapping inserted rate conflicts');
create temp table rate_before as select pg_temp.rate_observation(id) as snapshot from public.labour_cost_rates;
select lives_ok($$select public.end_labour_rate_if_current((select snapshot from rate_before),'2027-01-31',jsonb_build_array((select snapshot from rate_before)))$$,'Current rate can be ended');
select throws_ok($$select public.archive_labour_rate_if_current((select snapshot from rate_before),jsonb_build_array((select snapshot from rate_before)))$$,'40001','labour rate changed','Changed end refuses stale archive');
select lives_ok($$select public.save_labour_rate_if_current(pg_temp.rate('2027-01-15') || '{"effective_to":"2027-01-20"}'::jsonb, jsonb_build_array(pg_temp.rate_observation((select (snapshot->>'id')::uuid from rate_before))))$$,'Matching overlapping rate snapshot is accepted');
select throws_ok($$select public.save_labour_rate_if_current(pg_temp.rate('2027-01-16'),'[]')$$,'40001','labour rate intervals changed','New competing overlap is detected');
select throws_ok($$select public.archive_labour_rate_if_current(pg_temp.rate_observation((select (snapshot->>'id')::uuid from rate_before)),jsonb_build_array(pg_temp.rate_observation((select (snapshot->>'id')::uuid from rate_before))))$$,'40001','labour rate intervals changed','Changed competing rate blocks archive');
select lives_ok($$select public.save_labour_assignment_if_current(pg_temp.assignment('2027-01-01'),'[]')$$,'New assignment matches empty interval set');
select throws_ok($$select public.save_labour_assignment_if_current(pg_temp.assignment('2027-02-01'),'[]')$$,'40001','labour assignment intervals changed','Overlapping inserted assignment conflicts');
create temp table assignment_before as select pg_temp.assignment_observation(id) as snapshot from public.labour_class_assignments;
select lives_ok($$select public.end_labour_assignment_if_current((select snapshot from assignment_before),'2027-01-31',jsonb_build_array((select snapshot from assignment_before)))$$,'Current assignment can be ended');
select throws_ok($$select public.archive_labour_assignment_if_current((select snapshot from assignment_before),jsonb_build_array((select snapshot from assignment_before)))$$,'40001','labour assignment changed','Changed end refuses stale archive');
select lives_ok($$select public.save_labour_assignment_if_current(pg_temp.assignment('2027-01-15') || '{"effective_to":"2027-01-20"}'::jsonb, jsonb_build_array(pg_temp.assignment_observation((select (snapshot->>'id')::uuid from assignment_before))))$$,'Matching overlapping assignment snapshot is accepted');
select throws_ok($$select public.save_labour_assignment_if_current(pg_temp.assignment('2027-01-16'),'[]')$$,'40001','labour assignment intervals changed','New competing assignment is detected');
select throws_ok($$select public.archive_labour_assignment_if_current(pg_temp.assignment_observation((select (snapshot->>'id')::uuid from assignment_before)),jsonb_build_array(pg_temp.assignment_observation((select (snapshot->>'id')::uuid from assignment_before))))$$,'40001','labour assignment intervals changed','Changed competing assignment blocks archive');
select throws_ok($$select public.save_labour_rate_if_current(pg_temp.rate('2027-03-01') || '{"amount":"0"}'::jsonb,'[]')$$,'22023',null,'Existing rate validation remains');
update public.labour_cost_classes set archived_at=now() where id=(select id from cls);
select throws_ok($$select public.save_labour_rate_if_current(pg_temp.rate('2027-03-01'),'[]')$$,'40001','labour class changed','Archived class conflicts for rate');
select throws_ok($$select public.save_labour_assignment_if_current(pg_temp.assignment('2027-03-01'),'[]')$$,'40001','labour class changed','Archived class conflicts for assignment');
select public.save_labour_cost_settings(false);
select throws_ok($$select public.archive_labour_rate_if_current((select snapshot from rate_before),jsonb_build_array((select snapshot from rate_before)))$$,'40001','labour settings changed','Disabled switch conflicts');
select pg_temp.act_as('30310000-0000-0000-0000-000000000012');
select throws_ok($$select public.save_labour_rate_if_current(pg_temp.rate('2027-03-01'),'[]')$$,'42501',null,'Engineer is refused');
select pg_temp.act_as('30310000-0000-0000-0000-000000000013');
select throws_ok($$select public.archive_labour_assignment_if_current((select snapshot from assignment_before),jsonb_build_array((select snapshot from assignment_before)))$$,'40001',null,'Other organization cannot alter assignment');
select throws_ok($$update public.labour_class_assignments set effective_to='2027-12-31'$$,'42501',null,'No new direct update permission');
select * from finish();
rollback;
