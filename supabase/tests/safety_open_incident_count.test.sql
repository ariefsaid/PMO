-- The hub uses the incident register's existing row security and excludes closed issues.
begin;
select plan(4);
insert into organizations (id, name) values
 ('11500000-0000-0000-0000-000000000001', 'Count A'),
 ('11500000-0000-0000-0000-000000000002', 'Count B');
insert into auth.users (id, email) values
 ('11500000-0000-0000-0000-000000000011', 'count-admin@example.com'),
 ('11500000-0000-0000-0000-000000000012', 'count-engineer@example.com'),
 ('11500000-0000-0000-0000-000000000013', 'count-disabled@example.com'),
 ('11500000-0000-0000-0000-000000000014', 'count-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('11500000-0000-0000-0000-000000000011','11500000-0000-0000-0000-000000000001','Admin','count-admin@example.com','Admin','active'),
 ('11500000-0000-0000-0000-000000000012','11500000-0000-0000-0000-000000000001','Engineer','count-engineer@example.com','Engineer','active'),
 ('11500000-0000-0000-0000-000000000013','11500000-0000-0000-0000-000000000001','Disabled','count-disabled@example.com','Engineer','disabled'),
 ('11500000-0000-0000-0000-000000000014','11500000-0000-0000-0000-000000000002','Other','count-other@example.com','Admin','active');
insert into incident_reports (id, org_id, incident_date, type, severity) values
 ('11500000-0000-0000-0000-000000000021','11500000-0000-0000-0000-000000000001','2026-01-01','Open','Low'),
 ('11500000-0000-0000-0000-000000000022','11500000-0000-0000-0000-000000000001','2026-01-01','Closed','Low'),
 ('11500000-0000-0000-0000-000000000023','11500000-0000-0000-0000-000000000002','2026-01-01','Other','Low');
update incident_reports set status = 'Closed' where id = '11500000-0000-0000-0000-000000000022';
set local role authenticated;
set local request.jwt.claims = '{"sub":"11500000-0000-0000-0000-000000000011","role":"authenticated"}';
select is((select count(*) from incident_reports where status <> 'Closed'), 1::bigint, 'Admin sees only open incidents in own organisation');
set local request.jwt.claims = '{"sub":"11500000-0000-0000-0000-000000000012","role":"authenticated"}';
select is((select count(*) from incident_reports where status <> 'Closed'), 1::bigint, 'Engineer uses the same incident register scope');
set local request.jwt.claims = '{"sub":"11500000-0000-0000-0000-000000000013","role":"authenticated"}';
select is((select count(*) from incident_reports where status <> 'Closed'), 0::bigint, 'Disabled member sees no incidents');
set local request.jwt.claims = '{"sub":"11500000-0000-0000-0000-000000000014","role":"authenticated"}';
select is((select count(*) from incident_reports where status <> 'Closed'), 1::bigint, 'Other organisation sees only its own incidents');
reset role;
select * from finish();
rollback;
