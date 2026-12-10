-- 2971_move_task_branch.test.sql — #2996: moving a task branch is all or nothing.
-- Isolated org, UUID prefix 29710000-….
begin;
select plan(7);

insert into organizations (id, name) values
  ('29710000-0000-0000-0000-000000000001', 'Branch Move Org (2971)'),
  ('29710000-0000-0000-0000-000000000002', 'Other Org (2971)');
insert into auth.users (id, email) values ('29710000-0000-0000-0000-0000000000a1', 'pm@move2971.example');
insert into profiles (id, org_id, full_name, email, role) values
  ('29710000-0000-0000-0000-0000000000a1', '29710000-0000-0000-0000-000000000001', 'PM 2971', 'pm@move2971.example', 'Admin');
insert into projects (id, org_id, code, name, status, project_manager_id, contract_value, budget, spent, tax_treatment, tax_amount)
values ('29710000-0000-0000-0000-00000000000a', '29710000-0000-0000-0000-000000000001', 'MV', 'Move Project',
        'Ongoing Project', '29710000-0000-0000-0000-0000000000a1', 0, 0, 0, null, null);
insert into project_milestones (id, org_id, project_id, name, weight, target_date) values
  ('29710000-0000-0000-0000-0000000000b1', '29710000-0000-0000-0000-000000000001', '29710000-0000-0000-0000-00000000000a', 'M1', 1, '2026-06-01');

-- parent -> child -> grandchild, plus a second child, plus an unrelated task
insert into tasks (id, org_id, project_id, name, status, parent_task_id) values
  ('29710000-0000-0000-0000-000000000101', '29710000-0000-0000-0000-000000000001', '29710000-0000-0000-0000-00000000000a', 'Parent', 'To Do', null),
  ('29710000-0000-0000-0000-000000000102', '29710000-0000-0000-0000-000000000001', '29710000-0000-0000-0000-00000000000a', 'Child', 'To Do', '29710000-0000-0000-0000-000000000101'),
  ('29710000-0000-0000-0000-000000000103', '29710000-0000-0000-0000-000000000001', '29710000-0000-0000-0000-00000000000a', 'Grandchild', 'To Do', '29710000-0000-0000-0000-000000000102'),
  ('29710000-0000-0000-0000-000000000104', '29710000-0000-0000-0000-000000000001', '29710000-0000-0000-0000-00000000000a', 'Child 2', 'To Do', '29710000-0000-0000-0000-000000000101'),
  ('29710000-0000-0000-0000-000000000105', '29710000-0000-0000-0000-000000000001', '29710000-0000-0000-0000-00000000000a', 'Unrelated', 'To Do', null);

-- A trigger that refuses one descendant stands in for "one row the caller may not change".
create function pg_temp.refuse_104() returns trigger language plpgsql as $f$
begin
  if new.id = '29710000-0000-0000-0000-000000000104' then raise exception 'refused' using errcode = '42501'; end if;
  return new;
end $f$;
create trigger zz_refuse_104 before update on public.tasks for each row execute function pg_temp.refuse_104();

set local role authenticated;
set local request.jwt.claims = '{"sub":"29710000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select throws_ok(
  $$select public.move_task_branch('29710000-0000-0000-0000-000000000101', '{"milestone_id":"29710000-0000-0000-0000-0000000000b1","task_group_id":null}')$$,
  '42501', null, 'one refusing descendant refuses the whole move');
select is((select count(*)::int from tasks where milestone_id is not null), 0,
  'and nothing moved: not the parent, not the descendants that were allowed');

reset role;
drop trigger zz_refuse_104 on public.tasks;
set local role authenticated;
set local request.jwt.claims = '{"sub":"29710000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select is(public.move_task_branch('29710000-0000-0000-0000-000000000101', '{"milestone_id":"29710000-0000-0000-0000-0000000000b1","task_group_id":null}'), 4,
  'a normal move reports the four tasks written');
select is((select array_agg(id::text order by id::text) from tasks where milestone_id = '29710000-0000-0000-0000-0000000000b1'),
  array['29710000-0000-0000-0000-000000000101','29710000-0000-0000-0000-000000000102','29710000-0000-0000-0000-000000000103','29710000-0000-0000-0000-000000000104'],
  'a normal move puts the parent and every descendant in the place');
select is((select milestone_id from tasks where id = '29710000-0000-0000-0000-000000000105'), null,
  'an unrelated task is untouched');

-- Re-parent only: descendants are not written.
select is(public.move_task_branch('29710000-0000-0000-0000-000000000104', '{"parent_task_id":null}'), 1,
  'a re-parent with no place writes only the moved task');
select is((select parent_task_id from tasks where id = '29710000-0000-0000-0000-000000000104'), null,
  'and the task is promoted');

select * from finish();
rollback;
