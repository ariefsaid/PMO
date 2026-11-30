-- 2879_project_administrator_task_proof.test.sql — the Project Administrator job role creates a work-order task with proof required (migration 2879). Ids 28790000-… (synthetic).
-- MUTATION: delete `and not public.actor_holds_job_role('project_administrator')` (mut:rr_pa_task_proof) and 'project administrator creates' goes red;
-- make it `true` and the no-key / engineer / field refusals go red.
begin;
create extension if not exists pgtap;
select plan(9);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28790000-0000-0000-0000-0000000000a1', 'PA Org A', 'IDR', 'UTC', true), ('28790000-0000-0000-0000-0000000000a2', 'PA Org B', 'IDR', 'UTC', true);
insert into auth.users (id, email, banned_until) values
  ('28790000-0000-0000-0000-0000000000b1', 'pa-pa@example.com', null), ('28790000-0000-0000-0000-0000000000b2', 'pa-eng@example.com', null),
  ('28790000-0000-0000-0000-0000000000b3', 'pa-nokey@example.com', null), ('28790000-0000-0000-0000-0000000000b4', 'pa-field@example.com', null),
  ('28790000-0000-0000-0000-0000000000b5', 'pa-foreign@example.com', null), ('28790000-0000-0000-0000-0000000000b6', 'pa-banned@example.com', now() + interval '1 day');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28790000-0000-0000-0000-0000000000b1', '28790000-0000-0000-0000-0000000000a1', 'PA Admin', 'pa-pa@example.com', 'Engineer', 'active', 'project_administrator'),
  ('28790000-0000-0000-0000-0000000000b2', '28790000-0000-0000-0000-0000000000a1', 'PA Engineer', 'pa-eng@example.com', 'Engineer', 'active', 'engineer'),
  ('28790000-0000-0000-0000-0000000000b3', '28790000-0000-0000-0000-0000000000a1', 'PA No key', 'pa-nokey@example.com', 'Engineer', 'active', null),
  ('28790000-0000-0000-0000-0000000000b4', '28790000-0000-0000-0000-0000000000a1', 'PA Field', 'pa-field@example.com', 'Engineer', 'active', 'field_user'),
  ('28790000-0000-0000-0000-0000000000b5', '28790000-0000-0000-0000-0000000000a2', 'PA Foreign', 'pa-foreign@example.com', 'Engineer', 'active', 'project_administrator'),
  ('28790000-0000-0000-0000-0000000000b6', '28790000-0000-0000-0000-0000000000a1', 'PA Banned', 'pa-banned@example.com', 'Engineer', 'active', 'project_administrator');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('28790000-0000-0000-0000-0000000000c1', '28790000-0000-0000-0000-0000000000a1', 'PA project one', 'Ongoing Project', 'IDR', 1, 'exclusive', 0),
  ('28790000-0000-0000-0000-0000000000c2', '28790000-0000-0000-0000-0000000000a1', 'PA project two', 'Ongoing Project', 'IDR', 1, 'exclusive', 0);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('28790000-0000-0000-0000-000000000031', '28790000-0000-0000-0000-0000000000a1', '28790000-0000-0000-0000-0000000000c1', 'PA order', 'Issued', 0, 'exclusive', 0, 'IDR'),
  ('28790000-0000-0000-0000-000000000032', '28790000-0000-0000-0000-0000000000a1', '28790000-0000-0000-0000-0000000000c2', 'PA other-project order', 'Issued', 0, 'exclusive', 0, 'IDR'),
  ('28790000-0000-0000-0000-000000000033', '28790000-0000-0000-0000-0000000000a1', '28790000-0000-0000-0000-0000000000c1', 'PA cancelled order', 'Cancelled', 0, 'exclusive', 0, 'IDR');
create function pg_temp.err(p_user text, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', '{"sub":"28790000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated'; execute p_sql; execute 'reset role'; return 'ok';
exception when others then get stacked diagnostics m = message_text; execute 'reset role'; return sqlstate || ' ' || split_part(m, ':', 1); end $$;
create function pg_temp.new_task(p_name text) returns text language sql as $$
  select 'insert into tasks (project_id, name, status, work_order_id, proof_required) values (''28790000-0000-0000-0000-0000000000c1'', ''' || p_name || ''', ''To Do'', ''28790000-0000-0000-0000-000000000031'', true)' $$;

select is(pg_temp.err('b1', pg_temp.new_task('CEP plan')), 'ok', 'project administrator creates a work-order task with proof required');
select is((select count(*)::int from tasks where name = 'CEP plan' and proof_required and work_order_id = '28790000-0000-0000-0000-000000000031'), 1, 'the task is stored linked, with proof required, in the administrator''s organisation');
select is(pg_temp.err('b2', pg_temp.new_task('Eng task')), '42501 only a manager may link a task to a work order or require proof', 'engineer without the key is refused');
select is(pg_temp.err('b3', pg_temp.new_task('Nokey task')), '42501 only a manager may link a task to a work order or require proof', 'a person with no job role is refused');
select is(pg_temp.err('b4', pg_temp.new_task('Field task')), '42501 only a manager may link a task to a work order or require proof', 'a field account is refused');
select is(pg_temp.err('b6', pg_temp.new_task('Banned task')), '42501 only a manager may link a task to a work order or require proof', 'a project administrator whose login is blocked is refused');
select is(left(pg_temp.err('b5', pg_temp.new_task('Foreign task')), 5), '23514', 'another organisation''s project administrator cannot put a task on this organisation''s work order');
select is(pg_temp.err('b1', 'insert into tasks (project_id, name, status, work_order_id, proof_required) values (''28790000-0000-0000-0000-0000000000c1'', ''Wrong project'', ''To Do'', ''28790000-0000-0000-0000-000000000032'', true)'), '23514 work order must belong to the task''s own project', 'the work order must belong to the task''s project');
select is(pg_temp.err('b1', 'insert into tasks (project_id, name, status, work_order_id, proof_required) values (''28790000-0000-0000-0000-0000000000c1'', ''Cancelled order'', ''To Do'', ''28790000-0000-0000-0000-000000000033'', true)'), '23514 a cancelled work order takes no new tasks', 'a cancelled work order takes no new task');
select * from finish();
rollback;
