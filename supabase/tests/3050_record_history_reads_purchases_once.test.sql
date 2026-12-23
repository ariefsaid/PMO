-- The project history keeps its purchases, and it looks them up as one list. A join here made each project page read the
-- organisation's history once per purchase (10.9 s on a project with 44 purchases). Which rows come back is covered by
-- record_history_read.test.sql and record_changes_procurement_parent.test.sql.
begin;
select plan(3);
select ok(prosrc like '%rc.parent_id = any (array(select pr.id%', 'purchases are looked up once as a list')
  from pg_proc where oid = 'public.list_record_history(text,uuid,boolean,text[],bigint,timestamptz,integer)'::regprocedure;
select ok(not prosecdef, 'the read still runs with the reader''s own rights')
  from pg_proc where oid = 'public.list_record_history(text,uuid,boolean,text[],bigint,timestamptz,integer)'::regprocedure;
select ok(not has_function_privilege('anon', 'public.list_record_history(text,uuid,boolean,text[],bigint,timestamptz,integer)', 'execute'),
  'a visitor who is not signed in cannot run it');
select * from finish();
rollback;
