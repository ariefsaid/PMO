-- 3172 (#3071): the faster billing_unaccepted_progress gives the answers of the body it replaced (2282), kept below as a copy, for every
-- role, for one project and for all projects, and it never pairs every row with every other row.
begin;
create extension if not exists pgtap;
select plan(24);

CREATE OR REPLACE FUNCTION pg_temp.old_unaccepted_progress(p_project uuid DEFAULT NULL::uuid)
 RETURNS TABLE(project_id uuid, project_name text, boq_item_id uuid, item_code text, description text, unit text, quantity text, today date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with tz as (
    select coalesce((select o.default_timezone from public.organizations o where o.id = public.auth_org_id()), 'UTC') as name
  ), local_period as (
    select public.org_current_month(tz.name, now()) as month,
           (now() at time zone tz.name)::date as today
      from tz
  ), projects_in_scope as (
    select p.id, p.name
      from public.projects p
     where p.org_id = public.auth_org_id()
       and public.is_active_member()
       and public.auth_role() in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and p.archived_at is null
       and (p_project is null or p.id = p_project)
  ), latest_progress as (
    select distinct on (e.project_id) e.project_id, e.id
      from public.project_progress_entries e
      join projects_in_scope p on p.id = e.project_id
      cross join local_period lp
     where e.month <= lp.month
     order by e.project_id, e.month desc
  ), assessed as (
    select lp.project_id, q.boq_item_id, q.quantity_to_date
      from latest_progress lp
      join public.progress_assessment_quantities q on q.entry_id = lp.id
  ), latest_acceptance as (
    select distinct on (a.work_order_id) a.work_order_id, a.id
      from public.work_order_acceptances a
      join projects_in_scope p on p.id = a.project_id
     where a.status = 'Confirmed'
     order by a.work_order_id, a.confirmed_at desc, a.id desc
  ), allocations as (
    select wo.project_id, wl.boq_item_id, al.quantity
      from projects_in_scope p
      join public.work_orders wo on wo.project_id = p.id
      join public.work_order_lines wl on wl.work_order_id = wo.id
        and wl.org_id = public.auth_org_id()
      left join latest_acceptance la on la.work_order_id = wo.id
      left join public.work_order_acceptance_lines al
        on al.acceptance_id = la.id and al.boq_item_id = wl.boq_item_id
     where wo.status <> 'Cancelled'
  ), accepted as (
    select project_id, boq_item_id, sum(quantity) as quantity
      from allocations
     where quantity is not null
     group by project_id, boq_item_id
  )
  select p.id,
         p.name,
         b.id,
         b.item_code,
         b.description,
         b.unit,
         (a.quantity_to_date - coalesce(ac.quantity, 0))::text,
         lp.today
    from assessed a
    join projects_in_scope p on p.id = a.project_id
    join public.boq_items b on b.id = a.boq_item_id
      and b.project_id = a.project_id and b.org_id = public.auth_org_id()
    left join accepted ac on ac.project_id = a.project_id and ac.boq_item_id = a.boq_item_id
    cross join local_period lp
   where a.quantity_to_date > coalesce(ac.quantity, 0)
   order by (a.quantity_to_date - coalesce(ac.quantity, 0)) desc,
            p.name, b.line_no nulls last, b.created_at, b.id
   limit 501
$function$;

insert into organizations (id, name, default_timezone) values
  ('31720000-0000-0000-0000-0000000000a1', 'UP Org', 'Asia/Jakarta'),
  ('31720000-0000-0000-0000-0000000000a2', 'UP Other', 'UTC'),
  ('31720000-0000-0000-0000-0000000000a3', 'UP Empty', 'UTC');
create temp table who (n int, role user_role, org text, status profile_status, light text);
insert into who values (1, 'Admin', 'a1', 'active', null), (2, 'Executive', 'a1', 'active', null), (3, 'Project Manager', 'a1', 'active', null),
  (4, 'Finance', 'a1', 'active', null), (5, 'Engineer', 'a1', 'active', null), (6, 'Finance', 'a1', 'disabled', null),
  (7, 'Engineer', 'a1', 'active', 'field_user'), (8, 'Finance', 'a2', 'active', null), (9, 'Finance', 'a3', 'active', null);
insert into auth.users (id, email) select ('31720000-0000-0000-0000-0000000000b' || n)::uuid, 'up-' || n || '@example.invalid' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select ('31720000-0000-0000-0000-0000000000b' || n)::uuid, ('31720000-0000-0000-0000-0000000000' || org)::uuid, 'UP ' || n, 'up-' || n || '@example.invalid', role, status, light from who;

-- ids: uuid(kind, project, item). Projects 1-60 carry volume, 61-69 one case each, 70 the other organisation.
create function pg_temp.u(k text, p int, i int default 0) returns uuid language sql immutable as $$
  select ('31720000-0000-0000-' || k || '-' || lpad(p::text, 6, '0') || lpad(i::text, 6, '0'))::uuid $$;
create temp table proj (p int, name text, archived boolean);
insert into proj select p, 'UP volume ' || (p % 7), false from generate_series(1, 60) p;   -- names repeat, so the order needs its later keys
insert into proj values (61, 'UP no acceptance', false), (62, 'UP withdrawn', false), (63, 'UP archived', true), (64, 'UP cancelled order', false),
  (65, 'UP two orders', false), (66, 'UP months', false), (67, 'UP order without the item', false), (68, 'UP no assessment', false),
  (69, 'UP same time', false), (70, 'UP foreign', false);
insert into projects (id, org_id, name, status, currency, archived_at)
select pg_temp.u('0001', p), case when p = 70 then '31720000-0000-0000-0000-0000000000a2' else '31720000-0000-0000-0000-0000000000a1' end::uuid,
       name, 'Ongoing Project', 'IDR', case when archived then now() end from proj;

-- Settled rows are written as they are: the guards allow confirmation and withdrawal only through their functions.
set local session_replication_role = replica;
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis, line_no)
select pg_temp.u('0002', p.p, i), o.org_id, o.id, 'I' || i, 'Item ' || i, 'm', 100, 10, 'unit_rate', case when i % 4 <> 0 then i % 3 end   -- some have no line number
  from proj p join projects o on o.id = pg_temp.u('0001', p.p) cross join generate_series(1, 12) i;
create temp table entry (p int, back int);
insert into entry select p, 0 from proj where p not in (66, 68);
insert into entry values (66, 2), (66, 1), (66, -1);                                       -- the next month does not count yet
insert into project_progress_entries (id, org_id, project_id, month, pct_complete)
select pg_temp.u('0003', e.p, e.back + 5), o.org_id, o.id,
       (public.org_current_month(g.default_timezone, now()) - make_interval(months => e.back))::date, 50
  from entry e join projects o on o.id = pg_temp.u('0001', e.p) join organizations g on g.id = o.org_id;
insert into progress_assessment_quantities (org_id, entry_id, boq_item_id, quantity_to_date)
select o.org_id, pg_temp.u('0003', e.p, e.back + 5), pg_temp.u('0002', e.p, i),
       case when i = 12 then 0 else 20 + (e.p * i) % 5 - e.back + 0.125 end                -- item 12 is measured at zero
  from entry e join projects o on o.id = pg_temp.u('0001', e.p) cross join generate_series(1, 12) i;
create temp table wo (p int, w int, status work_order_status);
insert into wo select p, 1, (case when p = 64 then 'Cancelled' else 'Issued' end)::work_order_status from proj;
insert into wo values (65, 2, 'Issued');
insert into work_orders (id, org_id, project_id, title, status, order_value, currency, tax_treatment, tax_amount, wo_number)
select pg_temp.u('0004', wo.p, w), o.org_id, o.id, 'UP order', wo.status, 1000, 'IDR', 'exclusive', 0, 'UP-' || wo.p || '-' || w
  from wo join projects o on o.id = pg_temp.u('0001', wo.p);
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity)
select o.org_id, pg_temp.u('0004', wo.p, w), pg_temp.u('0002', wo.p, i), 30
  from wo join projects o on o.id = pg_temp.u('0001', wo.p) cross join generate_series(1, 12) i
 where not (wo.p = 67 and i = 1);
