-- 3018_home_needs_once.test.sql
-- Home needs computes its items once (E02-REQ-09, E02-REQ-10): no executive dashboard call, a capped
-- open invoice read and three indexes. Every active member of the seed and of a second organisation
-- gets the same items as the previous (2992) body, which this test rebuilds from the current body.
begin;
select no_plan();

-- Security mode, search_path, no dashboard call, and the three indexes.
select is((select prosecdef from pg_proc where oid = 'public.my_home_needs(user_role,boolean)'::regprocedure), false,
  'home needs keeps caller privileges');
select is((select proconfig from pg_proc where oid = 'public.my_home_needs(user_role,boolean)'::regprocedure),
  array['search_path=public, pg_temp'], 'home needs keeps its search_path');
select is(position('get_executive_dashboard' in pg_get_functiondef('public.my_home_needs(user_role,boolean)'::regprocedure)), 0,
  'home needs does not compute the executive dashboard');
select has_index('public', 'sales_invoices', 'sales_invoices_open_unpaired_idx', 'open unpaired invoices are indexed');
select has_index('public', 'imprest_plans', 'imprest_plans_org_status_submitted_idx', 'submitted plans are indexed');
select has_index('public', 'imprest_replenishments', 'imprest_replenishments_org_status_requested_idx', 'requested replenishments are indexed');

-- The previous body: the current body with the two 3018 edits reversed, checked before use.
do $do$
declare
  d text := pg_get_functiondef('public.my_home_needs(user_role,boolean)'::regprocedure);
  n int;
begin
  d := replace(d, 'public.my_home_needs(', 'pg_temp.previous_home_needs(');
  n := length(d);
  d := replace(d, $a$    -- The company home reads the executive dashboard itself; the at-risk facts use that read.
$a$, $b$    begin
      v_sources := v_sources || jsonb_build_object('dashboard', public.get_executive_dashboard());
    exception when others then v_failed := v_failed || '"dashboard"'::jsonb; end;
$b$);
  if length(d) = n then raise exception 'previous body: dashboard block not restored'; end if;
  n := length(d);
  d := replace(d, $a$'[]'), count(*) into v_part, v_n
      from (
        select s.* from public.sales_invoices s
        where s.org_id = v_org and s.status in ('Submitted', 'Unpaid') and s.paired_erp_invoice_id is null
        order by s.id limit 2001
      ) s
      left join public.companies c on c.id = s.customer_id
      left join public.sales_invoices pmo on pmo.paired_erp_invoice_id = s.id and pmo.org_id = s.org_id
      left join public.claim_retention cr on cr.claim_id = coalesce(pmo.id, s.id) and cr.org_id = s.org_id;
      -- A capped list would understate the overdue total, so past the cap the source is unknown, never partial.
      if v_n > 2000 then
        v_failed := v_failed || '"salesInvoices"'::jsonb;
      else
        v_sources := v_sources || jsonb_build_object('salesInvoices', v_part);
      end if;$a$, $b$'[]') into v_part
      from public.sales_invoices s
      left join public.companies c on c.id = s.customer_id
      left join public.sales_invoices pmo on pmo.paired_erp_invoice_id = s.id and pmo.org_id = s.org_id
      left join public.claim_retention cr on cr.claim_id = coalesce(pmo.id, s.id) and cr.org_id = s.org_id
      where s.org_id = v_org and s.status in ('Submitted', 'Unpaid') and s.paired_erp_invoice_id is null;
      v_sources := v_sources || jsonb_build_object('salesInvoices', v_part);$b$);
  if length(d) = n then raise exception 'previous body: invoice read not restored'; end if;
  execute d;
end $do$;

-- A second organisation with one member per role, open invoices and a submitted timesheet.
insert into organizations (id, name, default_currency) values ('30150000-0000-0000-0000-00000000000b', '3018 org B', 'USD');
insert into auth.users (id, email) values
  ('30150000-0000-0000-0000-0000000000b1', 'once-b-admin@example.test'),
  ('30150000-0000-0000-0000-0000000000b2', 'once-b-exec@example.test'),
  ('30150000-0000-0000-0000-0000000000b3', 'once-b-pm@example.test'),
  ('30150000-0000-0000-0000-0000000000b4', 'once-b-fin@example.test'),
  ('30150000-0000-0000-0000-0000000000b5', 'once-b-eng@example.test');
insert into profiles (id, org_id, full_name, email, role, status, manager_id) values
  ('30150000-0000-0000-0000-0000000000b1', '30150000-0000-0000-0000-00000000000b', 'B Admin', 'once-b-admin@example.test', 'Admin', 'active', null),
  ('30150000-0000-0000-0000-0000000000b2', '30150000-0000-0000-0000-00000000000b', 'B Exec', 'once-b-exec@example.test', 'Executive', 'active', null),
  ('30150000-0000-0000-0000-0000000000b3', '30150000-0000-0000-0000-00000000000b', 'B PM', 'once-b-pm@example.test', 'Project Manager', 'active', null),
  ('30150000-0000-0000-0000-0000000000b4', '30150000-0000-0000-0000-00000000000b', 'B Fin', 'once-b-fin@example.test', 'Finance', 'active', null),
  ('30150000-0000-0000-0000-0000000000b5', '30150000-0000-0000-0000-00000000000b', 'B Eng', 'once-b-eng@example.test', 'Engineer', 'active', '30150000-0000-0000-0000-0000000000b3');
