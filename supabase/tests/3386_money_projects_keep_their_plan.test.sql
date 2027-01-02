-- 3386: actor_money_projects keeps its plan on a connection, and answers the same.
-- 3066 proves the projects and 3324 the figures of the boards. Here the body of 3066 is kept word for word (_was_3386), and old = new for every role.
-- MUTATION NOTES: drop mut:pm_scope_deputy or a stand-in rule ... 'MPP-001 ...'; "language sql" again ... 'MPP-003 ...'
\set pfx 3386
begin;
create extension if not exists pgtap;
select plan(6);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc

create function public._was_3386()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select p.id from public.projects p
   where public.assert_not_light() and p.org_id = (select public.auth_org_id())
     and (p.project_manager_id = (select auth.uid())                                                         -- mut:pm_scope_own
          or p.deputy_manager_id = (select auth.uid())                                                       -- mut:pm_scope_deputy
          or p.project_manager_id in (
               select s.delegator_id from public.approval_stand_ins s
                where s.org_id = (select public.auth_org_id()) and s.stand_in_id = (select auth.uid()) and s.revoked_at is null
                  and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on)
          or p.deputy_manager_id in (
               select s.delegator_id from public.approval_stand_ins s
                where s.org_id = (select public.auth_org_id()) and s.stand_in_id = (select auth.uid()) and s.revoked_at is null and s.covers_spending
                  and (select public.native_org_today(public.auth_org_id())) between s.starts_on and s.ends_on))          -- mut:pm_scope_deputy_standin
$function$;

grant execute on function public._was_3386() to authenticated;
-- a4 manages c1 to c4. c2 goes to a5 with a4 as the deputy, and c3 to a5, so each manager has a part of the projects.
-- a5 also has a project without an order from the fixture. aa stands in for a4 with spending, and a6 stands in for a4 without it.
set local session_replication_role = replica;
update projects set project_manager_id = pg_temp.lid('a5'), deputy_manager_id = pg_temp.lid('a4') where id = pg_temp.lid('c2');
update projects set project_manager_id = pg_temp.lid('a5') where id = pg_temp.lid('c3');
insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, covers_spending, created_by)
select p.org_id, p.id, pg_temp.lid(s.who), current_date - 2, current_date + 2, s.spends, p.id
  from profiles p, (values ('aa', true), ('a6', false)) s(who, spends) where p.id = pg_temp.lid('a4');
set local session_replication_role = origin;
create temp table seen as
  select u as who, (select string_agg(r, E'\n') from pg_temp.as_user(u, 'select coalesce(string_agg(x::text, '','' order by n), ''none'') from public._was_3386() with ordinality q(x, n)') r) as was,
         (select string_agg(r, E'\n') from pg_temp.as_user(u, 'select coalesce(string_agg(x::text, '','' order by n), ''none'') from public.actor_money_projects() with ordinality q(x, n)') r) as now,
         (select string_agg(r, E'\n') from pg_temp.as_user(u, 'select public.work_order_dashboard_costs(null)::text') r) as board
    from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'aa', 'b1']) u;
select is((select string_agg(who, ', ') from seen where was is distinct from now), null, 'MPP-001 every role reads the same projects in the same order, and the same refusals');
select is((select string_agg(who || ' ' || cardinality(string_to_array(now, ',')), ', ' order by who) from seen where now ~ '^[0-9a-f]{8}-'),
  'a4 3, a5 3, a6 2, aa 3', 'MPP-001 a manager has the own and the deputy projects, a stand-in the same when it covers spending');
select is((select string_agg(who || ' ' || n, ', ' order by who) from (select who, (length(board) - length(replace(board, 'workOrderId', ''))) / length('workOrderId') as n from seen where board like '[%') q),
  'a1 5, a2 5, a3 5, a4 4, a5 2, aa 5, b1 0', 'MPP-002 the board of work order costs shows each manager the orders of their own projects, and the office all');
select is((select count(*) from pg_backend_memory_contexts m where m.name = 'CachedPlanSource' and m.ident like '%mut:pm_scope_own%'), 1::bigint, 'MPP-003 the connection keeps one plan for the list of projects');
select ok((select p.prosecdef and p.provolatile = 's' and p.proretset from pg_proc p where p.oid = 'public.actor_money_projects()'::regprocedure), 'MPP-004 the list of projects keeps its security mode');
select is((select string_agg(r, ', ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.actor_money_projects()', 'execute')),
  'authenticated, service_role', 'MPP-004 the grants are the same');
select * from finish();
rollback;
