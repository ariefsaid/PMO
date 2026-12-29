-- Replaces the throwaway company "Separation test" in one transaction. The rows come from separation-company-export.sql.
-- It touches only the fixed company id below, and only when that company is marked as a test company.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
set local session_replication_role = replica;  -- no trigger runs: no message, no history, no queue entry
do $$
declare t record; a constant uuid := 'a6120000-0000-4000-8000-00000000000a';
begin
  if exists (select 1 from public.organizations where id = a and lifecycle_state <> 'test') then raise exception 'the separation company is not marked as a test company'; end if;
  create temp table _old_people on commit drop as select id from public.profiles where org_id = a;
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
             and exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'org_id' and not x.attisdropped) loop
    execute format('delete from public.%I where org_id = %L', t.relname, a);
  end loop;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where name like a::text || '/%';
  delete from public.organizations where id = a;
  delete from auth.users u using _old_people o where u.id = o.id and u.email like '%@example.invalid';
end $$;
