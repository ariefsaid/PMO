-- Conditional writes must reject stale observations and retain existing access gates.
begin;
create extension if not exists pgtap;
select plan(41);
insert into organizations (id, name, default_currency) values
 ('30300000-0000-0000-0000-000000000001','Conditional A','IDR'),
 ('30300000-0000-0000-0000-000000000002','Conditional B','IDR');
insert into auth.users (id, email) values
 ('30300000-0000-0000-0000-000000000011','conditional-admin@example.com'),
 ('30300000-0000-0000-0000-000000000012','conditional-engineer@example.com'),
 ('30300000-0000-0000-0000-000000000013','conditional-other@example.com'),
 ('30300000-0000-0000-0000-000000000014','conditional-inactive@example.com'),
 ('30300000-0000-0000-0000-000000000015','conditional-finance@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('30300000-0000-0000-0000-000000000011','30300000-0000-0000-0000-000000000001','Admin','conditional-admin@example.com','Admin','active'),
 ('30300000-0000-0000-0000-000000000012','30300000-0000-0000-0000-000000000001','Engineer','conditional-engineer@example.com','Engineer','active'),
 ('30300000-0000-0000-0000-000000000013','30300000-0000-0000-0000-000000000002','Other','conditional-other@example.com','Admin','active'),
 ('30300000-0000-0000-0000-000000000014','30300000-0000-0000-0000-000000000001','Inactive','conditional-inactive@example.com','Admin','disabled'),
 ('30300000-0000-0000-0000-000000000015','30300000-0000-0000-0000-000000000001','Finance','conditional-finance@example.com','Finance','active');
insert into auth.users (id, email) values ('30300000-0000-0000-0000-000000000016','conditional-field@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('30300000-0000-0000-0000-000000000016','30300000-0000-0000-0000-000000000001','Field account','conditional-field@example.com','Engineer','active','field_user');
create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',p_uid,'role','authenticated')::text,true);
$$;
set local role authenticated;
select pg_temp.act_as('30300000-0000-0000-0000-000000000016');
select throws_ilike($$select public.set_labour_cost_enabled_if_current(false,true)$$,'LIGHT_ACCOUNT%','Field account cannot change the switch');
select throws_ilike($$select public.create_labour_class_if_absent('direct','Direct')$$,'LIGHT_ACCOUNT%','Field account cannot add a class');
select throws_ilike($$select public.rename_labour_class_if_current(null,'Direct',null,'New')$$,'LIGHT_ACCOUNT%','Field account cannot rename a class');
select throws_ilike($$select public.set_labour_class_archived_if_current(null,'Direct',null,true)$$,'LIGHT_ACCOUNT%','Field account cannot archive a class');
select pg_temp.act_as('30300000-0000-0000-0000-000000000011');
select throws_ok($$select public.set_labour_cost_enabled_if_current(true,true)$$,'40001','labour settings changed','Absent switch conflicts with expected true');
select is((select count(*)::int from public.labour_cost_settings),0,'Conflict rolls back placeholder');
select lives_ok($$select public.set_labour_cost_enabled_if_current(false,true)$$, 'Absent switch is observed as false');
select is((select count(*)::int from public.labour_cost_classes),3,'First enable still seeds classes');
select throws_ok($$select public.set_labour_cost_enabled_if_current(false,false)$$,'40001','labour settings changed','Stale switch is refused');
select is((select enabled from public.labour_cost_settings),true,'Stale switch did not write');
select throws_ok($$select public.set_labour_cost_enabled_if_current(true,null)$$,'22023','enabled is required','Switch validation retained');
select lives_ok($$select public.set_labour_cost_enabled_if_current(true,false)$$,'Current switch changes');
create temp table labour_class_id as select id from public.labour_cost_classes where code='direct';
select throws_ok($$select public.rename_labour_class_if_current((select id from labour_class_id),'Direct',null,'Field')$$,'40001','labour settings changed','Disabled switch blocks rename');
select throws_ok($$select public.set_labour_class_archived_if_current((select id from labour_class_id),'Direct',null,true)$$,'40001','labour settings changed','Disabled switch blocks archive');
select throws_ok($$select public.create_labour_class_if_absent('new_class','New class')$$,'40001','labour settings changed','Disabled switch blocks creation');
select lives_ok($$select public.set_labour_cost_enabled_if_current(false,true)$$,'Re-enable for class actions');
select lives_ok($$select public.create_labour_class_if_absent(' new_class ',' New class ')$$,'Enabled switch allows trimmed creation');
select is((select name from public.labour_cost_classes where code='new_class'),'New class','Creation keeps client trimming');
select throws_ok($$select public.create_labour_class_if_absent('new_class','Duplicate')$$,'40001','labour class code changed','A competing code conflicts');
select throws_ok($$select public.create_labour_class_if_absent('INVALID','Invalid')$$,'23514',null,'Class code constraint retained');
select throws_ok($$select public.create_labour_class_if_absent('empty_name',' ')$$,'23514',null,'Class name constraint retained');

select lives_ok($$select public.rename_labour_class_if_current((select id from labour_class_id),'Direct',null,'Field')$$,'Current class renamed');
select throws_ok($$select public.rename_labour_class_if_current((select id from labour_class_id),'Direct',null,'Stale')$$,'40001','labour class changed','Stale name refused');
select lives_ok($$select public.set_labour_class_archived_if_current((select id from labour_class_id),'Field',null,true)$$,'Current class archived');
select throws_ok($$select public.rename_labour_class_if_current((select id from labour_class_id),'Field',null,'Stale')$$,'40001','labour class changed','Changed archive state refuses rename');
select throws_ok($$select public.set_labour_class_archived_if_current((select id from labour_class_id),'Field',null,false)$$,'40001','labour class changed','Stale archive state refuses restore');
select lives_ok($$select public.set_labour_class_archived_if_current((select id from labour_class_id),'Field',(select archived_at from public.labour_cost_classes where id=(select id from labour_class_id)),false)$$,'Current class restored');
select throws_ok($$select public.rename_labour_class_if_current((select id from labour_class_id),'Field',null,' ')$$,'23514',null,'Name constraint retained');
select throws_ok($$update public.labour_cost_classes set code='forbidden'$$,'42501',null,'No new direct update privilege');
select pg_temp.act_as('30300000-0000-0000-0000-000000000015');
select lives_ok($$select public.set_labour_cost_enabled_if_current(true,false)$$,'Finance retains switch access');
select pg_temp.act_as('30300000-0000-0000-0000-000000000012');
select throws_ok($$select public.set_labour_cost_enabled_if_current(false,true)$$,'42501','not authorized','Engineer cannot change switch');
select throws_ok($$select public.rename_labour_class_if_current((select id from labour_class_id),'Field',null,'X')$$,'42501','not authorized','Engineer cannot rename');
select throws_ok($$select public.create_labour_class_if_absent('engineer_class','Engineer class')$$,'42501','not authorized','Engineer cannot create a class');
select pg_temp.act_as('30300000-0000-0000-0000-000000000013');
select lives_ok($$select public.set_labour_cost_enabled_if_current(false,true)$$,'Other organization enables its switch');
select lives_ok($$select public.create_labour_class_if_absent('new_class','Other class')$$,'Same code is permitted in another organization');
select throws_ok($$select public.set_labour_class_archived_if_current((select id from labour_class_id),'Field',null,true)$$,'40001','labour class changed','Other org cannot change class');
select pg_temp.act_as('30300000-0000-0000-0000-000000000011');
select throws_ok($$select public.rename_labour_class_if_current((select id from labour_class_id),'Field',null,'Wrong')$$,'40001','labour settings changed','Another organization enabled does not enable this one');
select throws_ok($$select public.set_labour_class_archived_if_current((select id from labour_class_id),'Field',null,false)$$,'40001','labour settings changed','Disabled switch blocks restore');
select pg_temp.act_as('30300000-0000-0000-0000-000000000014');
select throws_ok($$select public.set_labour_cost_enabled_if_current(false,true)$$,'42501',null,'Inactive member cannot change switch');
select throws_ok($$select public.create_labour_class_if_absent('inactive_class','Inactive class')$$,
 '42501','your account is not an active member of this organisation, so it cannot write — an offboarded or suspended account is refused even while its session token is still valid',
 'Inactive member is refused by the direct canonical active-member guard');
select pg_temp.act_as('30300000-0000-0000-0000-000000000011');
select is((select name from public.labour_cost_classes where id=(select id from labour_class_id)),'Field','Rejected writes did not alter class');
select * from finish();
rollback;
