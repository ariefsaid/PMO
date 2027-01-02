-- 3385: supervisor_loan_crews, supervisor_may_lend_crew and actor_may_task_issue answer the same after their rules take a set.
-- 2380 proves the rules. Here the three bodies of 2380 and 2384 are kept word for word (_was_3385_*), and old = new for every person, crew and work order.
-- MUTATION NOTES (break the line in 3385; the named assertion must go red; restore):
--   mut:site_supervisor_role, mut:site_assignment_dates, mut:site_roster_dates ... 'every person has the same rights as in the earlier bodies'
--   mut:site_helper_light ......................................................... 'a field account is refused as before'
--   (the setting case repeats the comparison with built_in_roles_enabled off: same mutations, 'with the built-in roles of the organisation turned off ...')
--   ask supervisor_may_lend_crew for each crew again ............................... 'the list does not ask for each crew'
begin;
create extension if not exists pgtap;
select plan(8);

create function public._was_3385_issue(p_work_order uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
select coalesce(public.is_active_member() and (
 public.auth_role() in ('Admin','Executive','Project Manager','Finance')
 or (public.actor_holds_job_role('site_supervisor') -- mut:site_supervisor_role
 and exists(select 1 from public.work_orders w where w.id=p_work_order and w.org_id=public.auth_org_id()
 and public.native_org_today(w.org_id) between coalesce(w.start_date, '-infinity'::date) and coalesce(w.end_date, 'infinity'::date) -- mut:site_assignment_dates
 and (w.responsible_person_id=auth.uid() or exists(select 1 from public.work_order_crews r join public.crews c on c.id=r.crew_id and c.org_id=r.org_id
 where r.work_order_id=w.id and r.org_id=w.org_id and c.field_controller_id=auth.uid()
 and public.native_org_today(r.org_id) between r.valid_from and coalesce(r.valid_to,'infinity'::date))))
)),false)
$function$;

create function public._was_3385_lend(p_crew uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 perform public.assert_not_light(); -- mut:site_helper_light
 return (coalesce(public.is_active_member() and public.actor_holds_job_role('site_supervisor')
 and exists(select 1 from public.crews c where c.id=p_crew and c.org_id=public.auth_org_id() and c.archived_at is null
 and (c.field_controller_id=auth.uid() or exists(select 1 from public.work_order_crews r
 where r.crew_id=c.id and r.org_id=c.org_id
 and public.native_org_today(r.org_id) between r.valid_from and coalesce(r.valid_to,'infinity'::date) -- mut:site_roster_dates
 and public._was_3385_issue(r.work_order_id)))),false));
end $function$;

create function public._was_3385_list()
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 perform public.assert_not_light(); -- mut:site_helper_light
 return query select c.id from public.crews c where c.org_id=public.auth_org_id() and public._was_3385_lend(c.id);
end $function$;

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select md5('3385-' || s)::uuid $$;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values (pg_temp.i('a'), '3385 A', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('b'), '3385 B', 'IDR', 'UTC', true);
create temp table person (k text primary key, o text, role text, job text, status text);
-- xs holds the supervisor job role at an office level: the office rule answers first. sb is the supervisor of the other organisation.
insert into person values ('ad', 'a', 'Admin', null, 'active'), ('ex', 'a', 'Executive', null, 'active'), ('fi', 'a', 'Finance', null, 'active'), ('pm', 'a', 'Project Manager', null, 'active'),
  ('en', 'a', 'Engineer', null, 'active'), ('ss', 'a', 'Engineer', 'site_supervisor', 'active'), ('s2', 'a', 'Engineer', 'site_supervisor', 'active'), ('s3', 'a', 'Engineer', 'site_supervisor', 'active'),
  ('sx', 'a', 'Engineer', 'site_supervisor', 'disabled'), ('xs', 'a', 'Executive', 'site_supervisor', 'active'), ('fu', 'a', 'Engineer', 'field_user', 'active'),
  ('bd', 'b', 'Admin', null, 'active'), ('sb', 'b', 'Engineer', 'site_supervisor', 'active');
insert into auth.users (id, email) select pg_temp.i(k), '3385-' || k || '@example.test' from person;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) select pg_temp.i(k), pg_temp.i(o), k, '3385-' || k || '@example.test', role::user_role, status::profile_status, job from person;
insert into projects (id, org_id, name, status, currency, pmo_project_number) values
  (pg_temp.i('p1'), pg_temp.i('a'), 'One', 'Ongoing Project', 'IDR', '3385-1'), (pg_temp.i('p2'), pg_temp.i('b'), 'Two', 'Ongoing Project', 'IDR', '3385-2');
-- Work orders: 1 assigned to ss today, 2 ended, 3 not started, 4 without dates, 5 of ss2 through a crew, 6 of nobody, 7 of the other organisation.
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, currency, tax_treatment, tax_amount, responsible_person_id, start_date, end_date)
  select pg_temp.i('w' || n), pg_temp.i(o), pg_temp.i(p), 'W' || n, '3385 job ' || n, 'Issued', 0, 'IDR', 'exclusive', 0, pg_temp.i(r), current_date + f, current_date + t
    from (values (1, 'a', 'p1', 'ss', -9, 9), (2, 'a', 'p1', 'ss', -9, -3), (3, 'a', 'p1', 'ss', 3, 9), (4, 'a', 'p1', 's2', null, null), (5, 'a', 'p1', null, -9, 9), (6, 'a', 'p1', null, -9, 9),
                 (7, 'b', 'p2', 'sb', -9, 9)) x(n, o, p, r, f, t);
