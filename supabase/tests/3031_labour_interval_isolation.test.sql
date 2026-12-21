-- A fixed transaction snapshot cannot observe changes committed while waiting for an interval lock.
begin isolation level repeatable read;
create extension if not exists pgtap;
select plan(2);
insert into organizations (id,name,default_currency) values
 ('30310000-0000-0000-0000-000000000041','Interval isolation','IDR');
insert into auth.users (id,email) values ('30310000-0000-0000-0000-000000000042','interval-isolation@example.com');
insert into profiles (id,org_id,full_name,email,role,status) values
 ('30310000-0000-0000-0000-000000000042','30310000-0000-0000-0000-000000000041','Admin','interval-isolation@example.com','Admin','active');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30310000-0000-0000-0000-000000000042","role":"authenticated"}';
select public.save_labour_cost_settings(true);
select throws_ok($$select public.save_labour_rate_if_current('{}','[]')$$,
 '40001','labour conditional writes require read committed','A fixed snapshot cannot save rates');
select throws_ok($$select public.save_labour_assignment_if_current('{}','[]')$$,
 '40001','labour conditional writes require read committed','A fixed snapshot cannot save assignments');
select * from finish();
rollback;
