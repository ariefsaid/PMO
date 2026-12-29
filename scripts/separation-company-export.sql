-- Reads the made-up company A of isolation-fixtures.sql (already loaded, LOCAL stack only), makes it harmless and prints
-- one SQL statement per table that writes it. Everything here is rolled back. Driven by scripts/separation-company.sh.
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
begin;
set local session_replication_role = replica;
\set a '''a6120000-0000-4000-8000-00000000000a'''

-- One row proves a table. Keep the history and message tables small.
delete from public.audit_events t where org_id = :a and ctid <> (select min(ctid) from public.audit_events where org_id = :a);
delete from public.record_changes_store t where org_id = :a and ctid <> (select min(ctid) from public.record_changes_store where org_id = :a);
delete from public.notifications t where org_id = :a and ctid <> (select min(ctid) from public.notifications where org_id = :a);

-- No background job may act on this company: nobody can sign in, and nothing connects, sends or runs by itself.
update public.organizations set name = 'Separation test (throwaway)' where id = :a;
update public.profiles set status = 'disabled', email = 'separation-' || id || '@example.invalid' where org_id = :a;
update public.external_org_bindings set status = 'disconnected', disconnected_at = now(), activated_at = null, site_url = 'https://separation.invalid' where org_id = :a;
update public.agent_automations set enabled = false where org_id = :a;
update public.scheduled_reports set enabled = false where org_id = :a;
update public.email_event_settings set enabled = false where org_id = :a;
delete from public.email_outbox where org_id = :a;
-- A profile must point at a sign-in record. These have no password and are banned.
insert into auth.users (id, email, banned_until) select id, email, '2999-01-01' from public.profiles where org_id = :a
  on conflict (id) do update set email = excluded.email, banned_until = excluded.banned_until;

create function pg_temp.broken_links(p_delete boolean) returns table (tbl text, con text, n bigint) language plpgsql as $$
declare k record; j text; nn text; q text;
begin
  -- A parent counts only when it is this company's own row, one of its people, or shared reference data without a company.
  for k in select x.conname, x.conkey, x.confkey, x.conrelid, x.confrelid, c.relname, x.confrelid::regclass::text as target, pn.nspname as pschema, p.relname as pname,
                  exists (select 1 from pg_attribute a where a.attrelid = p.oid and a.attname = 'org_id' and not a.attisdropped) as owned
             from pg_constraint x join pg_class c on c.oid = x.conrelid join pg_class p on p.oid = x.confrelid join pg_namespace pn on pn.oid = p.relnamespace
            where x.contype = 'f' and x.conparentid = 0 and c.relnamespace = 'public'::regnamespace
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) loop
    select string_agg(format('f.%I = x.%I', fa.attname, a.attname), ' and '), string_agg(format('x.%I is not null', a.attname), ' and ') into j, nn
      from unnest(k.conkey, k.confkey) u(ck, fk)
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.ck join pg_attribute fa on fa.attrelid = k.confrelid and fa.attnum = u.fk;
    j := j || case when k.pschema = 'auth' and k.pname = 'users' then format(' and f.id in (select id from public.profiles where org_id = %L)', 'a6120000-0000-4000-8000-00000000000a')
                   when k.pschema = 'storage' and k.pname = 'objects' then format(' and f.name like %L', 'a6120000-0000-4000-8000-00000000000a/%')
                   when k.pschema <> 'public' then ' and false'
                   when k.owned then format(' and (f.org_id is null or f.org_id = %L)', 'a6120000-0000-4000-8000-00000000000a') else '' end;
    q := format('from public.%I x where x.org_id = %L and %s and not exists (select 1 from %s f where %s)', k.relname, 'a6120000-0000-4000-8000-00000000000a', nn, k.target, j);
    if p_delete then execute 'delete ' || q; get diagnostics n = row_count; else execute 'select count(*) ' || q into n; end if;
    if n > 0 then tbl := k.relname; con := k.conname; return next; end if;
  end loop;
end $$;
-- Rows whose parent does not exist would break a database restore. Remove them, then the rows that pointed at those.
do $$ begin
  for i in 1..20 loop exit when not exists (select 1 from pg_temp.broken_links(true)); end loop;
  if exists (select 1 from pg_temp.broken_links(false)) then raise exception 'separation company: broken links remain'; end if;
end $$;

create temp table out_sql (n serial, line text) on commit drop;
-- The sign-in service cannot list users whose token fields are null, so they are empty text.
insert into out_sql (line)
  select format('insert into auth.users (instance_id, id, aud, role, email, banned_until, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new) values (%L, %L, %L, %L, %L, %L, now(), now(), '''', '''', '''', '''');',
    '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email, '2999-01-01') from public.profiles where org_id = :a order by id;
-- The records of its files. No file is stored behind them.
insert into out_sql (line)
  select format('insert into storage.objects (id, bucket_id, name) values (%L, %L, %L);', id, bucket_id, name)
    from storage.objects where name like 'a6120000-0000-4000-8000-00000000000a/%' order by id;
do $$
declare t record; cols text; j jsonb;
begin
  for t in select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
             and (c.relname = 'organizations' or exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped))
            order by c.relname <> 'organizations', c.relname loop
    select string_agg(format('%I', attname), ',' order by attnum) into cols from pg_attribute
     where attrelid = t.oid and attnum > 0 and not attisdropped and attgenerated = ''
       -- A number key keeps its fixed value, so that rows.json names the same record in every database.
       and (attidentity <> 'a' or exists (select 1 from pg_index i where i.indrelid = t.oid and i.indisprimary and i.indkey::text = attnum::text));
    execute format('select jsonb_agg(to_jsonb(x)) from public.%I x where %I = %L', t.relname, case when t.relname = 'organizations' then 'id' else 'org_id' end,
                   'a6120000-0000-4000-8000-00000000000a') into j;
    if j is not null then
      insert into out_sql (line) values (format('insert into public.%I (%s) overriding system value select %s from jsonb_populate_recordset(null::public.%I, %L::jsonb);', t.relname, cols, cols, t.relname, j));
    end if;
  end loop;
end $$;
select line from out_sql order by n;
rollback;
