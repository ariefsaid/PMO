-- 3330: my_waiting_decisions runs one statement for each kind, and only when the organisation has a record of that kind waiting.
-- What can break: a kind that waits is skipped, a kind of another organisation opens the statement, or the order runs by kind and not by time.
-- 2765 and 2795 prove the rules of each other kind with one waiting record, and 2823 does it for phone check-ins. So every kind is opened in a test.
begin;
create extension if not exists pgtap;
select plan(8);

insert into organizations (id, name, default_currency) values
  ('33300000-0000-0000-0000-00000000000a', '3330 A', 'IDR'), ('33300000-0000-0000-0000-00000000000b', '3330 B', 'IDR');
insert into auth.users (id, email) select ('33300000-0000-0000-0000-0000000000a' || n)::uuid, '3330-' || n || '@example.test' from generate_series(1, 5) n;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status)
  select ('33300000-0000-0000-0000-0000000000a' || n)::uuid, ('33300000-0000-0000-0000-00000000000' || o)::uuid, 'Person ' || n, '3330-' || n || '@example.test', r::user_role, 'active'
    from (values (1, 'a', 'Admin'), (2, 'a', 'Finance'), (3, 'a', 'Engineer'), (4, 'b', 'Admin'), (5, 'a', 'Admin')) x(n, o, r);
insert into projects (id, org_id, name, status, currency, pmo_project_number) values
  ('33300000-0000-0000-0000-0000000000d1', '33300000-0000-0000-0000-00000000000a', 'A project', 'Ongoing Project', 'IDR', '3330-1');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, currency, tax_treatment, tax_amount, order_value_set_by, order_value_set_at, created_at) values
  ('33300000-0000-0000-0000-0000000000e1', '33300000-0000-0000-0000-00000000000a', '33300000-0000-0000-0000-0000000000d1', 'WO-1', 'Issued job', 'Issued', 0, 'IDR', 'exclusive', 0, null, null, '2026-01-01'),
  ('33300000-0000-0000-0000-0000000000e2', '33300000-0000-0000-0000-00000000000a', '33300000-0000-0000-0000-0000000000d1', 'WO-2', 'Draft job', 'Draft', 100, 'IDR', 'exclusive', 0,
   '33300000-0000-0000-0000-0000000000a2', '2026-01-03', '2026-01-03');
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at) values
  ('33300000-0000-0000-0000-0000000000f1', '33300000-0000-0000-0000-00000000000a', '33300000-0000-0000-0000-0000000000d1', '33300000-0000-0000-0000-0000000000e1',
   '2026-01-02', 'submitted', '33300000-0000-0000-0000-0000000000a3', '2026-01-04'),
  ('33300000-0000-0000-0000-0000000000f2', '33300000-0000-0000-0000-00000000000a', '33300000-0000-0000-0000-0000000000d1', '33300000-0000-0000-0000-0000000000e1',
   '2026-01-01', 'submitted', '33300000-0000-0000-0000-0000000000a3', '2026-01-01');
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency, updated_at) values
  ('33300000-0000-0000-0000-0000000000c1', '33300000-0000-0000-0000-00000000000a', 'Purchase', '33300000-0000-0000-0000-0000000000d1', '33300000-0000-0000-0000-0000000000a3', 'Ordered', 400, 'IDR', '2026-01-02');
set local session_replication_role = origin;

create function pg_temp.waits(p_person int) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '33300000-0000-0000-0000-0000000000a' || p_person, 'role', 'authenticated')::text, true);
  return (select coalesce(string_agg(w.kind || ' ' || w.title, ', ' order by w.ordinality), 'nothing') from public.my_waiting_decisions() with ordinality w);
end $$;

select is(pg_temp.waits(1), 'daily_report WO-1 · Issued job · 2026-01-01, delivery_record Purchase, work_order_issue WO-2 · Draft job, daily_report WO-1 · Issued job · 2026-01-02',
  'an Admin sees the records of all kinds in one list by time, not kind after kind');
select is(pg_temp.waits(3), 'delivery_record Purchase', 'an Engineer sees only the delivery that they asked for');
select is(pg_temp.waits(4), 'nothing', 'the waiting records of one organisation open nothing in another');
update procurements set status = 'Received' where id = '33300000-0000-0000-0000-0000000000c1';
select is(pg_temp.waits(3), 'nothing', 'a kind leaves the list with its last waiting record');
select set_config('request.jwt.claims', null, true);
select throws_ok($$select count(*) from public.my_waiting_decisions()$$, null, null, 'nobody signed in: refused as before');
select ok((select prosecdef and provolatile = 's' and proconfig = array['search_path=public, pg_temp'] from pg_proc where oid = 'public.my_waiting_decisions()'::regprocedure),
  'the read keeps its security mode and search path');
select ok(has_function_privilege('authenticated', 'public.my_waiting_decisions()', 'execute') and not has_function_privilege('anon', 'public.my_waiting_decisions()', 'execute'),
  'signed-in people may read the list, and visitors may not');

-- PostgreSQL shows only the first 1,023 characters of a statement. A kind is known by its step there: dr_ok, or the step dr that 3382 puts before it.
-- In this connection three kinds had a waiting record. The statements of the other kinds were never prepared, so they take no memory.
select is((select array_agg(k order by k) from unnest('{dr_ok,wo_ok,dl_ok,quantity_change,certificate,transfer_receipt,equipment_plan,stock_writeoff,attendance_decision,order_receiving,check_in}'::text[]) k
    where exists (select 1 from pg_backend_memory_contexts m where m.name = 'CachedPlanSource' and (m.ident ~ ('(with|,)\s+' || replace(k, '_ok', '') || '(_ok)? as ') or m.ident ~ ('select ''' || k || '''::text')))),
  '{dl_ok,dr_ok,wo_ok}'::text[], 'the connection holds the statements of the three kinds that waited, and of no other kind');
select * from finish();
rollback;
