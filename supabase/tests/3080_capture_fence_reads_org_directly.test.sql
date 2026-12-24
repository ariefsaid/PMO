-- 3080_capture_fence_reads_org_directly.test.sql: the capture fence takes the same shared lock on the same organisation for every write
-- to each of its 22 tables as before, and no longer turns each row into JSON to read the organisation. The earlier body (2690) is
-- written out below and run through the same writes on a copy of each of the 22 tables.
begin;
create extension if not exists pgtap;
select plan(11);

create schema rwfence;
-- A copy of each of the 22 tables, with no constraints and no triggers except the fence, so a write needs only its organisation.
do $$
declare r record;
begin
  for r in select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid
            where t.tgfoid = 'public.fence_capture_source_change()'::regprocedure and not t.tgisinternal order by 1 loop
    execute format('create table rwfence.%I as select * from public.%I where false', r.relname, r.relname);
    execute format('create trigger capture_census_fence before insert or delete or update on rwfence.%I for each row execute function public.fence_capture_source_change()', r.relname);
  end loop;
end $$;

create temp table res (arm text, tbl text, op text, locked int);
-- True when this transaction holds the shared fence lock for the organisation.
create or replace function pg_temp.held(p_org uuid) returns boolean language sql as $$
  select exists (select 1 from pg_locks l, (select hashtextextended('capture-fence:' || p_org::text, 0) k) h
                  where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.mode = 'ShareLock' and l.granted
                    and l.classid = ((h.k >> 32) & 4294967295)::oid and l.objid = (h.k & 4294967295)::oid and l.objsubid = 1) $$;
create or replace function pg_temp.org(p_arm text, p_tbl text, p_case text, p_n int) returns uuid language sql as $$
  select md5(p_arm || '/' || p_tbl || '/' || p_case || '/' || p_n)::uuid $$;

create or replace function pg_temp.run(p_arm text) returns void language plpgsql as $$
declare r record; col text; lo uuid; hi uuid; o1 uuid; o2 uuid;
begin
  for r in select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'rwfence' and c.relkind = 'r' order by 1 loop
    col := case when r.t = 'organizations' then 'id' else 'org_id' end;
    -- insert with an organisation, insert with none
    o1 := pg_temp.org(p_arm, r.t, 'ins', 1);
    execute format('insert into rwfence.%I (%I) values (%L)', r.t, col, o1);
    insert into res values (p_arm, r.t, 'insert', pg_temp.held(o1)::int);
    execute format('insert into rwfence.%I (%I) values (null)', r.t, col);
    insert into res values (p_arm, r.t, 'insert, no organisation', 0);
    -- update that moves the row to another organisation, both orders of the two ids
    o1 := pg_temp.org(p_arm, r.t, 'up1', 1); o2 := pg_temp.org(p_arm, r.t, 'up1', 2);
    lo := least(o1, o2); hi := greatest(o1, o2);
    execute format('insert into rwfence.%I (%I) values (%L)', r.t, col, hi);
    execute format('update rwfence.%I set %I = %L where %I = %L', r.t, col, lo, col, hi);
    insert into res values (p_arm, r.t, 'update to a smaller id', pg_temp.held(lo)::int + pg_temp.held(hi)::int);
    execute format('update rwfence.%I set %I = %L where %I = %L', r.t, col, hi, col, lo);
    insert into res values (p_arm, r.t, 'update to a larger id', pg_temp.held(lo)::int + pg_temp.held(hi)::int);
    -- update that keeps the organisation
    o1 := pg_temp.org(p_arm, r.t, 'same', 1);
    execute format('insert into rwfence.%I (%I) values (%L)', r.t, col, o1);
    execute format('update rwfence.%I set %I = %L where %I = %L', r.t, col, o1, col, o1);
    insert into res values (p_arm, r.t, 'update, same organisation', pg_temp.held(o1)::int);
    -- update from none to an organisation, and from an organisation to none
    o1 := pg_temp.org(p_arm, r.t, 'fromnull', 1);
    execute format('update rwfence.%I set %I = %L where %I is null', r.t, col, o1, col);
    insert into res values (p_arm, r.t, 'update from none', pg_temp.held(o1)::int);
    o2 := pg_temp.org(p_arm, r.t, 'tonull', 1);
    execute format('insert into rwfence.%I (%I) values (%L)', r.t, col, o2);
    execute format('update rwfence.%I set %I = null where %I = %L', r.t, col, col, o2);
    insert into res values (p_arm, r.t, 'update to none', pg_temp.held(o2)::int);
    -- delete
    o1 := pg_temp.org(p_arm, r.t, 'del', 1);
    execute format('insert into rwfence.%I (%I) values (%L)', r.t, col, o1);
    execute format('delete from rwfence.%I where %I = %L', r.t, col, o1);
    insert into res values (p_arm, r.t, 'delete', pg_temp.held(o1)::int);
  end loop;
