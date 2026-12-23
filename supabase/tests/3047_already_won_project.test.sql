-- 3047_already_won_project.test.sql — #3708: a contract won before PMO is recorded as a delivery project.
-- REQ-02/03/06/07/08/11/12/13/14/15/16/18, asserted as each caller through plain SQL, not through the app.
begin;
create extension if not exists pgtap;
select plan(51);

insert into organizations (id, name, default_timezone) values
  ('30470000-0000-0000-0000-000000000001','AW Org','Asia/Jakarta'),
  ('30470000-0000-0000-0000-000000000002','AW Other Org','Asia/Jakarta');
insert into auth.users (id, email)
  select ('30470000-0000-0000-0000-0000000000a' || n)::uuid, 'aw' || n || '@example.com' from generate_series(1,8) n;
insert into profiles (id, org_id, full_name, email, role, status, manager_id) values
  ('30470000-0000-0000-0000-0000000000a2','30470000-0000-0000-0000-000000000001','AW PM Supervisor','aw2@example.com','Project Manager','active',null),
  ('30470000-0000-0000-0000-0000000000a1','30470000-0000-0000-0000-000000000001','AW PM','aw1@example.com','Project Manager','active','30470000-0000-0000-0000-0000000000a2'),
  ('30470000-0000-0000-0000-0000000000a3','30470000-0000-0000-0000-000000000001','AW Finance','aw3@example.com','Finance','active',null),
  ('30470000-0000-0000-0000-0000000000a4','30470000-0000-0000-0000-000000000001','AW Executive','aw4@example.com','Executive','active',null),
  ('30470000-0000-0000-0000-0000000000a5','30470000-0000-0000-0000-000000000001','AW Admin','aw5@example.com','Admin','active',null),
  ('30470000-0000-0000-0000-0000000000a6','30470000-0000-0000-0000-000000000001','AW Engineer','aw6@example.com','Engineer','active',null),
  ('30470000-0000-0000-0000-0000000000a7','30470000-0000-0000-0000-000000000002','AW Foreign Finance','aw7@example.com','Finance','active',null),
  ('30470000-0000-0000-0000-0000000000a8','30470000-0000-0000-0000-000000000001','AW Disabled Finance','aw8@example.com','Finance','disabled',null);
insert into companies (id, org_id, name, type) values
  ('30470000-0000-0000-0000-0000000000c1','30470000-0000-0000-0000-000000000001','AW Client','Client');

