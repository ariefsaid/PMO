-- 3066_money_projects_ask_org_day_once.test.sql: the projects whose money a caller may read are the same as before
-- (own, deputy, and the stand-in lists), and the list no longer asks for the organisation's day once for each project.
begin;
create extension if not exists pgtap;
select plan(14);

insert into organizations (id, name, default_currency, built_in_roles_enabled, default_timezone) values
  ('30660000-0000-0000-0000-00000000000a', 'MP Org',   'IDR', true, 'Asia/Jakarta'),
  ('30660000-0000-0000-0000-00000000000b', 'MP Other', 'IDR', true, 'UTC');
insert into auth.users (id, email)
select ('30660000-0000-0000-0000-0000000000' || n)::uuid, 'mp66-' || n || '@example.com'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1']) n;
insert into profiles (id, org_id, full_name, email, role, status)
select ('30660000-0000-0000-0000-0000000000' || n)::uuid,
       case when n = 'b1' then '30660000-0000-0000-0000-00000000000b' else '30660000-0000-0000-0000-00000000000a' end::uuid,
       'MP ' || n, 'mp66-' || n || '@example.com', 'Project Manager', 'active'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1']) n;
-- a1 manages p1, deputy on p2; a2 manages p2 and p3; p4 is a project nobody here manages
insert into projects (id, org_id, name, status, project_manager_id, deputy_manager_id) values
  ('30660000-0000-0000-0000-0000000000d1', '30660000-0000-0000-0000-00000000000a', 'MP p1', 'Ongoing Project', '30660000-0000-0000-0000-0000000000a1', null),
  ('30660000-0000-0000-0000-0000000000d2', '30660000-0000-0000-0000-00000000000a', 'MP p2', 'Ongoing Project', '30660000-0000-0000-0000-0000000000a2', '30660000-0000-0000-0000-0000000000a1'),
  ('30660000-0000-0000-0000-0000000000d3', '30660000-0000-0000-0000-00000000000a', 'MP p3', 'Ongoing Project', '30660000-0000-0000-0000-0000000000a2', null),
  ('30660000-0000-0000-0000-0000000000d4', '30660000-0000-0000-0000-00000000000a', 'MP p4', 'Ongoing Project', null, null),
  ('30660000-0000-0000-0000-0000000000d5', '30660000-0000-0000-0000-00000000000b', 'MP other', 'Ongoing Project', '30660000-0000-0000-0000-0000000000b1', null);
set local session_replication_role = replica;
insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, created_by, covers_spending, revoked_at) values
  -- a3 stands in for a1, marked for spending: reads p1 (a1 manages) and p2 (a1 is deputy)
  ('30660000-0000-0000-0000-00000000000a', '30660000-0000-0000-0000-0000000000a1', '30660000-0000-0000-0000-0000000000a3', current_date - 2, current_date + 2, '30660000-0000-0000-0000-0000000000a1', true,  null),
  -- a4 stands in for a2, not marked: reads p2 and p3 through the manager list only
  ('30660000-0000-0000-0000-00000000000a', '30660000-0000-0000-0000-0000000000a2', '30660000-0000-0000-0000-0000000000a4', current_date - 2, current_date + 2, '30660000-0000-0000-0000-0000000000a2', false, null),
  -- a5: the window ended
  ('30660000-0000-0000-0000-00000000000a', '30660000-0000-0000-0000-0000000000a2', '30660000-0000-0000-0000-0000000000a5', current_date - 9, current_date - 3, '30660000-0000-0000-0000-0000000000a2', true,  null),
  -- a6: revoked
  ('30660000-0000-0000-0000-00000000000a', '30660000-0000-0000-0000-0000000000a2', '30660000-0000-0000-0000-0000000000a6', current_date - 2, current_date + 2, '30660000-0000-0000-0000-0000000000a2', true,  now()),
  -- a7: stands in for the manager of the other organisation: nothing here
  ('30660000-0000-0000-0000-00000000000b', '30660000-0000-0000-0000-0000000000b1', '30660000-0000-0000-0000-0000000000a7', current_date - 2, current_date + 2, '30660000-0000-0000-0000-0000000000b1', true,  null);