end $$;

select pg_temp.run('n');
create temp table facts as
  select p.prosecdef, p.proconfig::text as config, p.proacl::text as acl, p.prorettype::regtype::text as ret, p.prosrc as src,
         (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where t.tgfoid = p.oid and not t.tgisinternal and n.nspname = 'public') as real_triggers
    from pg_proc p where p.oid = 'public.fence_capture_source_change()'::regprocedure;

create or replace function public.fence_capture_source_change() returns trigger
  language plpgsql security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_old uuid; v_new uuid; v_org uuid;
begin
  if tg_op <> 'INSERT' then
    v_old := case when tg_table_name='organizations' then (to_jsonb(old)->>'id')::uuid else (to_jsonb(old)->>'org_id')::uuid end;
  end if;
  if tg_op <> 'DELETE' then
    v_new := case when tg_table_name='organizations' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'org_id')::uuid end;
  end if;
  for v_org in select distinct x from unnest(array[v_old,v_new]) x where x is not null order by x loop
    perform pg_advisory_xact_lock_shared(hashtextextended('capture-fence:' || v_org::text,0));
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
select pg_temp.run('o');

select is((select count(distinct tbl)::int from res where arm = 'n'), 22, 'the fence was tried on all 22 tables');
select is((select count(*)::int from res where arm = 'n'), (select count(*)::int from res where arm = 'o'), 'the same writes ran against the new and the earlier body');
select is_empty($$select tbl, op, locked from res where arm = 'n' except select tbl, op, locked from res where arm = 'o'$$, 'every table and kind of write takes the same locks as the earlier body (new minus earlier)');
select is_empty($$select tbl, op, locked from res where arm = 'o' except select tbl, op, locked from res where arm = 'n'$$, 'every table and kind of write takes the same locks as the earlier body (earlier minus new)');
select is((select count(*)::int from res where arm = 'n' and op in ('insert', 'delete', 'update, same organisation', 'update from none', 'update to none') and locked <> 1), 0, 'a write that names one organisation locks that organisation');
select is((select count(*)::int from res where arm = 'n' and op like 'update to a %' and locked <> 2), 0, 'an update that moves a row locks both organisations');
select is((select real_triggers::int from facts), 22, 'the fence is still on all 22 tables');
select is((select prosecdef and config = '{"search_path=public, pg_catalog, pg_temp"}' and ret = 'trigger' and src !~ 'to_jsonb' from facts), true, 'the fence is a definer trigger function with the same search path and no longer reads the row as JSON');

-- The real tables: an organisation row is fenced by its own id, and a company row by its organisation.
insert into organizations (id, name, default_currency, default_timezone) values ('30800000-0000-0000-0000-00000000000a', 'RW fence', 'IDR', 'UTC');
select is(pg_temp.held('30800000-0000-0000-0000-00000000000a'), true, 'a new organisation row takes the fence lock of its own id');
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values ('30800000-0000-0000-0000-00000000000b', 'RW fence 2', 'IDR', 'UTC');
set local session_replication_role = origin;
select is(pg_temp.held('30800000-0000-0000-0000-00000000000b'), false, 'the second organisation is not locked yet');
insert into companies (id, org_id, name, type) values ('30800000-0000-0000-0000-0000000000c1', '30800000-0000-0000-0000-00000000000b', 'RW company', 'Client');
update companies set name = 'RW company 2' where id = '30800000-0000-0000-0000-0000000000c1';
select is(pg_temp.held('30800000-0000-0000-0000-00000000000b'), true, 'a company row takes the fence lock of its organisation');

select * from finish();
rollback;
