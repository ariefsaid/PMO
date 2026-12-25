-- 3097: a read rule holds its parent check in a function, so the database works it out only when the role does not answer the rule.
-- A check written inside the rule is planned for every read with all the rules of the parent. These tests stop that from coming back.
begin;
create extension if not exists pgtap;
select plan(5);

select is_empty($$select tablename, policyname from pg_policies where schemaname = 'public' and cmd in ('SELECT', 'ALL') and permissive = 'RESTRICTIVE'
    and qual ~ 'EXISTS \(' and tablename not in ('project_documents', 'work_order_history')$$,
  'no narrowing read rule holds a parent check itself: put it in a rule_ function');
select is_empty($$select proname from pg_proc where pronamespace = 'public'::regnamespace and proname ~ '^rule_(sees|own|project_or_own|receives|rental)_'
    and (prosecdef or provolatile <> 's' or prolang <> (select oid from pg_language where lanname = 'plpgsql'))$$,
  'every rule_ function runs as the caller, is stable, and is plpgsql');
select is_empty($$select proname from pg_proc where pronamespace = 'public'::regnamespace and proname ~ '^rule_(sees|own|project_or_own|receives|rental)_'
    and (has_function_privilege('anon', oid, 'execute') or not has_function_privilege('authenticated', oid, 'execute'))$$,
  'signed-in people may run the rule_ functions, and visitors may not');

insert into organizations (id, name, default_currency) values ('30970000-0000-0000-0000-00000000000a', '3097 A', 'IDR');
insert into auth.users (id, email) values ('30970000-0000-0000-0000-0000000000a1', '3097-a@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30970000-0000-0000-0000-0000000000a1', '30970000-0000-0000-0000-00000000000a', 'A Admin', '3097-a@example.test', 'Admin', 'active');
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
