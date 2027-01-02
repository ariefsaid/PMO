-- 3375: dsr_may_validate and dsr_supervisor_validates_wo keep their plan on a connection and answer the same.
-- 2835, 2886 and 3186 prove the rules. Here the bodies of 2835 and 2886 are kept word for word (_was_3375_*), and old = new for every role, project and work order.
-- MUTATION NOTES (break the line in 3375; the named assertion must go red; restore):
--   mut:pcm_dsr_validate, mut:ss_dsr_wo_scope, mut:ss_dsr_default_only .. 'every person has the same right as in the earlier body'
--   "language sql" again ................................................ 'the connection keeps one plan for each right'
begin;
create extension if not exists pgtap;
select plan(6);

create function public._was_3375_may(p_project uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(public.is_active_member() and exists (
    select 1 from public.projects p
     where p.id = p_project and p.org_id = public.auth_org_id()
       and (public.auth_role() in ('Admin','Finance')
            or (public.auth_role() = 'Project Manager' and p.project_manager_id = auth.uid())
            or public.actor_has_role_capability('daily_report_validate')                       -- mut:rr_dsr_capability
            or (select public.actor_holds_job_role('project_control_manager')))), false)                  -- mut:pcm_dsr_validate
$function$;

create function public._was_3375_sup(p_org uuid, p_profile uuid, p_wo uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  select coalesce(exists (
    select 1
      from public.organizations o
      join public.profiles pr on pr.id = p_profile and pr.org_id = o.id
      join public.work_orders w on w.id = p_wo and w.org_id = o.id
      cross join lateral (select public.native_org_today(o.id) as today) d
     where o.id = p_org
       and coalesce(cardinality(o.daily_report_validate_roles), 0) = 0                              -- mut:ss_dsr_default_only
       and pr.status = 'active' and pr.built_in_role = 'site_supervisor'                             -- the held key only
       and w.status <> 'Cancelled'
       and d.today between coalesce(w.start_date, '-infinity'::date) and coalesce(w.end_date, 'infinity'::date)
       and (w.responsible_person_id = pr.id                                                          -- mut:ss_dsr_wo_scope
            or exists (select 1 from public.work_order_crews r join public.crews c on c.id = r.crew_id and c.org_id = r.org_id
                        where r.work_order_id = w.id and r.org_id = w.org_id and c.field_controller_id = pr.id
                          and d.today between r.valid_from and coalesce(r.valid_to, 'infinity'::date)))), false)
$function$;

create function pg_temp.i(s text) returns uuid language sql immutable as $$ select md5('3375-' || s)::uuid $$;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values (pg_temp.i('a'), '3375 A', 'IDR', 'UTC', true), (pg_temp.i('b'), '3375 B', 'IDR', 'UTC', true);
create temp table person (k text primary key, o text, role text, job text, status text);
insert into person values ('ad', 'a', 'Admin', null, 'active'), ('ex', 'a', 'Executive', null, 'active'), ('fi', 'a', 'Finance', null, 'active'), ('pm', 'a', 'Project Manager', null, 'active'),
  ('pm2', 'a', 'Project Manager', null, 'active'), ('en', 'a', 'Engineer', null, 'active'), ('ss', 'a', 'Engineer', 'site_supervisor', 'active'), ('ss2', 'a', 'Engineer', 'site_supervisor', 'active'),
  ('sx', 'a', 'Engineer', 'site_supervisor', 'disabled'), ('pc', 'a', 'Engineer', 'project_control_manager', 'active'), ('fu', 'a', 'Engineer', 'field_user', 'active'), ('bd', 'b', 'Admin', null, 'active');
insert into auth.users (id, email) select pg_temp.i(k), '3375-' || k || '@example.test' from person;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) select pg_temp.i(k), pg_temp.i(o), k, '3375-' || k || '@example.test', role::user_role, status::profile_status, job from person;
insert into projects (id, org_id, name, status, currency, pmo_project_number, project_manager_id) values
  (pg_temp.i('p1'), pg_temp.i('a'), 'One', 'Ongoing Project', 'IDR', '3375-1', pg_temp.i('pm')), (pg_temp.i('p2'), pg_temp.i('a'), 'Two', 'Ongoing Project', 'IDR', '3375-2', pg_temp.i('pm2')),
  (pg_temp.i('p3'), pg_temp.i('b'), 'Three', 'Ongoing Project', 'IDR', '3375-3', null);
insert into crews (id, org_id, code, name, field_controller_id) values (pg_temp.i('c'), pg_temp.i('a'), 'C1', 'Crew', pg_temp.i('ss2'));
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, currency, tax_treatment, tax_amount, responsible_person_id, start_date, end_date)
  select pg_temp.i('w' || n), pg_temp.i(case when p = 3 then 'b' else 'a' end), pg_temp.i('p' || p), 'W' || n, 'Job ' || n, s::work_order_status, 0, 'IDR', 'exclusive', 0, pg_temp.i(r), current_date + f, current_date + t
    from (values (1, 1, 'Issued', 'ss', -9, 9), (2, 1, 'Cancelled', 'ss', -9, 9), (3, 2, 'Issued', 'ss', -9, -3), (4, 2, 'Issued', 'ss2', null, null), (5, 2, 'Issued', 'sx', -9, 9),
                 (6, 1, 'Issued', null, -9, 9), (7, 3, 'Issued', 'bd', -9, 9), (8, 1, 'Issued', 'en', -9, 9)) x(n, p, s, r, f, t);
