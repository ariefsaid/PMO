-- 3381: the home list and the waiting count read an approval route only when it can hide a row, and the answer is put together once.
-- What can break: a person sees a request that is for somebody else, because the route was not read; a claim on site cash over its plan is shown to somebody who is not
-- an Admin; the count and the list do not agree; a count of a kind is lost; or the person who approves for a project changes.
-- The earlier bodies are kept in fixtures/3381_earlier_bodies.inc for the comparison (_was_3381_*), word for word but for their names.
-- One organisation names approvers, for one project and with a limit. The other one names nobody.
-- MUTATION NOTES (break the line tagged in 3381; the named assertion must go red; restore):
--   mut:home_named_purchases, home_named_claims (always false) .... 'the home list is that of the earlier body'
--   mut:count_named_purchases, count_named_claims (always false) .. 'the count is that of the earlier body'
--   mut:route_nobody_named (the condition on the project lost) .... 'each route is that of the earlier body'
--   mut:route_hidden_budget (v_budget always) ..................... 'each route is that of the earlier body'
--   mut:default_own_org, default_project, bo_purchase_route, default_deputy_first ... 'the default approver is that of the earlier body'
--   v_named set to true ........................................... 'no route is worked out'
begin;
create extension if not exists pgtap;
select plan(13);
\ir 3240_payment_request_fixture.inc
\ir fixtures/3381_earlier_bodies.inc
create temp table rights as select f, r, has_function_privilege(r, f, 'execute') as may from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['public.my_home_needs(user_role,boolean)',
  'public.my_waiting_for_you_count()', 'public.spend_approval_route_from_figures(uuid,uuid,budget_category,numeric,text,uuid,uuid,timestamptz,jsonb)', 'public.purchase_default_approver_ids(uuid,uuid,uuid,uuid)']) f;
grant execute on function public._was_3381_home(user_role, boolean), public._was_3381_count(), public._was_3381_default(uuid, uuid, uuid, uuid),
  public._was_3381_route(uuid, uuid, budget_category, numeric, text, uuid, uuid, timestamptz, jsonb) to authenticated;

-- More people: a billing officer, two Procurement Managers and a Project Manager in each organisation.
insert into person values ('bo', 'org', 'Finance', 'active', 'billing_officer'), ('pr', 'org', 'Project Manager', 'active', 'procurement_manager'), ('px', 'org', 'Project Manager', 'disabled', 'procurement_manager'),
  ('ob', 'other', 'Finance', 'active', 'billing_officer'), ('or', 'other', 'Project Manager', 'active', 'procurement_manager'), ('om', 'other', 'Project Manager', 'active', null), ('oo', 'other', 'Project Manager', 'active', 'operational_manager');
insert into auth.users (id, email) select pg_temp.i(k), 'pr3240-' || k || '@example.com' from person where k in ('bo', 'pr', 'px', 'ob', 'or', 'om', 'oo');
set local session_replication_role = replica;   -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select pg_temp.i(k), pg_temp.i(org), 'Person ' || k, 'pr3240-' || k || '@example.com', role::user_role, status::profile_status, job from person where k in ('bo', 'pr', 'px', 'ob', 'or', 'om', 'oo');
-- Projects with each kind of deputy: one who can decide, one who cannot, one who is not active, a billing officer, and nobody.
insert into projects (id, org_id, name, code, status, project_manager_id, deputy_manager_id, currency, pmo_project_number)
  select pg_temp.i(k), pg_temp.i(o), 'Project ' || k, '3381-' || k, 'Ongoing Project', pg_temp.i(m), pg_temp.i(d), 'IDR', '3381-' || k
    from (values ('j1', 'org', 'pm', 'pm2'), ('j2', 'org', 'pm', 'en'), ('j3', 'org', 'pm2', 'fx'), ('j4', 'org', 'pm', 'bo'), ('j5', 'org', null, null),
                 ('k1', 'other', 'om', 'oe'), ('k2', 'other', 'om', 'oe'), ('k3', 'other', 'om', 'ob'), ('k4', 'other', null, null)) v(k, o, m, d);
-- Somebody is named for j1, the senior people are named for the whole organisation with a limit, and nobody is named in the other organisation.
insert into spend_approvers (org_id, project_id, profile_id, min_amount) values (pg_temp.i('org'), pg_temp.i('j1'), pg_temp.i('f1'), null);
insert into budget_versions (id, org_id, project_id, version, status, currency, name, activated_at)
  select pg_temp.i('bv ' || k), pg_temp.i(o), pg_temp.i(k), 1, 'Active', 'IDR', 'Budget', now() - interval '9 days' from (values ('j1', 'org'), ('j2', 'org'), ('k1', 'other'), ('k2', 'other')) v(k, o);
insert into budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount)
  select pg_temp.i('bl ' || k), pg_temp.i(o), pg_temp.i('bv ' || k), 'Materials', 'Materials', 5000 from (values ('j1', 'org'), ('j2', 'org'), ('k1', 'other'), ('k2', 'other')) v(k, o);