insert into sales_invoices (id, org_id, status, pmo_native, tax_treatment, tax_amount, amount, currency, native_lines, invoice_date) values
  ('30150000-0000-0000-0000-0000000000c1', '30150000-0000-0000-0000-00000000000b', 'Unpaid', true, 'exclusive', 0, 100, 'USD', '[]'::jsonb, '2026-01-01'),
  ('30150000-0000-0000-0000-0000000000c2', '30150000-0000-0000-0000-00000000000b', 'Submitted', true, 'exclusive', 0, 200, 'USD', '[]'::jsonb, '2026-02-01');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('30150000-0000-0000-0000-0000000000d1', '30150000-0000-0000-0000-00000000000b', '30150000-0000-0000-0000-0000000000b5', '2026-10-12', 'Submitted');

-- Every active member of every organisation: the same answer as before, or the same refusal.
create function pg_temp.home_needs_mismatches(p_users uuid[]) returns setof text
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  u uuid;
  w boolean;
  a jsonb; b jsonb; ea text; eb text;
begin
  foreach u in array p_users loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    foreach w in array array[false, true] loop
      begin a := public.my_home_needs(null, w); ea := null; exception when others then a := null; ea := sqlstate; end;
      begin b := pg_temp.previous_home_needs(null, w); eb := null; exception when others then b := null; eb := sqlstate; end;
      if b is not null then
        b := jsonb_set(b, '{sources}', (b->'sources') - 'dashboard');
        b := jsonb_set(b, '{failed}', coalesce((select jsonb_agg(f) from jsonb_array_elements(b->'failed') f
          where f <> '"dashboard"'::jsonb), '[]'::jsonb));
      end if;
      if a is distinct from b or ea is distinct from eb then return next u::text || ' waits_only=' || w; end if;
    end loop;
  end loop;
end $$;

create temp table callers on commit drop as
  select p.id, p.org_id from profiles p where p.status = 'active';
grant select on callers to authenticated;
select cmp_ok((select count(distinct org_id)::int from callers), '>=', 2, 'parity covers at least two organisations');
select cmp_ok((select count(distinct p.role)::int from callers c join profiles p on p.id = c.id), '>=', 5, 'parity covers every role');
set local role authenticated;
select is_empty($$select * from pg_temp.home_needs_mismatches(array(select id from callers))$$,
  'every member gets the same home items as before, apart from the dropped dashboard');

-- The comparison is not vacuous, and an organisation sees only its own items.
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select results_eq($$select e->>'id' from jsonb_array_elements(public.my_home_needs()->'sources'->'salesInvoices') e order by 1$$,
  $$values ('30150000-0000-0000-0000-0000000000c1'), ('30150000-0000-0000-0000-0000000000c2')$$,
  'Finance of organisation B gets its two open invoices');
select is((public.my_home_needs()->'sources') ? 'dashboard', false, 'the snapshot carries no dashboard');
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select ok(exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'timesheets:30150000-0000-0000-0000-0000000000d1'), 'the manager of organisation B gets its timesheet');
reset role;
select set_config('request.jwt.claims', '{}', true);
create temp table other_org_callers on commit drop as
  select id from profiles where status = 'active' and org_id <> '30150000-0000-0000-0000-00000000000b';
grant select on other_org_callers to authenticated;
create function pg_temp.leaked_items(p_users uuid[]) returns setof text
language plpgsql security invoker set search_path = public, pg_temp as $$
declare u uuid; r jsonb;
begin
  foreach u in array p_users loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    begin r := public.my_home_needs(); exception when others then continue; end;
    if r::text like '%30150000-0000-0000-0000-0000000000%' then return next u::text; end if;
  end loop;
end $$;
set local role authenticated;
select is_empty($$select * from pg_temp.leaked_items(array(select id from other_org_callers))$$,
  'no member of another organisation gets an item of organisation B');

-- The cap: past 2000 open invoices the source is unknown, never a partial list.
reset role;
select set_config('request.jwt.claims', '{}', true);
insert into sales_invoices (org_id, status, pmo_native, tax_treatment, tax_amount, amount, currency, native_lines, invoice_date)
select '30150000-0000-0000-0000-00000000000b', 'Unpaid', true, 'exclusive', 0, 1, 'USD', '[]'::jsonb, '2026-03-01'
  from generate_series(1, 1998);
set local role authenticated;
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'salesInvoices'), 2000, 'exactly 2000 open invoices are all returned');
select is((public.my_home_needs()->'failed') ? 'salesInvoices', false, 'exactly 2000 open invoices is not a failure');
reset role;
insert into sales_invoices (org_id, status, pmo_native, tax_treatment, tax_amount, amount, currency, native_lines, invoice_date)
values ('30150000-0000-0000-0000-00000000000b', 'Unpaid', true, 'exclusive', 0, 1, 'USD', '[]'::jsonb, '2026-03-01');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select is((public.my_home_needs()->'failed') ? 'salesInvoices', true, 'more than 2000 open invoices make the source unknown');
select is((public.my_home_needs()->'sources') ? 'salesInvoices', false, 'more than 2000 open invoices return no partial list');

select * from finish();
rollback;
