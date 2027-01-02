-- 3351: one rule says who may not pay a claim. The line of a payment list and the step to Paid must give the same answer.
-- Mutations in 3351: remove mut:excl_claimant, mut:excl_approver or mut:excl_stood_for -> the first three answers.
begin;
create extension if not exists pgtap;
select plan(9);
create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('33510000-0000-0000-0000-' || lpad(s, 12, '0'))::uuid $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('0a'), 'One rule', 'IDR', 'Asia/Jakarta', true), (pg_temp.i('0b'), 'Other', 'IDR', 'UTC', true);
insert into auth.users (id, email) select pg_temp.i(k), '3351-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','a5','a6','a8','a9','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i(k), pg_temp.i(o), 'Person ' || k, '3351-' || k || '@example.com', r::user_role, s::profile_status, b from (values
  ('a1', '0a', 'Admin', 'active', null), ('a2', '0a', 'Executive', 'active', null), ('a3', '0a', 'Project Manager', 'active', null),
  ('a4', '0a', 'Finance', 'active', null), ('a5', '0a', 'Engineer', 'active', null), ('a6', '0a', 'Finance', 'active', null),
  ('a8', '0a', 'Engineer', 'active', 'field_user'), ('a9', '0a', 'Finance', 'disabled', null), ('b1', '0b', 'Finance', 'active', null)) x(k, o, r, s, b);
insert into expense_claims (id, org_id, claimant_id, title, claim_number, currency, amount, status, approved_by_id, submitted_at) values
  (pg_temp.i('c1'), pg_temp.i('0a'), pg_temp.i('a4'), 'Own claim',    'EXP-1', 'IDR', 40, 'Approved', pg_temp.i('a4'), '2026-01-02'),
  (pg_temp.i('c2'), pg_temp.i('0a'), pg_temp.i('a5'), 'Approved',     'EXP-2', 'IDR', 40, 'Approved', pg_temp.i('a4'), '2026-01-02'),
  (pg_temp.i('c3'), pg_temp.i('0a'), pg_temp.i('a5'), 'Stand-in',     'EXP-3', 'IDR', 40, 'Approved', pg_temp.i('a3'), '2026-01-02'),
  (pg_temp.i('c4'), pg_temp.i('0a'), pg_temp.i('a5'), 'No approver',  'EXP-4', 'IDR', 40, 'Approved', null,            '2026-01-02');
insert into audit_events (org_id, actor_id, entity_id, action, detail) values
  (pg_temp.i('0a'), pg_temp.i('a3'), pg_temp.i('c3'), 'expense_claim.approval_route', jsonb_build_object('acting_for', jsonb_build_array(pg_temp.i('a4')))),
  (pg_temp.i('0a'), pg_temp.i('a3'), pg_temp.i('c4'), 'expense_claim.approval_route', '{}');
set local session_replication_role = origin;
-- The answer of the step to Paid. Nothing stays.
create function pg_temp.pay(u text, c text, fn text default 'transition_expense_claim') returns text language plpgsql as $$
begin
  perform pg_temp.act(u);
  execute format('select public.%I(%L, ''Paid'')', fn, pg_temp.i(c)); raise exception using errcode = 'ZZ001', message = 'paid';
exception when others then return case when sqlstate = 'ZZ001' then sqlerrm else sqlstate || ' ' || sqlerrm end; end $$;
create function pg_temp.both(u text, c text) returns text language sql as $$
  select coalesce(split_part(payment_list_claim_refusal(pg_temp.i(c), pg_temp.i(u)), ':', 1), 'free') || ' / ' || pg_temp.pay(u, c) $$;
select is(pg_temp.both('a4', 'c1'), 'PR_PAYER_REQUESTER / 42501 separation of duties: a claimant cannot pay their own expense claim', 'the claimant is refused by both, before the approver reason');
select is(pg_temp.both('a4', 'c2'), 'PR_PAYER_APPROVER / 42501 separation of duties: the approver cannot also pay this expense claim', 'the person who approved is refused by both');
select is(pg_temp.both('a4', 'c3'), 'PR_PAYER_APPROVER / 42501 separation of duties: the approver cannot also pay this expense claim', 'the person for whom a stand-in approved is refused by both');
select is(pg_temp.both('a4', 'c4'), 'free / paid', 'a claim without a stand-in is free for both');
select is(pg_temp.both('a6', 'c3'), 'free / paid', 'another Finance person is free for both');
select is(has_function_privilege(r, 'public.expense_claim_payer_exclusion(uuid,uuid)', 'execute'), false, r || ' cannot ask the rule directly') from unnest(array['anon', 'authenticated', 'service_role']) r;
select is(pg_temp.pay('a5', 'c2'), '42501 separation of duties: a claimant cannot pay their own expense claim', 'a claimant without the right to pay gets the claimant reason first');
select * from finish();
rollback;
