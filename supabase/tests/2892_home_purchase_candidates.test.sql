-- S22: routing parity and bounded eligibility work with a busy organisation.
begin;
create extension if not exists pgtap;
select no_plan();
insert into organizations (id,name,default_currency,built_in_roles_enabled) values ('fa040000-0000-0000-0000-000000000001','Default purchase routing','USD',true);
insert into auth.users(id,email) values
('fa040000-0000-0000-0000-000000000011','rr4-admin@example.test'),
('fa040000-0000-0000-0000-000000000012','rr4-requester@example.test'),
('fa040000-0000-0000-0000-000000000013','rr4-deputy@example.test'),
('fa040000-0000-0000-0000-000000000014','rr4-procurement@example.test'),
('fa040000-0000-0000-0000-000000000015','rr4-senior@example.test');
insert into auth.users(id,email) values
('fa040000-0000-0000-0000-000000000016','rr4-pm@example.test'),
('fa040000-0000-0000-0000-000000000017','rr4-gone@example.test');
insert into profiles (id,org_id,full_name,email,role,status,built_in_role) values
('fa040000-0000-0000-0000-000000000011','fa040000-0000-0000-0000-000000000001','Admin','rr4-admin@example.test','Admin','active',null),
('fa040000-0000-0000-0000-000000000012','fa040000-0000-0000-0000-000000000001','Buyer','rr4-requester@example.test','Engineer','active','buyer'),
('fa040000-0000-0000-0000-000000000013','fa040000-0000-0000-0000-000000000001','Deputy','rr4-deputy@example.test','Project Manager','active','deputy_project_manager'),
('fa040000-0000-0000-0000-000000000014','fa040000-0000-0000-0000-000000000001','Procurement','rr4-procurement@example.test','Project Manager','active','procurement_manager'),
('fa040000-0000-0000-0000-000000000015','fa040000-0000-0000-0000-000000000001','Senior','rr4-senior@example.test','Finance','active',null),
('fa040000-0000-0000-0000-000000000016','fa040000-0000-0000-0000-000000000001','Manager','rr4-pm@example.test','Project Manager','active','project_manager'),
('fa040000-0000-0000-0000-000000000017','fa040000-0000-0000-0000-000000000001','Gone Procurement','rr4-gone@example.test','Project Manager','disabled','procurement_manager');
insert into projects(id,org_id,name,status,currency,deputy_manager_id) values ('fa040000-0000-0000-0000-000000000021','fa040000-0000-0000-0000-000000000001','Default project','Ongoing Project','USD','fa040000-0000-0000-0000-000000000013');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values ('fa040000-0000-0000-0000-000000000031','fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000021',1,'budget','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000031','Materials',1000);
update budget_versions set status='Active' where id='fa040000-0000-0000-0000-000000000031';
insert into spend_approvers(org_id,project_id,profile_id) values ('fa040000-0000-0000-0000-000000000001',null,'fa040000-0000-0000-0000-000000000015');
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select x.id::uuid, 'fa040000-0000-0000-0000-000000000001', x.title, 'Requested', x.amount, 'fa040000-0000-0000-0000-000000000021', 'USD', 'Materials', x.requester::uuid, t.id
from (values
('fa040000-0000-0000-0000-000000000041','Goods',100::numeric,'fa040000-0000-0000-0000-000000000012','Goods'),
('fa040000-0000-0000-0000-000000000042','Service',100::numeric,'fa040000-0000-0000-0000-000000000012','Service'),
('fa040000-0000-0000-0000-000000000043','Own request',100::numeric,'fa040000-0000-0000-0000-000000000013','Goods'),
('fa040000-0000-0000-0000-000000000044','Over budget',2000::numeric,'fa040000-0000-0000-0000-000000000012','Goods'),
('fa040000-0000-0000-0000-000000000053','Deputy decides',100::numeric,'fa040000-0000-0000-0000-000000000012','Goods'),
('fa040000-0000-0000-0000-000000000061','Senior is the requester',2000::numeric,'fa040000-0000-0000-0000-000000000015','Goods')) x(id,title,amount,requester,type_name)
join purchase_types t on t.org_id='fa040000-0000-0000-0000-000000000001' and t.name=x.type_name;
insert into projects(id,org_id,name,status,currency,project_manager_id,deputy_manager_id) values
('fa040000-0000-0000-0000-000000000022','fa040000-0000-0000-0000-000000000001','No deputy','Ongoing Project','USD','fa040000-0000-0000-0000-000000000016',null),
('fa040000-0000-0000-0000-000000000023','fa040000-0000-0000-0000-000000000001','Named approver','Ongoing Project','USD','fa040000-0000-0000-0000-000000000016','fa040000-0000-0000-0000-000000000013');
insert into budget_versions(id,org_id,project_id,version,name,status,currency) values
('fa040000-0000-0000-0000-000000000032','fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000022',1,'b2','Draft','USD'),('fa040000-0000-0000-0000-000000000033','fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000023',1,'b3','Draft','USD');
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount) values ('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000032','Materials',1000),('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000033','Materials',1000);
update budget_versions set status='Active' where id in ('fa040000-0000-0000-0000-000000000032','fa040000-0000-0000-0000-000000000033');
insert into spend_approvers(org_id,project_id,profile_id) values ('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000023','fa040000-0000-0000-0000-000000000014');
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id)
select x.id::uuid,'fa040000-0000-0000-0000-000000000001',x.title,'Requested',100,x.project::uuid,'USD','Materials','fa040000-0000-0000-0000-000000000012',t.id
from (values ('fa040000-0000-0000-0000-000000000045','No deputy goods','fa040000-0000-0000-0000-000000000022','Goods'),('fa040000-0000-0000-0000-000000000047','Named approver goods','fa040000-0000-0000-0000-000000000023','Goods')) x(id,title,project,type_name)
join purchase_types t on t.org_id='fa040000-0000-0000-0000-000000000001' and t.name=x.type_name;
insert into procurements(id,org_id,title,status,total_value,project_id,currency,budget_category,requested_by_id,purchase_type_id,rental_from,rental_to)
select 'fa040000-0000-0000-0000-000000000046','fa040000-0000-0000-0000-000000000001','Rental','Requested',100,'fa040000-0000-0000-0000-000000000021','USD','Materials','fa040000-0000-0000-0000-000000000012',t.id,'2026-12-01','2026-12-10'
from purchase_types t where t.org_id='fa040000-0000-0000-0000-000000000001' and t.name='Rental';

