-- 3391: the home list and the waiting count ask who decides once for equal requests, and read the spending figures only when they decide it.
-- What can break: a person sees a request that waits for somebody else, or misses one that waits for them, because two requests shared an answer that they should not share,
-- or because the figures were left out where they decide. The earlier bodies are kept in fixtures/3391_earlier_bodies.inc for the comparison (_was_3391_*).
-- Two organisations, every person of both, and seven ways to name approvers of spending.
-- MUTATION NOTES (break the line tagged in 3391; the named assertion must go red; restore):
--   mut:others_tiers (never true) ................................. 'the home list is that of the earlier body'
--   mut:others_purchase_key (without the requester, or without purchase_type_id) ... the same
--   mut:others_claim_key (without the claimant) ................... the same
--   mut:others_reason_final (always false) ........................ the same
--   mut:others_figures_decide (always false) ...................... the same
--   mut:others_site_cash (the line lost) .......................... the same
--   mut:home_hidden_purchases, home_hidden_claims, home_named_*, count_named_* ... 'the home list' or 'the count is that of the earlier body'
--   mut:others_figures_decide (always true) ....................... 'no figure is read where it cannot change who decides'
-- Nine special cases, each in its own organisation (fixtures/3391_nine_cases.inc). Break the line; '<case>: the home list and the count ...' must go red:
--   another currency: p.currency and c.currency left out of the groups .......... stand-in: mut:others_figures_decide (always false)
--   unknown actuals: mut:others_figures_decide (the answer with room in the budget is taken, without the question for each request)
--   prices hidden: the groups read procurements_masked instead of procurements ... limit by amount: mut:others_tiers (never true)
--   no budget: a request without a budget waits for everybody .................... no manager: an Admin route waits for nobody
--   requester approves: the groups without the requester and the claimant ........ site cash: mut:others_site_cash (the line lost)
begin;
create extension if not exists pgtap;
select plan(25);
\ir 3240_payment_request_fixture.inc
\ir fixtures/3391_earlier_bodies.inc
create temp table rights as select f, r, has_function_privilege(r, f, 'execute') as may from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['public.my_home_needs(user_role,boolean)',
  'public.my_waiting_for_you_count()', 'public.spend_requests_waiting_for_others(uuid[],uuid[])']) f;
grant execute on function public._was_3391_home(user_role, boolean), public._was_3391_count() to authenticated;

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


-- The ways to name approvers. Each way replaces the one before.
create temp table naming (way text, o text, j text, who text, least numeric);
insert into naming values
  ('organisation', 'org', null, 'ex', null), ('organisation', 'other', null, 'oe', null),
  ('projects', 'org', 'j1', 'f1', null), ('projects', 'org', 'j2', 'pm', null), ('projects', 'org', 'j3', 'ex', null), ('projects', 'other', 'k1', 'om', null),
  ('both', 'org', null, 'ex', null), ('both', 'org', 'j1', 'f1', null), ('both', 'org', 'j2', 'pm', null), ('both', 'other', null, 'oe', null), ('both', 'other', 'k1', 'om', null),
  ('nobody can', 'org', null, 'px', null), ('nobody can', 'org', 'j2', 'px', null), ('nobody can', 'other', 'k2', 'om', null),
  ('only projects, nobody can', 'org', 'j2', 'px', null), ('only projects, nobody can', 'org', 'j1', 'px', null), ('only projects, nobody can', 'other', 'k1', 'oe', null),
  ('limits', 'org', null, 'f1', 0), ('limits', 'org', null, 'ex', 10000), ('limits', 'org', 'j1', 'pm', 0), ('limits', 'org', 'j1', 'pm2', 1000), ('limits', 'other', null, 'of', 0), ('limits', 'other', null, 'oe', 20000);
