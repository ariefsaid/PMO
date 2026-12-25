-- 3097: a read rule asks a function for the parent records the person may see, once per read and only when the role does not answer the rule.
-- A check written inside the rule is planned for every read with all the rules of the parent. These tests stop that from coming back.
begin;
create extension if not exists pgtap;
select plan(9);

select is_empty($$select tablename, policyname from pg_policies where schemaname = 'public' and cmd in ('SELECT', 'ALL') and permissive = 'RESTRICTIVE'
    and qual ~ 'EXISTS \(' and tablename not in ('project_documents', 'work_order_history')$$,
  'no narrowing read rule holds a parent check itself: put it in a rule_ function');
select is_empty($$select proname from pg_proc where pronamespace = 'public'::regnamespace and proname ~ '^rule_(sees|own|project_or_own|receives|rental)_'
    and (pronargs > 0 or prosecdef or provolatile <> 's' or prolang <> (select oid from pg_language where lanname = 'plpgsql'))$$,
  'every rule_ function answers for the whole read (no argument), runs as the caller, is stable, and is plpgsql');
select is_empty($$select proname from pg_proc where pronamespace = 'public'::regnamespace and proname ~ '^rule_(sees|own|project_or_own|receives|rental)_'
    and (has_function_privilege('anon', oid, 'execute') or not has_function_privilege('authenticated', oid, 'execute'))$$,
  'signed-in people may run the rule_ functions, and visitors may not');

insert into organizations (id, name, default_currency) values ('30970000-0000-0000-0000-00000000000a', '3097 A', 'IDR');
insert into auth.users (id, email) select ('30970000-0000-0000-0000-0000000000a' || n)::uuid, '3097-' || n || '@example.test' from generate_series(1, 4) n;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, built_in_role, status)
  select ('30970000-0000-0000-0000-0000000000a' || n)::uuid, '30970000-0000-0000-0000-00000000000a', 'Person ' || n, '3097-' || n || '@example.test', r::user_role, b, 'active'
    from (values (1, 'Admin', null), (2, 'Executive', 'operational_manager'), (3, 'Engineer', null), (4, 'Engineer', 'project_administrator')) x(n, r, b);
insert into projects (id, org_id, name, status, currency, pmo_project_number) values
  ('30970000-0000-0000-0000-0000000000d1', '30970000-0000-0000-0000-00000000000a', 'A project', 'Ongoing Project', 'IDR', '3097-1');
-- 1: for the project. 2: office purchase of the Admin. 3: office purchase of the Engineer. Each has one order with one file.
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, currency)
  select ('30970000-0000-0000-0000-0000000000c' || n)::uuid, '30970000-0000-0000-0000-00000000000a', 'Purchase ' || n, p::uuid, ('30970000-0000-0000-0000-0000000000a' || r)::uuid, 'Ordered', 400, 'IDR'
    from (values (1, '30970000-0000-0000-0000-0000000000d1', 1), (2, null, 1), (3, null, 3)) x(n, p, r);
insert into purchase_orders (id, org_id, procurement_id, po_number, currency)
  select ('30970000-0000-0000-0000-0000000000b' || n)::uuid, '30970000-0000-0000-0000-00000000000a', ('30970000-0000-0000-0000-0000000000c' || n)::uuid, 'PO-' || n, 'IDR' from generate_series(1, 3) n;
insert into purchase_order_files (org_id, purchase_order_id)
  select '30970000-0000-0000-0000-00000000000a', ('30970000-0000-0000-0000-0000000000b' || n)::uuid from generate_series(1, 3) n;
set local session_replication_role = origin;
create function pg_temp.sees(p_person int) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '30970000-0000-0000-0000-0000000000a' || p_person, 'role', 'authenticated')::text, true);
  return (select coalesce(string_agg(o.po_number || case when exists (select 1 from purchase_order_files f where f.purchase_order_id = o.id) then ' with file' else '' end, ', ' order by o.po_number), 'none') from purchase_orders o);
end $$;
set local role authenticated;
select is(pg_temp.sees(1), 'PO-1 with file, PO-2 with file, PO-3 with file', 'an Admin sees every order and its file');
select is(pg_temp.sees(2), 'PO-1 with file', 'an Operational Manager does not see the orders and files of office purchases');
select is(pg_temp.sees(3), 'PO-3 with file', 'an Engineer sees the order and file of the purchase they asked for');
select is(pg_temp.sees(4), 'PO-1 with file', 'a Project Administrator sees the orders and files of project purchases');
reset role;
create function pg_temp.plan_kb(p_read text) returns int language plpgsql as $$
declare j json; begin execute 'explain (memory, format json) ' || p_read into j; return (j->0->'Planning'->>'Memory Used')::int; end $$;
create temp table readable as select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and has_table_privilege('authenticated', c.oid, 'select');
grant select on readable to authenticated;

set local request.jwt.claims = '{"sub":"30970000-0000-0000-0000-0000000000a1","role":"authenticated"}';
set local role authenticated;
select is_empty($$select relname, kb from (select relname, pg_temp.plan_kb(format('select * from public.%I', relname)) kb from readable) x where kb > 2048$$,
  'planning a read of any one table takes at most 2 MB');
select cmp_ok(pg_temp.plan_kb('select * from procurements p left join purchase_orders o on o.procurement_id = p.id left join purchase_order_files f on f.purchase_order_id = o.id
    left join procurement_receipts r on r.procurement_id = p.id left join procurement_receipt_lines l on l.receipt_id = r.id left join procurement_invoices i on i.procurement_id = p.id'),
  '<', 4096, 'planning a purchase with its orders, files, receipts and invoices takes less than 4 MB');
select * from finish();
rollback;
