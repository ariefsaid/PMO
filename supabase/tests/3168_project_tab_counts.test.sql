-- 3168_project_tab_counts.test.sql — #2133: get_project_tab_counts returns, for each role, the number its project tab
-- shows after the tab is opened, and gives a caller of another organisation nothing.
begin;
select plan(24);

insert into organizations (id, name, built_in_roles_enabled) values
  ('31680000-0000-0000-0000-0000000000a0','PTC A',true), ('31680000-0000-0000-0000-0000000000b0','PTC B',true);
insert into auth.users (id, email)
  select ('31680000-0000-0000-0000-0000000000' || k)::uuid, 'ptc-' || k || '@example.test' from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select ('31680000-0000-0000-0000-0000000000' || k)::uuid, ('31680000-0000-0000-0000-0000000000' || left(k, 1) || '0')::uuid, k, 'ptc-' || k || '@example.test', r::user_role, 'active', b
    from (values ('a1','Admin',null), ('a2','Executive',null), ('a3','Finance',null), ('a4','Project Manager',null), ('a5','Engineer',null),
                 ('a6','Project Manager',null), ('a7','Project Manager','operational_manager'), ('b1','Admin',null)) v(k, r, b);
insert into projects (id, org_id, name, status, project_manager_id) values
  ('31680000-0000-0000-0000-0000000000d1','31680000-0000-0000-0000-0000000000a0','PTC project','Ongoing Project','31680000-0000-0000-0000-0000000000a4'),
  ('31680000-0000-0000-0000-0000000000d2','31680000-0000-0000-0000-0000000000a0','PTC other project','Ongoing Project','31680000-0000-0000-0000-0000000000a4'),
  ('31680000-0000-0000-0000-0000000000d3','31680000-0000-0000-0000-0000000000a0','PTC deal','Negotiation','31680000-0000-0000-0000-0000000000a4'),
  ('31680000-0000-0000-0000-0000000000d4','31680000-0000-0000-0000-0000000000a0','PTC lost deal','Loss Tender','31680000-0000-0000-0000-0000000000a4'),
  ('31680000-0000-0000-0000-0000000000d5','31680000-0000-0000-0000-0000000000a0','PTC empty','Ongoing Project','31680000-0000-0000-0000-0000000000a4');
-- Four purchases on the project: two of Finance, one of the Engineer, one of the manager of another project. One on the next project.
insert into procurements (org_id, title, requested_by_id, project_id, status)
  select '31680000-0000-0000-0000-0000000000a0', t, ('31680000-0000-0000-0000-0000000000' || k)::uuid, ('31680000-0000-0000-0000-0000000000' || p)::uuid, 'Draft'
    from (values ('p1','a3','d1'), ('p2','a3','d1'), ('p3','a5','d1'), ('p4','a6','d1'), ('p5','a3','d2'), ('p6','a3','d3')) v(t, k, p);
insert into tasks (org_id, project_id, name, status, tombstoned_at)
  select '31680000-0000-0000-0000-0000000000a0', ('31680000-0000-0000-0000-0000000000' || p)::uuid, n, 'To Do', case when gone then now() end
    from (values ('t1','d1',false), ('t2','d1',false), ('t3','d1',false), ('gone','d1',true), ('t4','d2',false), ('t5','d3',false)) v(n, p, gone);
-- A closed issue counts too: the tab names every issue of the project.
insert into incident_reports (org_id, project_id, type, severity, incident_date, status, reported_by)
  select '31680000-0000-0000-0000-0000000000a0', '31680000-0000-0000-0000-0000000000d1', 'Near miss', 'Low', current_date, s::incident_status, '31680000-0000-0000-0000-0000000000a5'
    from unnest(array['Open','Closed']) s;
set local role authenticated;
set local request.jwt.claims = '{"sub":"31680000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select create_document_category('PTC restricted', array['Admin']::user_role[]);
reset role;
insert into project_documents (org_id, project_id, category, title) values
  ('31680000-0000-0000-0000-0000000000a0','31680000-0000-0000-0000-0000000000d1','Drawing','one'),
  ('31680000-0000-0000-0000-0000000000a0','31680000-0000-0000-0000-0000000000d1','Drawing','two'),
  ('31680000-0000-0000-0000-0000000000a0','31680000-0000-0000-0000-0000000000d1','PTC restricted','admin only');