create function pg_temp.old_default(p_org uuid, p_project uuid, p_procurement uuid, p_requester uuid) returns uuid[]
  language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.assert_not_light();
  -- Everyone below needs the access level that can decide a spend, an active profile, and is not the requester.
  -- Goods: an eligible deputy, else the project manager (a deputy who cannot decide, or is the requester, never blocks it).
  -- Services and rentals: active Procurement Managers, only while built-in roles are on.
  return (with el as (
            select pf.id, pf.built_in_role from public.profiles pf
             where p_org = public.auth_org_id() and pf.org_id = p_org and pf.status = 'active'
               and pf.id is distinct from p_requester
               -- the purchase's own requester never decides a variation or top-up on it (p_requester is the variation's author there)
               and pf.id is distinct from (select pr0.requested_by_id from public.procurements pr0 where pr0.id = p_procurement)
               and public.holds_spend_approval_authority(pf.role)),
          pj as (select j.deputy_manager_id d, j.project_manager_id m from public.projects j where j.id = p_project and j.org_id = p_org),
          svc as (select exists (select 1 from public.procurements pr join public.purchase_types t on t.id = pr.purchase_type_id
                                  where pr.id = p_procurement and pr.org_id = p_org and (t.is_service or t.is_rental)) is_svc)
          select coalesce(array_agg(el.id order by el.id), '{}') from el, pj, svc
           where case when svc.is_svc
                      then el.built_in_role = 'procurement_manager' and public.org_built_in_roles_enabled(p_org)
                      else el.id = case when exists (select 1 from el e2 where e2.id = pj.d) then pj.d else pj.m end end);