insert into purchase_types (id, org_id, name, is_service, is_rental) values (pg_temp.i('service'), pg_temp.i('org'), '3381 service', true, false), (pg_temp.i('goods'), pg_temp.i('org'), '3381 goods', false, false),
  (pg_temp.i('oservice'), pg_temp.i('other'), '3381 service', false, true), (pg_temp.i('ogoods'), pg_temp.i('other'), '3381 goods', false, false);
-- A request for each project, size, requester and kind of purchase, and a claim for each project, size and claimant.
create temp table ask as
  select row_number() over ()::int n, o, j, am, r, t from (
    select 'org' o, j, am, r, t from unnest(array['j1', 'j2', 'j3', 'j4', 'j5', null]) j, unnest(array[500, 90000]) am, unnest(array['en', 'pm', 'pr']) r, unnest(array['service', 'goods', null]) t
    union all
    select 'other', j, am, r, t from unnest(array['k1', 'k2', 'k3', 'k4', null]) j, unnest(array[500, 90000]) am, unnest(array['oe', 'om', 'or']) r, unnest(array['oservice', 'ogoods', null]) t) x;
insert into procurements (id, org_id, title, requested_by_id, status, total_value, currency, project_id, budget_category, purchase_type_id, pr_number)
  select pg_temp.i('ask' || n), pg_temp.i(o), 'Ask ' || n, pg_temp.i(r), 'Requested', am, 'IDR', pg_temp.i(j), 'Materials', pg_temp.i(t), 'ASK-' || n from ask;
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values
  (pg_temp.i('box'), pg_temp.i('org'), pg_temp.i('j2'), pg_temp.i('en'), 1000, 'IDR', pg_temp.i('ad')), (pg_temp.i('obox'), pg_temp.i('other'), pg_temp.i('k2'), pg_temp.i('om'), 1000, 'IDR', pg_temp.i('oa'));
-- Every second claim of j2 and k2 is on site cash without a plan for the month, so it goes to the Admin.
insert into expense_claims (id, org_id, claim_number, kind, title, claimant_id, project_id, budget_category, amount, currency, status, submitted_at, imprest_float_id, imprest_month)
  select pg_temp.i('claim' || n), pg_temp.i(o), 'EX-3381-' || n, 'claim', 'Claim ' || n, pg_temp.i(r), pg_temp.i(j), 'Materials', am / 10, 'IDR', 'Submitted', now(),
         case when j in ('j2', 'k2') and n % 2 = 0 then pg_temp.i(case o when 'org' then 'box' else 'obox' end) end, case when j in ('j2', 'k2') and n % 2 = 0 then date_trunc('month', now())::date end from ask;
set local session_replication_role = origin;

-- The answers of one person, through the client role.
create temp table seen (k text, what text, now_ text, was text);
create function pg_temp.answer(q text) returns text language plpgsql as $$
declare v text; begin execute q into v; return v; exception when others then return sqlstate || ' ' || replace(sqlerrm, '_was_3381_', ''); end $$;
grant all on seen, ask to authenticated;
do $$
declare p record; w record; v_now text; v_was text;
begin
  for p in select person.k from person order by 1 loop
    perform pg_temp.act(p.k); set local role authenticated;
    for w in select * from (values
      ('home', 'select public.my_home_needs()::text', 'select public._was_3381_home()::text'),
      ('home waits', 'select public.my_home_needs(null, true)::text', 'select public._was_3381_home(null, true)::text'),
      ('home as Admin', 'select public.my_home_needs(''Admin'')::text', 'select public._was_3381_home(''Admin'')::text'),
      ('count', 'select public.my_waiting_for_you_count()::text', 'select public._was_3381_count()::text')) v(what, q_now, q_was) loop
      v_now := pg_temp.answer(w.q_now); v_was := pg_temp.answer(w.q_was);
      insert into seen values (p.k, w.what, v_now, v_was);
    end loop;
    reset role;
  end loop;
end $$;
select is((select string_agg(k || ' ' || what, ', ') from seen where what like 'home%' and now_ is distinct from was), null, 'the home list is that of the earlier body, for everybody of both organisations');
select is((select string_agg(k, ', ') from seen where what = 'count' and now_ is distinct from was), null, 'the count is that of the earlier body');
select is((select string_agg(s.k || ' ' || s.now_, ', ') from seen s join seen h on h.k = s.k and h.what = 'home waits' where s.what = 'count' and s.now_ ~ '^\d+$'
             and s.now_::int <> (select coalesce(sum(value::int), 0) from jsonb_each_text(h.now_::jsonb -> 'counts'))), null, 'the count is the sum of the counts in the list');