create function pg_temp.as_user(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '31680000-0000-0000-0000-0000000000' || k, 'role', 'authenticated')::text, true); $$;
-- "procurement/tasks/issues/documents" for one project; "-" = no count.
create function pg_temp.counts(p text, purchases boolean default true) returns text language sql security invoker as $$
  select concat_ws('/', coalesce(procurement::text,'-'), coalesce(tasks::text,'-'), coalesce(issues::text,'-'), coalesce(documents::text,'-'))
    from public.get_project_tab_counts(('31680000-0000-0000-0000-0000000000' || p)::uuid, purchases); $$;

select is((select prosecdef from pg_proc where oid = 'public.get_project_tab_counts(uuid,boolean)'::regprocedure), false, 'the read runs under the rules of the caller');
select ok(has_function_privilege('authenticated', 'public.get_project_tab_counts(uuid,boolean)', 'execute'), 'a signed-in person can run it');
select ok(not has_function_privilege('anon', 'public.get_project_tab_counts(uuid,boolean)', 'execute'), 'a visitor cannot run it');
select ok(not exists (select 1 from information_schema.role_routine_grants where routine_name = 'get_project_tab_counts' and grantee = 'PUBLIC'), 'it is not granted to everyone');

set local role authenticated;
select pg_temp.as_user('a1');
select is(pg_temp.counts('d1'), '4/3/2/3', 'Admin: every purchase, task, issue and document');
select is(pg_temp.counts('d1', false), '-/3/2/3', 'purchases are not counted unless they are asked for');
select is((select procurement from get_project_tab_counts('31680000-0000-0000-0000-0000000000d1')), null, 'purchases are left out by default');
select is(pg_temp.counts('d3'), '-/1/-/0', 'a deal has no Procurement or Issues tab, so neither is counted');
select is(pg_temp.counts('d4'), '-/0/-/0', 'a lost deal has neither tab');
select is(pg_temp.counts('d5'), '0/0/0/0', 'an empty tab counts zero, which is not the same as unknown');
select is((select documents from get_project_tab_counts('31680000-0000-0000-0000-0000000000d1')),
  (project_document_register_page('31680000-0000-0000-0000-0000000000d1', '{}') ->> 'registerTotal')::int, 'Admin: the number the Documents tab reports');
select pg_temp.as_user('a2');
select is(pg_temp.counts('d1'), '4/3/2/2', 'Executive: the restricted document is not counted');
select pg_temp.as_user('a3');
select is(pg_temp.counts('d1'), '4/3/2/2', 'Finance: the same');
select pg_temp.as_user('a4');
select is(pg_temp.counts('d1'), '4/3/2/2', 'the Project Manager of the project: all its purchases');
select pg_temp.as_user('a6');
select is(pg_temp.counts('d1'), '1/3/2/2', 'another Project Manager: the purchases they asked for, as their list shows');
select pg_temp.as_user('a7');
select is(pg_temp.counts('d1'), '4/3/2/2', 'the Operational Manager: every purchase of the project');
select pg_temp.as_user('a5');
select is(pg_temp.counts('d1'), '1/3/2/2', 'Engineer: their own purchase');
select is((select documents from get_project_tab_counts('31680000-0000-0000-0000-0000000000d1')),
  (project_document_register_page('31680000-0000-0000-0000-0000000000d1', '{}') ->> 'registerTotal')::int, 'Engineer: the number the Documents tab reports');
select pg_temp.as_user('b1');
select is((select count(*)::int from get_project_tab_counts('31680000-0000-0000-0000-0000000000d1', true)), 0, 'a caller of another organisation gets nothing');
select throws_ok($$ select * from get_project_tab_counts(null) $$, '22004', null, 'a project is required');

-- The setting that hides prices hides amounts, not purchases: the list still shows the row, so it still counts.
reset role;
update organizations set hide_prices_from_requesters = true where id = '31680000-0000-0000-0000-0000000000a0';
set local role authenticated;
select pg_temp.as_user('a5');
select is((select count(*)::int from procurements where project_id = '31680000-0000-0000-0000-0000000000d1'), 0, 'hidden prices close the price table to the Engineer');
select is((select count(*)::int from procurements_masked where project_id = '31680000-0000-0000-0000-0000000000d1'), 1, 'their list reads the table without prices');
select is(pg_temp.counts('d1'), '1/3/2/2', 'the tab counts what that list shows');

reset role;
update profiles set status = 'disabled' where id = '31680000-0000-0000-0000-0000000000a3';
set local role authenticated;
select pg_temp.as_user('a3');
select is((select count(*)::int from get_project_tab_counts('31680000-0000-0000-0000-0000000000d1', true)), 0, 'a disabled account gets nothing');

select * from finish();
rollback;