-- k, the order in which the acceptances were confirmed: the latest confirmed one counts.
create temp table acc (p int, w int, k int, status text, at timestamptz);
insert into acc select p, 1, k, 'Confirmed', now() - make_interval(days => 9 - k) from proj cross join generate_series(1, 2) k where p <> 61 and p not in (62, 69);
insert into acc values (65, 2, 1, 'Confirmed', now()), (62, 1, 1, 'Confirmed', now() - interval '3 days'), (62, 1, 2, 'Withdrawn', null), (62, 1, 3, 'Draft', null),
  (69, 1, 1, 'Confirmed', now()), (69, 1, 2, 'Confirmed', now());                        -- confirmed at the same time: the higher id counts
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, is_final, status, prepared_by, confirmed_by, confirmed_at, confirm_basis, withdrawn_at)
select pg_temp.u('0005', a.p, a.w * 10 + k), o.org_id, o.id, pg_temp.u('0004', a.p, a.w), current_date, false, a.status, '31720000-0000-0000-0000-0000000000b4',
       case when a.status = 'Confirmed' then '31720000-0000-0000-0000-0000000000b4'::uuid end, a.at, case when a.status = 'Confirmed' then 'standard' end,
       case when a.status = 'Withdrawn' then now() end
  from acc a join projects o on o.id = pg_temp.u('0001', a.p);
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity)
select pg_temp.u('0005', a.p, a.w * 10 + k), pg_temp.u('0002', a.p, i), case when i = 11 then 99 else a.k * 3 + i * 0.5 end   -- item 11 is accepted beyond its measure
  from acc a cross join generate_series(1, 12) i where i <> 10;                            -- item 10 has no accepted quantity