insert into work_order_crews (id, org_id, work_order_id, crew_id, valid_from) values (pg_temp.i('r'), pg_temp.i('a'), pg_temp.i('w6'), pg_temp.i('c'), current_date - 2);
set local session_replication_role = origin;

create function pg_temp.compare() returns table (who text, asked bigint, differ bigint, yes bigint) language plpgsql as $$
begin
  for who in select k from person order by 1 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.i(who), 'role', 'authenticated')::text, true);
    select count(*), count(*) filter (where n is distinct from w), count(*) filter (where n) into asked, differ, yes from (
      select public.dsr_may_validate(p.id) n, public._was_3375_may(p.id) w from projects p where p.name in ('One', 'Two', 'Three')
      union all select public.dsr_supervisor_validates_wo(pg_temp.i(o), auth.uid(), w.id), public._was_3375_sup(pg_temp.i(o), auth.uid(), w.id) from work_orders w, unnest(array['a', 'b']) o where w.title like 'Job %') x;
    return next;
  end loop;
end $$;
create temp table seen as select * from pg_temp.compare();
update organizations set daily_report_validate_roles = array['project_control_manager'] where id = pg_temp.i('a');
insert into seen select who || ' with a list', asked, differ, yes from pg_temp.compare();
select is((select string_agg(who, ', ') from seen where differ > 0), null, 'every person has the same right as in the earlier body, with and without a list of validators');
select is((select string_agg(who, ', ' order by who) from seen where yes > 0 and who !~ 'list'), 'ad, bd, en, fi, pc, pm, pm2, ss, ss2', 'the comparison has people with the right and people without it');
select is((select sum(asked) from seen), 12 * 2 * (3 + 2 * 8)::numeric, 'and it asked about each project and each work order');
select is((select count(*) from pg_backend_memory_contexts m where m.name = 'CachedPlanSource' and (m.ident like '%mut:ss_dsr_wo_scope%' or m.ident like '%project_control_manager%' and m.ident like '%mut:rr_dsr_capability%')), 2::bigint,
  'the connection keeps one plan for each right');
select ok((select bool_and(p.prosecdef and p.provolatile = 's') and count(*) = 2 from pg_proc p where p.oid in ('public.dsr_may_validate(uuid)'::regprocedure, 'public.dsr_supervisor_validates_wo(uuid,uuid,uuid)'::regprocedure)), 'both keep their security mode');
select is((select string_agg(r || ' ' || f, ', ' order by r, f) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['dsr_may_validate(uuid)', 'dsr_supervisor_validates_wo(uuid,uuid,uuid)']) f
    where has_function_privilege(r, 'public.' || f, 'execute')), 'authenticated dsr_may_validate(uuid), service_role dsr_may_validate(uuid)', 'the grants are the same');
select * from finish();
rollback;