create temp table seen (way text, k text, what text, now_ text, was text);
create temp table routed (way text, o text, route text, reason text);
create temp table calls (way text, figures bigint, routes bigint);
create function pg_temp.answer(q text) returns text language plpgsql as $$
declare v text; begin execute q into v; return v; exception when others then return sqlstate || ' ' || replace(sqlerrm, '_was_3391_', ''); end $$;
create function pg_temp.calls(f text) returns bigint language sql as $$ select coalesce(sum(pg_stat_get_xact_function_calls(oid)), 0)::bigint from pg_proc where pronamespace = 'public'::regnamespace and proname = f and pronargs in (1, 10) $$;
grant all on seen, ask, routed to authenticated;
set local track_functions = 'all';
do $$
declare p record; w record; v_way text; v_now text; v_was text; v_figures bigint; v_routes bigint;
begin
  foreach v_way in array array['nobody', 'organisation', 'projects', 'both', 'nobody can', 'only projects, nobody can', 'limits'] loop
    set local session_replication_role = replica;
    delete from spend_approvers where org_id in (pg_temp.i('org'), pg_temp.i('other'));
    insert into spend_approvers (org_id, project_id, profile_id, min_amount) select pg_temp.i(n.o), pg_temp.i(n.j), pg_temp.i(n.who), n.least from naming n where n.way = v_way;
    delete from spend_approval_settings where org_id in (pg_temp.i('org'), pg_temp.i('other'));
    if v_way = 'limits' then insert into spend_approval_settings (org_id, tiers_enabled) values (pg_temp.i('org'), true), (pg_temp.i('other'), true); end if;
    set local session_replication_role = origin;
    for p in select person.k, person.org from person order by 1 loop
      perform pg_temp.act(p.k); set local role authenticated;
      for w in select * from (values
        ('home', 'select public.my_home_needs()::text', 'select public._was_3391_home()::text'),
        ('home waits', 'select public.my_home_needs(null, true)::text', 'select public._was_3391_home(null, true)::text'),
        ('count', 'select public.my_waiting_for_you_count()::text', 'select public._was_3391_count()::text')) v(what, q_now, q_was)
               where v_way = 'both' or v.what <> 'home' loop   -- the rest of the list does not depend on the named people
        v_now := pg_temp.answer(w.q_now); v_was := pg_temp.answer(w.q_was);
        insert into seen values (v_way, p.k, w.what, v_now, v_was);
      end loop;
      reset role;
    end loop;
    perform pg_temp.act('ex'); set local role authenticated;
    insert into routed select v_way, 'org', r.route, r.reason from public.get_procurement_approval_routes(array(select pg_temp.i('ask' || n) from ask)) r;
    reset role;
    -- The work for a person who is named nowhere.
    perform pg_temp.act('f2');
    v_figures := pg_temp.calls('spend_route_project_figures_core');
    perform public.spend_requests_waiting_for_others(array(select pg_temp.i('ask' || n) from ask where o = 'org' and j in ('j1', 'j2')), '{}');
    v_figures := pg_temp.calls('spend_route_project_figures_core') - v_figures;
    v_routes := pg_temp.calls('spend_approval_route_from_figures');
    perform public.spend_requests_waiting_for_others(array(select pg_temp.i('ask' || n) from ask where o = 'org' and j in ('j3', 'j4', 'j5')), '{}');   -- without a budget
    insert into calls values (v_way, v_figures, pg_temp.calls('spend_approval_route_from_figures') - v_routes);
  end loop;
end $$;
select is((select string_agg(way || ': ' || k || ' ' || what, ', ') from seen where what like 'home%' and now_ is distinct from was), null, 'the home list is that of the earlier body, for everybody of both organisations and each way to name approvers');
select is((select string_agg(way || ': ' || k, ', ') from seen where what = 'count' and now_ is distinct from was), null, 'the count is that of the earlier body');
select is((select string_agg(s.way || ': ' || s.k || ' ' || s.now_, ', ') from seen s join seen h on h.way = s.way and h.k = s.k and h.what = 'home waits' where s.what = 'count' and s.now_ ~ '^\d+$'
             and s.now_::int <> (select coalesce(sum(value::int), 0) from jsonb_each_text(h.now_::jsonb -> 'counts'))), null, 'the count is the sum of the counts in the list');