create function pg_temp.as_user(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub','30470000-0000-0000-0000-0000000000a' || n,'role','authenticated')::text, true);
  set local role authenticated;
end $$;
-- One create, exactly as the app sends it. n = the last digit of the project id.
create function pg_temp.record_won(n int, p_ref text default 'CPO-1', p_date date default '2026-01-15',
  p_value numeric default 0, p_status project_status default 'Ongoing Project', p_marker boolean default true)
returns void language sql as $$
  insert into public.projects (id, org_id, name, status, client_id, recorded_as_won, customer_contract_ref, contract_date,
                               contract_value, tax_treatment, tax_amount)
  values (('30470000-0000-0000-0000-0000000000b' || n)::uuid, '30470000-0000-0000-0000-000000000001', 'AW Project ' || n, p_status,
          '30470000-0000-0000-0000-0000000000c1', p_marker, p_ref, p_date, p_value,
          case when p_value > 0 then 'exclusive' end, case when p_value > 0 then 0 end)
$$;
create function pg_temp.pid(n int) returns uuid language sql as $$ select ('30470000-0000-0000-0000-0000000000b' || n)::uuid $$;

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────────
select ok(not has_column_privilege('authenticated','public.projects','contract_value_awaiting','insert')
      and not has_column_privilege('authenticated','public.projects','contract_value_awaiting','update')
      and not has_column_privilege('authenticated','public.projects','recorded_as_won','update')
      and not has_column_privilege('authenticated','public.projects','decided_at','insert'),
  'REQ-07 a client cannot write the waiting mark, the decision date or a later already-won mark');
select ok(not has_function_privilege('anon','public.confirm_project_contract_value(uuid,numeric)','execute'),
  'REQ-14 a signed-out caller cannot confirm');

-- ── The facts (REQ-02, REQ-03) ─────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
select throws_ok($$ select pg_temp.record_won(9, null) $$, 'PW001', null, 'REQ-02 no contract reference is refused');
select throws_ok($$ select pg_temp.record_won(9, '   ') $$, 'PW001', null, 'REQ-02 a blank contract reference is refused');
select throws_ok($$ select pg_temp.record_won(9, 'CPO-1', null) $$, 'PW002', null, 'REQ-02 no contract date is refused');
select throws_ok($$ select pg_temp.record_won(9, 'CPO-1', public.org_today('30470000-0000-0000-0000-000000000001') + 1) $$,
  'PW003', null, 'REQ-03 a contract date of tomorrow is refused');
select throws_ok($$ select pg_temp.record_won(9, 'CPO-1', '-infinity') $$, 'PW003', null, 'REQ-03 a date that is no day is refused');
select throws_ok($$ select pg_temp.record_won(9, 'CPO-1', 'infinity') $$, 'PW003', null, 'REQ-03 a date without an end is refused');
select throws_ok($$ select pg_temp.record_won(9, p_status => 'Close Out') $$, 'P0001', null, 'REQ-12 any other first status is refused');
select throws_ok($$ select pg_temp.record_won(9, p_marker => false) $$, 'P0001', null, 'ADR-0020 a won status without the mark is still refused');
select throws_ok($$ select pg_temp.record_won(9, p_status => 'Leads', p_marker => false) $$, 'P0001', null,
  'ADR-0020 a lead still cannot carry the contract facts');
select throws_ok($$ insert into public.projects (org_id, name, status, recorded_as_won, customer_contract_ref, contract_date, contract_value_awaiting)
  values ('30470000-0000-0000-0000-000000000001','AW forged','Ongoing Project',true,'X','2026-01-01',false) $$, '42501', null,
  'REQ-07 naming the waiting mark in a create is refused');
select pg_temp.as_user(6);
select throws_ok($$ select pg_temp.record_won(9) $$, '42501', null, 'REQ-07 an Engineer cannot record a won project');
select pg_temp.as_user(7);
select throws_ok($$ select pg_temp.record_won(9) $$, '42501', null, 'REQ-07 another organisation cannot record one here');

-- ── First status and who may state the value (REQ-06, REQ-11, REQ-12) ──────────────────────────
select pg_temp.as_user(1);
select lives_ok($$ select pg_temp.record_won(1, '  CPO-1 ', public.org_today('30470000-0000-0000-0000-000000000001'), 0, 'Won, Pending KoM') $$,
  'REQ-12 a Project Manager records a project at Won, Pending KoM, dated today, with no value');
select lives_ok($$ select pg_temp.record_won(2, p_value => 1000) $$, 'REQ-11 a Project Manager records an Ongoing Project with a value');
select pg_temp.as_user(3);
select lives_ok($$ select pg_temp.record_won(3, p_value => 1000) $$, 'REQ-06 Finance records one with a value');
select pg_temp.as_user(4);
select lives_ok($$ select pg_temp.record_won(4, p_value => 1000) $$, 'REQ-06 an Executive records one with a value');
select pg_temp.as_user(5);
select lives_ok($$ select pg_temp.record_won(5, p_value => 1000) $$, 'REQ-06 an Admin records one with a value');
reset role;
select is((select string_agg(right(id::text,1) || ':' || contract_value_awaiting, ' ' order by id) from projects where recorded_as_won and org_id = '30470000-0000-0000-0000-000000000001'),
  '1:false 2:true 3:false 4:false 5:false', 'REQ-06/REQ-11 only the value of the Project Manager waits');
select is((select customer_contract_ref || '|' || (decided_at::date = contract_date) from projects where id = pg_temp.pid(1)),
  'CPO-1|true', 'the reference is trimmed and the decision date is the contract date');

-- ── History (REQ-08) ────────────────────────────────────────────────────────────────────────────
select is((select actor_id::text || '|' || (created_at is not null) || '|' || (changes #>> '{recorded_as_won,new}')
             from record_changes where entity_type = 'project' and entity_id = pg_temp.pid(2) and op = 'insert'),
  '30470000-0000-0000-0000-0000000000a1|true|true', 'REQ-08 the history names the person, the time and the direct start');

-- ── While the value waits (REQ-16, REQ-18) ─────────────────────────────────────────────────────
select pg_temp.as_user(1);
select throws_ok($$ insert into sales_invoices (project_id, amount, tax_treatment, tax_amount)
  values (pg_temp.pid(2), 10, 'exclusive', 0) $$, 'PW004', null,
  'REQ-16 an invoice is refused while the value waits');
select throws_ok($$ insert into work_orders (project_id, title, order_value, tax_treatment, tax_amount)
  values (pg_temp.pid(2), 'AW WO', 10, 'exclusive', 0) $$, 'PW004', null,
  'REQ-16 a work order is refused while the value waits');
select lives_ok($$ insert into tasks (org_id, project_id, name) values ('30470000-0000-0000-0000-000000000001', pg_temp.pid(2), 'AW Task') $$,
  'REQ-18 a task is saved while the value waits');
select lives_ok($$ insert into work_orders (project_id, title, order_value, tax_treatment, tax_amount)
  values (pg_temp.pid(1), 'AW WO', 10, 'exclusive', 0) $$,
  'REQ-16 a project whose value does not wait takes a work order');
-- Moved by its project, not created on it. The caller is a person, the grants are not what refuses.
reset role;
insert into sales_invoices (id, org_id, project_id, amount, tax_treatment, tax_amount)
  values ('30470000-0000-0000-0000-0000000000d1','30470000-0000-0000-0000-000000000001', pg_temp.pid(4), 10, 'exclusive', 0);
select throws_ok($$ update sales_invoices set project_id = pg_temp.pid(2) where id = '30470000-0000-0000-0000-0000000000d1' $$,
  'PW004', null, 'REQ-16 an invoice cannot be moved onto a project whose value waits');
select throws_ok($$ update work_orders set project_id = pg_temp.pid(2) where project_id = pg_temp.pid(1) $$,
  '42501', null, 'REQ-16 a work order cannot be moved onto a project whose value waits: a work order never changes project');
select pg_temp.as_user(1);

-- ── Who confirms (REQ-14, REQ-15) ──────────────────────────────────────────────────────────────
select throws_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 1000) $$, '42501', null, 'REQ-14 the author cannot confirm');
select throws_ok($$ select set_project_contract_value(pg_temp.pid(2), 1000, 'exclusive', 0) $$, '42501', null,
  'REQ-14 the author cannot confirm by setting the value again');
