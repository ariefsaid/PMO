-- #3484 / #3485: the database refuses a task or a work order whose end_date is before its start_date.
-- Equal dates and a single date are allowed. Fixture namespace: 34840000-…
begin;
select plan(9);

insert into companies (id, org_id, name, type) values
  ('34840000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','TDO Client','Client');
insert into projects (id, org_id, code, name, status, client_id, contract_value, tax_treatment, tax_amount) values
  ('34840000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000001',
   'TDO-001','TDO Project','Ongoing Project','34840000-0000-0000-0000-000000000010', 1000000, 'exclusive', 0);

select throws_ok(
  $$insert into tasks (org_id, project_id, name, status, start_date, end_date) values
    ('00000000-0000-0000-0000-000000000001','34840000-0000-0000-0000-000000000020','Reversed','To Do','2027-01-25','2027-01-22')$$,
  '23514', null, 'an insert with the end before the start is refused');

select lives_ok(
  $$insert into tasks (id, org_id, project_id, name, status, start_date, end_date) values
    ('34840000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','34840000-0000-0000-0000-000000000020','Same day','To Do','2027-01-22','2027-01-22')$$,
  'equal start and end dates are allowed');

select lives_ok(
  $$insert into tasks (org_id, project_id, name, status, start_date) values
    ('00000000-0000-0000-0000-000000000001','34840000-0000-0000-0000-000000000020','Start only','To Do','2027-01-25')$$,
  'a start date alone is allowed');

select lives_ok(
  $$insert into tasks (org_id, project_id, name, status, end_date) values
    ('00000000-0000-0000-0000-000000000001','34840000-0000-0000-0000-000000000020','Due only','To Do','2027-01-22')$$,
  'a due date alone is allowed');

select throws_ok(
  $$update tasks set end_date = '2027-01-21' where id = '34840000-0000-0000-0000-000000000041'$$,
  '23514', null, 'an edit that moves the end before the start is refused');

-- #3485 work orders (the client QA case: start 23 Jan, end 22 Jan).
select throws_ok(
  $$insert into work_orders (org_id, project_id, title, status, order_value, tax_treatment, tax_amount, start_date, end_date) values
    ('00000000-0000-0000-0000-000000000001','34840000-0000-0000-0000-000000000020','Reversed WO','Draft',1000000,'exclusive',0,'2027-01-23','2027-01-22')$$,
  '23514', null, 'a work order with the end before the start is refused');

select lives_ok(
  $$insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, start_date, end_date) values
    ('34840000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000001','34840000-0000-0000-0000-000000000020','Same day WO','Draft',1000000,'exclusive',0,'2027-01-22','2027-01-22')$$,
  'a work order with equal start and end dates is allowed');

select lives_ok(
  $$insert into work_orders (org_id, project_id, title, status, order_value, tax_treatment, tax_amount, end_date) values
    ('00000000-0000-0000-0000-000000000001','34840000-0000-0000-0000-000000000020','End only WO','Draft',1000000,'exclusive',0,'2027-01-22')$$,
  'a work order with one date is allowed');

select throws_ok(
  $$update work_orders set end_date = '2027-01-21' where id = '34840000-0000-0000-0000-000000000051'$$,
  '23514', null, 'a work order edit that moves the end before the start is refused');

select * from finish();
rollback;