-- The comparison is about something.
select is((select string_agg(distinct route, ', ' order by route) from routed), 'admin, flat, org, project', 'each route occurs');
select is((select array_agg(distinct reason order by reason) @> array['exceeds_line', 'no_active_budget', 'no_project', 'within_budget'] from routed where way = 'both'), true, 'requests within their budget, over it and without one occur');
select ok((select count(distinct now_) > 4 from seen s where s.what = 'count' and s.k in ('f1', 'ex', 'pm') and s.way <> 'limits'), 'what waits for a person changes with the named people');

-- The work.
select is((select figures from calls where way = 'both'), 0::bigint, 'no figure is read where it cannot change who decides');
select is((select routes from calls where way = 'both'), (select count(distinct (j, r, t)) from ask where o = 'org' and j in ('j3', 'j4', 'j5')), 'equal requests share one answer: 27 questions for 54 requests');

select ok((select count(*) = 3 and bool_and(not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']) from pg_proc p where p.oid in ('public.my_home_needs(user_role,boolean)'::regprocedure, 'public.my_waiting_for_you_count()'::regprocedure,
    'public.spend_requests_waiting_for_others(uuid[],uuid[])'::regprocedure)), 'the three reads keep the rights of the caller');
select is((select string_agg(x.f || ' ' || x.r, ', ') from rights x where x.may <> (x.r <> 'anon')), null, 'signed-in people may call the three functions, others may not');
-- The nine special cases: Finance, Executive, Admin and Project Manager read, and each of them is the named person once for the organisation, once for the project and once for both.
\ir fixtures/3391_nine_cases.inc
select is((select string_agg(distinct x.way || ' ' || x.named || ': ' || x.k || ' ' || x.what, ', ') from special_seen x where x.c = s.c and x.now_ is distinct from x.was), null,
          s.c || ': the home list and the count are those of the earlier body') from special s order by s.n;
select is((select count(*) from special_seen where (what = 'count' and now_ ~ '^\d+$') or (what = 'home list' and now_::jsonb -> 'failed' = '[]')), 864::bigint, 'nine cases, twelve ways to name, four readers and two reads: each one gives an answer');
select is((select string_agg(distinct x.c || ' ' || x.way, ', ') from (select c, way, named from special_seen where what = 'count' group by 1, 2, 3 having count(distinct was) = 1) x), null, 'in each case and way the named people change what waits for a reader');
select is((select string_agg(r.c || ': ' || r.reasons, '; ' order by r.c) from (select c, string_agg(distinct reason, ' ' order by reason) as reasons from special_routed
             where c in ('another currency', 'unknown actuals', 'no budget', 'site cash') group by c) r),
  'another currency: currency_mismatch exceeds_line within_budget; no budget: no_active_budget; site cash: exceeds_line over the plan within_budget; unknown actuals: exceeds_line spending_unknown within_budget',
  'the currency, the missing budget, the plan of the month and the unknown actuals give their own reason');
select is((select count(*) from special_seen where c = 'stand-in' and way = 'project' and what = 'count' and (was::int > 0) <> (k = named)), 0::bigint, 'the stand-in decides for the manager who is away, and no other reader does');
select is((select count(*) from special_prices where sees), 0::bigint, 'no reader of the case without prices may see prices');
select ok((select bool_and(was::int > 0) from special_seen s join reader r on r.k = s.named where s.c = 'limit by amount' and s.way = 'organisation' and s.what = 'count' and s.k = r.next_k)
      and (select count(*) from special_routed where c = 'limit by amount' and route in ('org', 'project')) > 0
      and (select count(distinct (l.was, l.k)) from special_seen l join special_seen o using (way, named, k, what) where l.c = 'limit by amount' and o.c = 'requester approves' and l.what = 'count' and l.was <> o.was) > 0, 'a limit by amount gives a part of the requests to the next person');
select * from finish();
rollback;