select pg_temp.as_user(2);
select throws_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 1000) $$, '42501', null, 'REQ-14 a supervisor who is a Project Manager cannot confirm');
select throws_ok($$ select set_project_contract_value(pg_temp.pid(2), 900, 'exclusive', 0) $$, '42501', null,
  'REQ-14 nor change the waiting value, though not its author');
select pg_temp.as_user(6);
select throws_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 1000) $$, '42501', null, 'REQ-14 an Engineer cannot confirm');
select pg_temp.as_user(7);
select throws_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 1000) $$, 'P0002', null, 'REQ-14 Finance of another organisation cannot confirm');
select throws_ok($$ select set_project_contract_value(pg_temp.pid(2), 900, 'exclusive', 0) $$, '42501', null,
  'REQ-14 nor change the waiting value');
select pg_temp.as_user(8);
select throws_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 1000) $$, '42501', null, 'REQ-14 a disabled Finance person cannot confirm');
-- The author is promoted: their own figure still needs somebody else.
reset role;
update profiles set role = 'Finance' where id = '30470000-0000-0000-0000-0000000000a1';
select pg_temp.as_user(1);
select throws_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 1000) $$, '42501', null, 'REQ-14 an author promoted to Finance cannot confirm their own value');
select throws_ok($$ select set_project_contract_value(pg_temp.pid(2), 1000, 'exclusive', 0) $$, '42501', null,
  'REQ-14 nor by setting the value again');