set local session_replication_role = origin;

create or replace function pg_temp.act(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', ('30660000-0000-0000-0000-0000000000' || p_uid)::uuid, 'role', 'authenticated')::text, true) $$;
-- The 2951 definition of the list, written out, to compare with the function.
create or replace function pg_temp.reference() returns setof uuid language sql stable as $$
  select p.id from public.projects p
   where public.assert_not_light() and p.org_id = public.auth_org_id()
     and (p.project_manager_id = auth.uid() or p.deputy_manager_id = auth.uid()
          or p.project_manager_id in (select s.delegator_id from public.approval_stand_ins s
                where s.org_id = p.org_id and s.stand_in_id = auth.uid() and s.revoked_at is null
                  and public.native_org_today(p.org_id) between s.starts_on and s.ends_on)
          or p.deputy_manager_id in (select s.delegator_id from public.approval_stand_ins s
                where s.org_id = p.org_id and s.stand_in_id = auth.uid() and s.revoked_at is null and s.covers_spending
                  and public.native_org_today(p.org_id) between s.starts_on and s.ends_on)) $$;
create or replace function pg_temp.mine(p_sql text) returns text language plpgsql as $$
declare v text; begin execute p_sql into v; return v; end $$;

select pg_temp.act('a1');
select is((select string_agg(right(x::text, 1), ',' order by x) from public.actor_money_projects() x), '1,2', 'a manager reads the project they manage and the one they are deputy for');
select pg_temp.act('a2');
select is((select string_agg(right(x::text, 1), ',' order by x) from public.actor_money_projects() x), '2,3', 'the other manager reads theirs');
select pg_temp.act('a3');
select is((select string_agg(right(x::text, 1), ',' order by x) from public.actor_money_projects() x), '1,2', 'a stand-in marked for spending reads the projects of the manager and of the deputy');
select pg_temp.act('a4');
select is((select string_agg(right(x::text, 1), ',' order by x) from public.actor_money_projects() x), '2,3', 'a stand-in that is not marked reads the projects the manager manages');
select pg_temp.act('a5');
select is((select count(*)::int from public.actor_money_projects()), 0, 'a stand-in whose window ended reads nothing');
select pg_temp.act('a6');
select is((select count(*)::int from public.actor_money_projects()), 0, 'a revoked stand-in reads nothing');
select pg_temp.act('a7');
select is((select count(*)::int from public.actor_money_projects()), 0, 'a stand-in for another organisation reads nothing here');
select pg_temp.act('b1');
select is((select string_agg(right(x::text, 1), ',' order by x) from public.actor_money_projects() x), '5', 'the other organisation reads only its own project');

-- The same answer as the 2951 definition for every account.
select is((select count(*)::int from (
  select n from unnest(array['a1','a2','a3','a4','a5','a6','a7','b1']) n
   where (select pg_temp.act(n) is not null)
     and (select coalesce(string_agg(x::text, ',' order by x), '') from public.actor_money_projects() x)
         is distinct from (select coalesce(string_agg(x::text, ',' order by x), '') from pg_temp.reference() x)) d), 0,
  'every account reads the same projects as the earlier definition');

-- Shape: still a definer function, closed to visitors, and the stand-in lists no longer read the project row.
select ok((select prosecdef from pg_proc where oid = 'public.actor_money_projects()'::regprocedure), 'it is still a definer function');
select ok(not has_function_privilege('anon', 'public.actor_money_projects()', 'execute'), 'it is closed to visitors');
select ok(pg_get_functiondef('public.actor_money_projects()'::regprocedure) !~ 'native_org_today\(p\.org_id\)', 'the day is not asked once for each project');
select ok(pg_get_functiondef('public.actor_money_projects()'::regprocedure) !~ 's\.org_id = p\.org_id', 'the stand-in lists do not read the project row');
select ok(pg_get_functiondef('public.actor_money_projects()'::regprocedure) ~ 'mut:pm_scope_deputy_standin', 'the mutation marker is kept');

select * from finish();
rollback;
