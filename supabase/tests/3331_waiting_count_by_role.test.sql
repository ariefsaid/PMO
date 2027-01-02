-- 3331: my_waiting_for_you_count asks for the role before it plans the parts that only an approver of money can have rows in.
-- What can break: a guard that is narrower than the part behind it, so that an approver loses waiting items. 2846 proves each part rule by rule.
begin;
create extension if not exists pgtap;
select plan(12);

insert into organizations (id, name, default_currency, leave_requests_enabled, leave_approver_role) values
  ('33310000-0000-0000-0000-00000000000a', '3331 A', 'IDR', true, 'Admin');
insert into auth.users (id, email) select ('33310000-0000-0000-0000-0000000000a' || n)::uuid, '3331-' || n || '@example.test' from generate_series(1, 6) n;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, built_in_role, status)
  select ('33310000-0000-0000-0000-0000000000a' || n)::uuid, '33310000-0000-0000-0000-00000000000a', 'Person ' || n, '3331-' || n || '@example.test', r::user_role, b, 'active'
    from (values (1, 'Admin', null), (2, 'Finance', null), (3, 'Engineer', 'site_supervisor'), (4, 'Project Manager', null), (5, 'Executive', null), (6, 'Engineer', null)) x(n, r, b);
insert into projects (id, org_id, name, status, currency, pmo_project_number) values
  ('33310000-0000-0000-0000-0000000000d1', '33310000-0000-0000-0000-00000000000a', 'A project', 'Ongoing Project', 'IDR', '3331-1');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, currency, tax_treatment, tax_amount) values
  ('33310000-0000-0000-0000-0000000000e1', '33310000-0000-0000-0000-00000000000a', '33310000-0000-0000-0000-0000000000d1', 'WO-1', 'Job', 'Issued', 0, 'IDR', 'exclusive', 0);
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, status, prepared_by) values
  ('33310000-0000-0000-0000-0000000000f1', '33310000-0000-0000-0000-00000000000a', '33310000-0000-0000-0000-0000000000d1', '33310000-0000-0000-0000-0000000000e1',
   '2026-01-02', 'Draft', '33310000-0000-0000-0000-0000000000a6');
insert into expense_claims (id, org_id, title, claimant_id, status, currency) values
  ('33310000-0000-0000-0000-0000000000c1', '33310000-0000-0000-0000-00000000000a', 'Claim of the engineer', '33310000-0000-0000-0000-0000000000a6', 'Submitted', 'IDR');
insert into imprest_floats (id, org_id, project_id, custodian_id, currency, created_by) values
  ('33310000-0000-0000-0000-0000000000b1', '33310000-0000-0000-0000-00000000000a', '33310000-0000-0000-0000-0000000000d1', '33310000-0000-0000-0000-0000000000a6', 'IDR', '33310000-0000-0000-0000-0000000000a6');
insert into imprest_plans (id, org_id, float_id, month, status, author_id, submitted_at) values
  ('33310000-0000-0000-0000-0000000000b2', '33310000-0000-0000-0000-00000000000a', '33310000-0000-0000-0000-0000000000b1', '2026-01-01', 'Submitted', '33310000-0000-0000-0000-0000000000a6', now());
insert into imprest_replenishments (id, org_id, float_id, kind, number, amount, status, requested_by, requested_at) values
  ('33310000-0000-0000-0000-0000000000b3', '33310000-0000-0000-0000-00000000000a', '33310000-0000-0000-0000-0000000000b1', 'replenishment', 'R-1', 10, 'Requested', '33310000-0000-0000-0000-0000000000a6', now());
insert into people (id, org_id, kind, code, name, profile_id) values
  ('33310000-0000-0000-0000-000000000091', '33310000-0000-0000-0000-00000000000a', 'own', 'P-1', 'Engineer', '33310000-0000-0000-0000-0000000000a6');
insert into leave_types (id, org_id, name) values ('33310000-0000-0000-0000-000000000092', '33310000-0000-0000-0000-00000000000a', 'Annual');
insert into leave_requests (id, org_id, person_id, leave_type_id, start_date, end_date, status, entered_by) values
  ('33310000-0000-0000-0000-000000000093', '33310000-0000-0000-0000-00000000000a', '33310000-0000-0000-0000-000000000091', '33310000-0000-0000-0000-000000000092',
   '2026-02-01', '2026-02-02', 'Pending', '33310000-0000-0000-0000-0000000000a6');
set local session_replication_role = origin;

create function pg_temp.waits(p_person int) returns int language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '33310000-0000-0000-0000-0000000000a' || p_person, 'role', 'authenticated')::text, true);
  return public.my_waiting_for_you_count();
end $$;
create function pg_temp.prepared(p_text text) returns boolean language sql as $$
  select exists (select 1 from pg_backend_memory_contexts m where m.name = 'CachedPlanSource' and m.ident like 'v_total := v_total + (%' and m.ident like '%' || p_text || '%') $$;

-- The supervisor is first, before this connection has run the count for an approver.
select is(pg_temp.waits(3), 0, 'a site supervisor decides none of these items');
select is((select array_agg(t order by t) from unnest('{acceptances_awaiting_my_confirmation,get_expense_claim_approval_routes,imprest_plans,imprest_replenishments}'::text[]) t
            where pg_temp.prepared(t)), null, 'the count of a site supervisor plans no part that only an approver of money can have rows in');
select ok(pg_temp.prepared('mrq_waiting_for_me'), 'the check above does see the parts that the count did plan');

select is(pg_temp.waits(1), 5, 'an Admin: acceptance, leave, claim, site-cash plan and site-cash request');
select is(pg_temp.waits(2), 4, 'Finance: acceptance, claim, site-cash plan and site-cash request');
select is(pg_temp.waits(4), 2, 'a Project Manager: claim and site-cash plan');
select is(pg_temp.waits(5), 2, 'an Executive: claim and site-cash plan');
select is(pg_temp.waits(6), 0, 'the person who entered the items decides none of them');

update organizations set leave_requests_enabled = false where id = '33310000-0000-0000-0000-00000000000a';
select is(pg_temp.waits(1), 4, 'an Admin does not see leave while the organisation does not use it');

update profiles set built_in_role = 'foreman' where id = '33310000-0000-0000-0000-0000000000a6';
select throws_ok($$select pg_temp.waits(6)$$, '42501', null, 'a light account is refused as before');
select ok((select not prosecdef and provolatile = 's' and proconfig = array['search_path=public, pg_temp'] from pg_proc where oid = 'public.my_waiting_for_you_count()'::regprocedure),
  'the read keeps its security mode and search path');
select ok(has_function_privilege('authenticated', 'public.my_waiting_for_you_count()', 'execute') and not has_function_privilege('anon', 'public.my_waiting_for_you_count()', 'execute'),
  'signed-in people may read the count, and visitors may not');
select * from finish();
rollback;