-- Crews: one on each work order, one controlled by s3 without a roster, one archived, one whose roster ended, one that starts later, one that was on the order of ss before.
insert into crews (id, org_id, code, name, field_controller_id, archived_at)
  select pg_temp.i('c' || n), pg_temp.i(o), 'C' || n, '3385 crew ' || n, pg_temp.i(f), case when gone then now() end
    from (values (1, 'a', null, false), (2, 'a', null, false), (3, 'a', null, false), (4, 'a', null, false), (5, 'a', 's2', false), (6, 'a', null, false), (7, 'b', null, false),
                 (8, 'a', 's3', false), (9, 'a', 'ss', true), (10, 'a', null, false), (11, 'a', null, false), (12, 'a', null, false)) x(n, o, f, gone);
insert into work_order_crews (id, org_id, work_order_id, crew_id, valid_from, valid_to)
  select pg_temp.i('r' || n), pg_temp.i(o), pg_temp.i('w' || w), pg_temp.i('c' || c), current_date + f, current_date + t
    from (values (1, 'a', 1, 1, -2, null), (2, 'a', 2, 2, -2, null), (3, 'a', 3, 3, -2, null), (4, 'a', 4, 4, -2, 5), (5, 'a', 5, 5, -2, null), (6, 'a', 6, 6, -2, null), (7, 'b', 7, 7, -2, null),
                 (9, 'a', 1, 9, -2, null), (10, 'a', 1, 10, -9, -2), (11, 'a', 1, 11, 2, null), (12, 'a', 6, 12, -2, null), (13, 'a', 1, 12, -9, -3)) x(n, o, w, c, f, t);
set local session_replication_role = origin;

-- an answer or its refusal, as the person
create function pg_temp.ask(p_sql text) returns text language plpgsql as $$
declare v text; begin execute 'select coalesce((' || p_sql || ')::text, ''none'')' into v; return v; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create temp table seen (who text, what text, was text, now text);
create function pg_temp.fill() returns void language plpgsql as $f$ declare w text; c record; begin
  for w in select k from person order by 1 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.i(w), 'role', 'authenticated')::text, true);
    insert into seen select w, 'list', pg_temp.ask('select array_agg(x) from public._was_3385_list() x'), pg_temp.ask('select array_agg(x) from public.supervisor_loan_crews() x');
    insert into seen select w, 'crew', pg_temp.ask(format('public._was_3385_lend(%L)', x)), pg_temp.ask(format('public.supervisor_may_lend_crew(%L)', x))
      from (select id as x from crews where name like '3385 crew %' union all select pg_temp.i('unknown') union all select null) q;
    insert into seen select w, 'order', pg_temp.ask(format('public._was_3385_issue(%L)', x)), pg_temp.ask(format('public.actor_may_task_issue(%L)', x))
      from (select id as x from work_orders where title like '3385 job %' union all select pg_temp.i('unknown') union all select null) q;
  end loop; end $f$;
select pg_temp.fill();
select is((select string_agg(distinct who || ' ' || what, ', ') from seen where was is distinct from now), null, 'every person has the same rights as in the earlier bodies, and the list has the same crews in the same order');
select is((select string_agg(who || ' ' || n, ', ' order by who) from (select who, count(*) n from seen where what = 'crew' and now = 'true' group by who) x), 's2 2, s3 1, sb 1, ss 1, xs 7',
  'the comparison has people who may lend crews, and people who may not');
select is((select count(*) from seen), 13 * (1 + 14 + 9)::bigint, 'and it asked about each crew and each work order, a record that is not known and no record');
select is((select string_agg(distinct left(now, 20), ',') from seen where who = 'fu' and what in ('list', 'crew')), '42501 LIGHT_ACCOUNT:', 'a field account is refused as before');
select ok(pg_get_functiondef('public.supervisor_loan_crews()'::regprocedure) !~ 'supervisor_may_lend_crew', 'the list does not ask for each crew');
select ok((select bool_and(p.prosecdef and p.provolatile = 's') and count(*) = 5 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('actor_may_task_issue', 'supervisor_may_lend_crew', 'supervisor_loan_crews', 'actor_task_issue_work_orders', 'supervisor_lendable_crews')), 'all five are stable definer functions');
select is((select string_agg(r || ' ' || f, ', ' order by r, f) from unnest(array['anon', 'authenticated']) r,
    unnest(array['actor_may_task_issue(uuid)', 'supervisor_may_lend_crew(uuid)', 'supervisor_loan_crews()', 'actor_task_issue_work_orders(uuid[])', 'supervisor_lendable_crews(uuid[])']) f
    where has_function_privilege(r, 'public.' || f, 'execute')), 'authenticated actor_may_task_issue(uuid), authenticated supervisor_loan_crews(), authenticated supervisor_may_lend_crew(uuid)',
  'the grants are the same, and the two set functions are closed to the API');
-- the built-in roles of the organisation turned off (inside this transaction): the people keep the key they hold, and old and new answer the same
delete from seen;
update organizations set built_in_roles_enabled = false where id = pg_temp.i('a');
select pg_temp.fill();
select is((select string_agg(distinct who || ' ' || what, ', ') from seen where was is distinct from now), null, 'with the built-in roles of the organisation turned off, every person has the same rights as in the earlier bodies');
update organizations set built_in_roles_enabled = true where id = pg_temp.i('a');
select * from finish();
rollback;