set local session_replication_role = origin;

create function pg_temp.act(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '31720000-0000-0000-0000-0000000000b' || p_n, 'role', 'authenticated')::text, true) $$;
-- Every column of every row, with its place in the list.
create function pg_temp.old_rows(p_project uuid) returns setof text language sql as $$
  select t::text from pg_temp.old_unaccepted_progress(p_project) with ordinality t $$;
create function pg_temp.new_rows(p_project uuid) returns setof text language sql as $$
  select t::text from public.billing_unaccepted_progress(p_project) with ordinality t $$;
-- 'rows for all projects / rows over each project alone', or the first project whose answer differs.
create function pg_temp.compare(p_n int) returns text language plpgsql as $$
declare v_old text[]; v_new text[]; v_all int; v_each int := 0; v_p uuid;
begin
  perform pg_temp.act(p_n);
  set local role authenticated;
  foreach v_p in array array[null::uuid] || array(select pg_temp.u('0001', p) from generate_series(58, 71) p) loop
    v_old := array(select pg_temp.old_rows(v_p));
    v_new := array(select pg_temp.new_rows(v_p));
    if v_old is distinct from v_new then
      reset role;
      return format('different for %s: %s, not %s', coalesce(v_p::text, 'all projects'), v_new[1:3], v_old[1:3]);
    end if;
    if v_p is null then v_all := cardinality(v_new); else v_each := v_each + cardinality(v_new); end if;
  end loop;
  reset role;
  return v_all || '/' || v_each;
end $$;
create function pg_temp.items(p_n int, p_p int) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(p_n);
  set local role authenticated;
  select string_agg(t.item_code || '=' || t.quantity, ' ' order by t.ordinality) into v
    from public.billing_unaccepted_progress(pg_temp.u('0001', p_p)) with ordinality t;
  reset role;
  return v;
end $$;

select is(pg_temp.compare(1), '501/102', 'Admin: the same rows as the old body');
select is(pg_temp.compare(2), '501/102', 'Executive: the same rows as the old body');
select is(pg_temp.compare(3), '501/102', 'Project Manager: the same rows as the old body');
select is(pg_temp.compare(4), '501/102', 'Finance: the same rows as the old body');
select is(pg_temp.compare(5), '0/0', 'Engineer: the same rows as the old body');
select is(pg_temp.compare(6), '0/0', 'a disabled Finance account: the same rows as the old body');
select is(pg_temp.compare(7), '0/0', 'a field account: the same rows as the old body');
select is(pg_temp.compare(8), '10/10', 'Finance of another organisation: the same rows as the old body');
select is(pg_temp.compare(9), '0/0', 'Finance of an organisation without projects: the same rows as the old body');