end $$;

insert into auth.users(id,email)
select md5('S22-user-'||n)::uuid, 's22-'||n||'@example.test' from generate_series(1,500) n;
insert into profiles(id,org_id,full_name,email,role,status)
select md5('S22-user-'||n)::uuid,'fa040000-0000-0000-0000-000000000001','S22 unrelated','s22-'||n||'@example.test','Engineer','active' from generate_series(1,500) n;
insert into procurements(id,org_id,title,status,total_value,project_id,currency,requested_by_id,purchase_type_id,rental_from,rental_to)
select md5('S22-purchase-'||n)::uuid,'fa040000-0000-0000-0000-000000000001','S22 volume','Requested',n,'fa040000-0000-0000-0000-000000000021','USD','fa040000-0000-0000-0000-000000000012',t.id,case when t.is_rental then current_date end,case when t.is_rental then current_date+1 end
from generate_series(1,500) n join purchase_types t on t.org_id='fa040000-0000-0000-0000-000000000001' and t.name=(array['Goods','Service','Rental'])[1+n%3];
create temp table parity as select id,org_id,project_id,requested_by_id from procurements where org_id='fa040000-0000-0000-0000-000000000001';
grant select on parity to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}';
select is((select count(*) from parity p where public.purchase_default_approver_ids(p.org_id,p.project_id,p.id,p.requested_by_id) is distinct from pg_temp.old_default(p.org_id,p.project_id,p.id,p.requested_by_id)),0::bigint,'AC-S22-001 generated goods/services/rentals preserve every approver set');
reset role;
update projects set project_manager_id='fa040000-0000-0000-0000-000000000016', deputy_manager_id=null where id='fa040000-0000-0000-0000-000000000021';
set local role authenticated;
select is((select count(*) from (select * from parity order by id limit 12) p cross join lateral (values (p.requested_by_id),('fa040000-0000-0000-0000-000000000013'::uuid),('fa040000-0000-0000-0000-000000000016'::uuid)) r(requester) where public.purchase_default_approver_ids(p.org_id,p.project_id,p.id,r.requester) is distinct from pg_temp.old_default(p.org_id,p.project_id,p.id,r.requester)),0::bigint,'AC-S22-001 manager fallback preserves defaults and both requester exclusions');
reset role;
update projects set project_manager_id=null where id='fa040000-0000-0000-0000-000000000021';
set local role authenticated;
select is((select count(*) from (select * from parity order by id limit 12) p cross join lateral (values (p.requested_by_id),('fa040000-0000-0000-0000-000000000013'::uuid),('fa040000-0000-0000-0000-000000000016'::uuid)) r(requester) where public.purchase_default_approver_ids(p.org_id,p.project_id,p.id,r.requester) is distinct from pg_temp.old_default(p.org_id,p.project_id,p.id,r.requester)),0::bigint,'AC-S22-001 neither manager nor deputy preserves defaults and both requester exclusions');
reset role;
update projects set project_manager_id='fa040000-0000-0000-0000-000000000016',deputy_manager_id='fa040000-0000-0000-0000-000000000013' where id='fa040000-0000-0000-0000-000000000021'; update profiles set status='disabled' where id in ('fa040000-0000-0000-0000-000000000013','fa040000-0000-0000-0000-000000000014');
set local role authenticated;
select is((select count(*) from (select * from parity order by id limit 12) p cross join lateral (values (p.requested_by_id),('fa040000-0000-0000-0000-000000000013'::uuid),('fa040000-0000-0000-0000-000000000016'::uuid)) r(requester) where public.purchase_default_approver_ids(p.org_id,p.project_id,p.id,r.requester) is distinct from pg_temp.old_default(p.org_id,p.project_id,p.id,r.requester)),0::bigint,'AC-S22-001 inactive deputy and procurement holder preserves defaults and both requester exclusions');
reset role;
update profiles set status='active',built_in_role='buyer' where id='fa040000-0000-0000-0000-000000000013';
set local role authenticated;
select is((select count(*) from (select * from parity order by id limit 12) p cross join lateral (values (p.requested_by_id),('fa040000-0000-0000-0000-000000000013'::uuid),('fa040000-0000-0000-0000-000000000016'::uuid)) r(requester) where public.purchase_default_approver_ids(p.org_id,p.project_id,p.id,r.requester) is distinct from pg_temp.old_default(p.org_id,p.project_id,p.id,r.requester)),0::bigint,'AC-S22-001 candidate below approval rank preserves defaults and both requester exclusions');
reset role;
update organizations set built_in_roles_enabled=false where id='fa040000-0000-0000-0000-000000000001';
set local role authenticated;
select is((select count(*) from (select * from parity order by id limit 12) p cross join lateral (values (p.requested_by_id),('fa040000-0000-0000-0000-000000000013'::uuid),('fa040000-0000-0000-0000-000000000016'::uuid)) r(requester) where public.purchase_default_approver_ids(p.org_id,p.project_id,p.id,r.requester) is distinct from pg_temp.old_default(p.org_id,p.project_id,p.id,r.requester)),0::bigint,'AC-S22-001 job roles disabled preserves defaults and both requester exclusions');
reset role;
update organizations set built_in_roles_enabled=true where id='fa040000-0000-0000-0000-000000000001';
update profiles set status='active',built_in_role=case when id='fa040000-0000-0000-0000-000000000013' then 'deputy_project_manager' else 'procurement_manager' end where id in ('fa040000-0000-0000-0000-000000000013','fa040000-0000-0000-0000-000000000014');
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.purchase_default_approver_ids('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000021',null,null),'{}'::uuid[],'AC-S22-001 another organisation receives no defaults');
set local request.jwt.claims='{"sub":"fa040000-0000-0000-0000-000000000016","role":"authenticated"}';
reset role;
delete from spend_approvers where org_id='fa040000-0000-0000-0000-000000000001';
-- Count the actual eligibility predicate, preserving its return value. This work bound
-- is independent of host speed and catches the full-profile materialization.
create sequence pg_temp.authority_calls;
grant all on sequence pg_temp.authority_calls to authenticated;
create or replace function public.holds_spend_approval_authority(p_role user_role) returns boolean
language plpgsql volatile set search_path=pg_catalog,public as $$ begin
perform nextval('pg_temp.authority_calls');
return coalesce(public.role_rank(p_role)>=public.role_rank('Project Manager'),false);
end $$;
set local role authenticated;
select is(public.purchase_default_approver_ids('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000021',null,'fa040000-0000-0000-0000-000000000012'),array['fa040000-0000-0000-0000-000000000013'::uuid],'AC-S22-002 goods still name the deputy in a large organisation');
select cmp_ok((select last_value from pg_temp.authority_calls),'<=',2::bigint,'AC-S22-002 goods evaluate at most the deputy and manager');
select setval('pg_temp.authority_calls',1,false);
create temp table snapshot_result as select public.my_home_needs() as body;
select is((select (body->'counts'->>'procurement')::integer from snapshot_result),509,'AC-S22-003 PM snapshot preserves all 509 Requested purchases including the 500 generated rows');
select cmp_ok((select last_value from pg_temp.authority_calls),'<=',10000::bigint,'AC-S22-003 snapshot eligibility work does not multiply all profiles by all purchases');
reset role;
update profiles set built_in_role='field_user' where id=md5('S22-user-1')::uuid;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',md5('S22-user-1')::uuid,'role','authenticated')::text,true);
select throws_ok($$select public.purchase_default_approver_ids('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000021',null,null)$$,'42501',null,'AC-S22-001 light caller remains refused');
select throws_ok($$select pg_temp.old_default('fa040000-0000-0000-0000-000000000001','fa040000-0000-0000-0000-000000000021',null,null)$$,'42501',null,'AC-S22-001 previous body refuses the same light caller');
reset role;
select * from finish();
rollback;