reset role;
update profiles set role = 'Project Manager' where id = '30470000-0000-0000-0000-0000000000a1';
select pg_temp.as_user(3);
select throws_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 999) $$, 'PW006', null, 'REQ-15 a figure other than the one on record is refused');
select lives_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 1000) $$, 'REQ-15 Finance confirms the value');
select throws_ok($$ select confirm_project_contract_value(pg_temp.pid(2), 1000) $$, 'PW005', null, 'REQ-15 a confirmed value is not confirmed twice');
reset role;
select is((select contract_value_awaiting::text || '|' || contract_value_set_by::text from projects where id = pg_temp.pid(2)),
  'false|30470000-0000-0000-0000-0000000000a3', 'REQ-15 the mark is gone and Finance is the recorded person');
select is((select actor_id::text from record_changes where entity_id = pg_temp.pid(2) and changes ? 'contract_value_awaiting'),
  '30470000-0000-0000-0000-0000000000a3', 'REQ-15 the history names the confirming person');
select pg_temp.as_user(1);
select lives_ok($$ insert into work_orders (project_id, title, order_value, tax_treatment, tax_amount)
  values (pg_temp.pid(2), 'AW WO', 10, 'exclusive', 0) $$,
  'REQ-16 a confirmed project takes a work order');
select throws_ok($$ select set_project_contract_value(pg_temp.pid(2), 900, 'exclusive', 0) $$, '42501', null,
  'REQ-15 a Project Manager cannot change the value after it is confirmed');
select pg_temp.record_won(7, p_value => 300);
select pg_temp.record_won(8, p_value => 400);
select pg_temp.as_user(4);
select lives_ok($$ select confirm_project_contract_value(pg_temp.pid(7), 300) $$, 'REQ-14 an Executive confirms a waiting value');
select pg_temp.as_user(5);
select lives_ok($$ select confirm_project_contract_value(pg_temp.pid(8), 400) $$, 'REQ-14 an Admin confirms a waiting value');
select pg_temp.as_user(1);

-- Finance enters another figure: that figure stands on its own.
select lives_ok($$ select pg_temp.record_won(6, p_value => 500) $$, 'a second value waits');
select pg_temp.as_user(3);
select set_project_contract_value(pg_temp.pid(6), 700, 'exclusive', 0);
reset role;
select is((select contract_value || '|' || contract_value_awaiting from projects where id = pg_temp.pid(6)), '700.00|false',
  'REQ-15 a different figure set by Finance ends the wait');

-- ── Win rate (REQ-13) ───────────────────────────────────────────────────────────────────────────
insert into projects (org_id, name, status, client_id, contract_value, tax_treatment, tax_amount, decided_at) values
  ('30470000-0000-0000-0000-000000000001','AW Won','Ongoing Project','30470000-0000-0000-0000-0000000000c1',100,'exclusive',0,'2026-01-10'),
  ('30470000-0000-0000-0000-000000000001','AW Lost','Loss Tender','30470000-0000-0000-0000-0000000000c1',100,'exclusive',0,'2026-01-10');
select pg_temp.as_user(4);
select is((select concat_ws('|', r->>'wins_count', r->>'losses_count', (r->>'win_rate_count')::numeric(4,2), (r->>'win_rate_value')::numeric(4,2)) from (select get_win_rate()::jsonb r) s),
  '1|1|0.50|0.50', 'REQ-13 already won projects are outside the win rate, all time');
select is((select get_win_rate('2026-01-01','2026-01-31')::jsonb ->> 'wins_count'), '1', 'REQ-13 and inside a period');

reset role;
select * from finish();
rollback;