-- The comparison is about something: a named person sees more requests than one who is not named, and without named approvers everybody sees all but their own.
create function pg_temp.rows_of(p text, kind text) returns bigint language sql as $$
  select count(*) from seen s, jsonb_array_elements(s.now_::jsonb #> '{sources,approvals}') e where s.k = p and s.what = 'home' and e ->> 'kind' = kind $$;
select is(array[pg_temp.rows_of('f1', 'procurement') > pg_temp.rows_of('f2', 'procurement'), pg_temp.rows_of('of', 'procurement') = (select count(*) from ask where o = 'other')], array[true, true],
  'a named approver sees more requests than the others, and where nobody is named everybody sees all');
select is(pg_temp.rows_of('oa', 'expense') - pg_temp.rows_of('of', 'expense'), (select count(*) from ask where j = 'k2' and n % 2 = 0), 'a claim on site cash over its plan is shown to the Admin only, also where nobody is named');

-- Each route and each default approver, with and without figures, for one caller of each kind: the answer depends on the caller only through the role, the state and the organisation.
create temp table routed (k text, what text, n bigint, differ bigint);
grant all on routed to authenticated;
do $$
declare p record;
begin
  for p in select person.k from person where k in ('ad', 'ex', 'pm', 'f1', 'bo', 'en', 'px', 'of', 'om') order by 1 loop
    perform pg_temp.act(p.k); set local role authenticated;
    insert into routed select p.k, 'route', count(*), count(*) filter (where a.got is distinct from b.got) from
      (select ask.*, f, d from ask, (values ('{}'::jsonb), ('{"basis":1,"other_used":10,"ledger_currency":"IDR","proj_budget":9000,"proj_spent":0,"proj_open":0,"proj_reserved":0,"recorded":{"Materials":{"mapped":true,"amount":0}}}')) fi(f), unnest(array['pm', null]) d) x
      cross join lateral (select array_agg(z::text) got from public.spend_approval_route_from_figures(pg_temp.i(o), pg_temp.i(j), 'Materials', am, 'IDR', pg_temp.i(r), pg_temp.i(d), now(), f) z) a
      cross join lateral (select array_agg(z::text) got from public._was_3381_route(pg_temp.i(o), pg_temp.i(j), 'Materials', am, 'IDR', pg_temp.i(r), pg_temp.i(d), now(), f) z) b;
    insert into routed select p.k, 'default', count(*), count(*) filter (where public.purchase_default_approver_ids(pg_temp.i(o), pg_temp.i(j), pg_temp.i('ask' || n), pg_temp.i(q)) is distinct from
                                                                     public._was_3381_default(pg_temp.i(o), pg_temp.i(j), pg_temp.i('ask' || n), pg_temp.i(q)))
      from ask, unnest(array['pm', 'pm2', 'oe', null]) q;
    reset role;
  end loop;
end $$;
select is((select string_agg(k || ' ' || differ, ', ') from routed where what = 'route' and differ > 0), null, 'each route is that of the earlier body, for each kind of caller');
select is((select string_agg(k || ' ' || differ, ', ') from routed where what = 'default' and differ > 0), null, 'the default approver is that of the earlier body, for each kind of caller');
select pg_temp.act('ex');
select is((select string_agg(distinct coalesce((select string_agg(p.k, '+' order by p.k) from person p where pg_temp.i(p.k) = any (x.ids)), 'nobody'), ', ') from ask, lateral (select public.purchase_default_approver_ids(pg_temp.i(o), pg_temp.i(j), pg_temp.i('ask' || n), pg_temp.i('en')) ids) x where o = 'org'),
  'nobody, pm, pm2, pr', 'the default approvers are a deputy, a manager, a Procurement Manager or nobody');
select pg_temp.act(null);

-- The work where nobody is named, counted in calls. Before 3381 the list and the count asked a route for each of the 90 requests and 90 claims.
set local track_functions = 'all';
create function pg_temp.calls() returns bigint language sql as $$ select coalesce(sum(pg_stat_get_xact_function_calls(oid)), 0)::bigint from pg_proc where pronamespace = 'public'::regnamespace and proname = 'spend_approval_route_from_figures' and pronargs = 9 $$;
create temp table calls as select 'before' as at, pg_temp.calls() as n;
select pg_temp.act('of');
do $$ begin perform public.my_home_needs(), public.my_waiting_for_you_count(); end $$;
insert into calls select 'after', pg_temp.calls();
select is((select max(n) - min(n) from calls), 2 * (select count(*) from ask where j = 'k2' and n % 2 = 0), 'no route is worked out where nobody is named, but for the claims on site cash');
select pg_temp.act(null);

select ok((select count(*) = 3 and bool_and(not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']) from pg_proc p where p.oid in ('public.my_home_needs(user_role,boolean)'::regprocedure, 'public.my_waiting_for_you_count()'::regprocedure,
    'public.spend_approval_route_from_figures(uuid,uuid,budget_category,numeric,text,uuid,uuid,timestamptz,jsonb)'::regprocedure)), 'the three reads keep the rights of the caller');
select ok((select p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=pg_catalog, public, pg_temp'] from pg_proc p where p.oid = 'public.purchase_default_approver_ids(uuid,uuid,uuid,uuid)'::regprocedure), 'the default approver keeps its security mode and search path');
select is((select string_agg(x.f || ' ' || x.r, ', ') from rights x where x.may <> (x.r <> 'anon')), null, 'signed-in people may call the four functions, others may not');
select is((select count(*) from rights), 12::bigint, 'the rights were read before this file gave any');
select * from finish();
rollback;