select is(pg_temp.items(4, 61), 'I9=24.125 I4=24.125 I3=23.125 I8=23.125 I7=22.125 I2=22.125 I6=21.125 I1=21.125 I11=21.125 I10=20.125 I5=20.125', 'a work order with no acceptance leaves the whole measure');
select is(pg_temp.items(4, 62), 'I10=20.125 I2=20.125 I1=18.625 I4=18.125 I7=17.625 I3=16.625 I6=16.125 I9=15.625 I5=14.625 I8=14.125', 'a withdrawn or draft acceptance does not count, the confirmed one does');
select is(pg_temp.items(4, 63), null, 'an archived project is left out');
select is(pg_temp.items(4, 64), 'I6=24.125 I1=24.125 I11=24.125 I7=23.125 I2=23.125 I3=22.125 I8=22.125 I9=21.125 I4=21.125 I10=20.125 I5=20.125', 'a cancelled order gives no accepted quantity');
select is(pg_temp.items(4, 65), 'I10=20.125 I1=10.125 I2=9.125 I3=8.125 I4=7.125 I5=6.125 I6=5.125 I7=4.125 I8=3.125 I9=2.125', 'the acceptances of two orders add up');
select is(pg_temp.items(4, 66), 'I10=19.125 I4=15.125 I3=14.625 I2=14.125 I1=13.625 I9=12.625 I8=12.125 I7=11.625 I6=11.125 I5=10.625', 'the latest month up to this one counts');
select is(pg_temp.items(4, 67), 'I1=22.125 I10=20.125 I2=17.125 I4=15.125 I7=14.625 I3=13.625 I6=13.125 I9=12.625 I5=11.625 I8=11.125', 'an accepted item that is not on the order does not count');
select is(pg_temp.items(4, 68), null, 'a project without an assessment has no rows');
select is(pg_temp.items(4, 69), 'I10=20.125 I1=17.625 I2=16.125 I6=15.125 I3=14.625 I7=13.625 I4=13.125 I8=12.125 I5=11.625 I9=10.625', 'of two acceptances confirmed at the same time one counts');
select is(pg_temp.items(4, 70), null, 'a project of another organisation gives nothing');

select is(p.prosecdef, false, 'the read keeps the rights of its caller') from pg_proc p where p.oid = 'public.billing_unaccepted_progress(uuid)'::regprocedure;
select is(p.provolatile::text || ' ' || p.proconfig::text || ' ' || l.lanname, 's {search_path=public} sql', 'the read stays stable, with its search path')
  from pg_proc p join pg_language l on l.oid = p.prolang where p.oid = 'public.billing_unaccepted_progress(uuid)'::regprocedure;
select is((select string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'public') || ':' || a.privilege_type, ',' order by a.grantee::regrole::text)
             from pg_proc p cross join lateral aclexplode(p.proacl) a where p.oid = 'public.billing_unaccepted_progress(uuid)'::regprocedure),
  'authenticated:EXECUTE,postgres:EXECUTE,service_role:EXECUTE', 'only signed-in users and the service may call it');

-- The work itself: rows that a join compared and threw away. The old body threw away hundreds of thousands for these 60 projects.
create function pg_temp.thrown_away(p_function regprocedure) returns numeric language plpgsql as $$
declare v json;
begin
  perform pg_temp.act(4);
  set local role authenticated;
  execute 'explain (analyze, format json) ' || regexp_replace((select prosrc from pg_proc where oid = p_function), '\mp_project\M', 'null::uuid', 'g') into v;
  reset role;
  return (select coalesce(sum((n #>> '{}')::numeric), 0) from jsonb_path_query(v::jsonb, 'strict $.**."Rows Removed by Join Filter"') n);
end $$;
select cmp_ok(pg_temp.thrown_away('pg_temp.old_unaccepted_progress(uuid)'::regprocedure), '>', 100000::numeric, 'the old body compares every item with every other item');
select cmp_ok(pg_temp.thrown_away('public.billing_unaccepted_progress(uuid)'::regprocedure), '<', 5000::numeric, 'the read finds its rows by key, not by comparing them all');

select * from finish();
rollback;
