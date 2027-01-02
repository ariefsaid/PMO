-- 3373: who may not hold a step, and which purchase gives its route. 3373_payment_request_holders_at_once proves that the set functions answer as the
-- earlier body did. This file names the answers, so a rule that is lost in both is seen here.
-- The three people who hold nothing stand on every list that can name a holder: they have the access level of Finance or Executive, they decided the
-- purchase, they manage the project, they are its approvers, Admin named them for a step, and each waiting step has them on paper.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3373, person: "and payment_request_person_may_hold(x.id)" removed ......... 'the project step leaves ... out'
--   3373, fast_track: "and payment_request_person_may_hold(p.id)" removed ..... 'the fast track leaves ... out'
--   3231, the line of pr_hold_light, pr_hold_billing or pr_hold_active ........ the three 'leave(s) ... out' assertions
--   3373, mut:pr_wait_decide (the filter removed) ............................. 'they see no waiting row'
--   3373, the budget line figures found by project alone ...................... 'each request keeps its own route'
--   3373, q.budget_category of the route replaced by 'Materials' .............. 'each request keeps its own route'
--   3373, q.purchase_currency replaced by 'IDR' ............................... 'each request keeps its own route'
begin;
create extension if not exists pgtap;
select plan(9);
\ir 3240_payment_request_fixture.inc
-- bo and xb: Billing Officers. lt and xl: light accounts. ds and xs: archived people. The first of each pair has the level of Finance, the second of Executive.
insert into person values ('bo', 'org', 'Finance', 'active', 'billing_officer'), ('lt', 'org', 'Finance', 'active', 'field_user'), ('ds', 'org', 'Finance', 'disabled', null),
  ('xb', 'org', 'Executive', 'active', 'billing_officer'), ('xl', 'org', 'Executive', 'active', 'foreman'), ('xs', 'org', 'Executive', 'disabled', null);
create temp table barred as select k from unnest(array['bo', 'lt', 'ds', 'xb', 'xl', 'xs']) k;
set local session_replication_role = replica;
insert into auth.users (id, email) select pg_temp.i(k), 'pr3373-' || k || '@example.com' from barred;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i(p.k), pg_temp.i('org'), 'Person ' || p.k, 'pr3373-' || p.k || '@example.com', p.role::user_role, p.status::profile_status, p.job from person p join barred using (k);
insert into spend_approvers (org_id, project_id, profile_id) select pg_temp.i('org'), pg_temp.i('prj'), pg_temp.i(k) from barred;
insert into payment_request_step_people (org_id, step, user_id) select pg_temp.i('org'), 'tax', pg_temp.i(k) from barred;
insert into payment_request_step_people (org_id, step, user_id) values (pg_temp.i('org'), 'tax', pg_temp.i('f2'));
-- One project for each of the six, who manages it.
insert into projects (id, org_id, name, code, status, project_manager_id, currency, pmo_project_number)
select pg_temp.i('own-' || k), pg_temp.i('org'), 'Project of ' || k, 'PR3373-' || k, 'Ongoing Project', pg_temp.i(k), 'IDR', 'PR3373-' || k from barred;
set local session_replication_role = origin;
create function pg_temp.names(ids uuid[]) returns text language sql as $$ select coalesce(string_agg(p.k, ' ' order by p.k), '') from person p where pg_temp.i(p.k) = any (ids) $$;
do $$ declare b record; begin
  for b in select k from barred loop
    -- w: this person decided the purchase of project one. v: this person manages the project.
    perform pg_temp.purchase('w' || b.k, jsonb_build_object('approver', b.k)), pg_temp.request('rw' || b.k, 'w' || b.k);
    perform pg_temp.purchase('v' || b.k, jsonb_build_object('project', 'own-' || b.k)), pg_temp.request('rv' || b.k, 'v' || b.k);
  end loop; end $$;
set local session_replication_role = replica;
delete from payment_request_steps where org_id = pg_temp.i('org');
insert into payment_request_steps (id, org_id, request_id, round, step, status, holder_ids, opened_at)
select gen_random_uuid(), r.org_id, r.id, 1, s, 'waiting', (select array_agg(pg_temp.i(k)) from (select k from barred union select unnest(array['pm', 'ex', 'f2'])) x), now()
  from payment_requests r, unnest(array['project', 'documents', 'tax', 'finance', 'fast_track']) s where r.org_id = pg_temp.i('org');
set local session_replication_role = origin;

create function pg_temp.held(p_step text) returns table (ids uuid[]) language sql as $$
  select h.holder_ids from public.payment_request_step_holders_many((select array_agg(id) from payment_requests where org_id = pg_temp.i('org')),
    (select array_agg(p_step) from payment_requests where org_id = pg_temp.i('org'))) h $$;
select pg_temp.act('ex');
select is((select count(*) from pg_temp.held('project')), 12::bigint, 'twelve requests wait, two for each of the six people');
select is((select string_agg(distinct b.k, ' ' order by b.k) from pg_temp.held('project') h join barred b on pg_temp.i(b.k) = any (h.ids)), null,
  'the project step leaves a light account, a Billing Officer and an archived person out, also when that person decided the purchase or manages the project');
select is((select string_agg(distinct pg_temp.names(h.ids), ', ') from pg_temp.held('fast_track') h), 'ex f1 f2 f3', 'the fast track leaves them out, with the level of Finance and of Executive');
select is((select string_agg(distinct pg_temp.names(h.ids), ', ') from pg_temp.held('documents') h) || ' | ' || (select string_agg(distinct pg_temp.names(h.ids), ', ') from pg_temp.held('tax') h),
  'f1 f2 f3 | f2', 'the steps of Finance leave them out, by default and when Admin named them');
-- The project step of a decided purchase refuses a light caller, so the rows of the light accounts are read without it.
create function pg_temp.rows_of(u text) returns bigint language plpgsql as $$
declare n bigint;
begin
  perform pg_temp.act(u);
  select count(*) into n from public.payment_request_waiting_decisions(pg_temp.i('org'), pg_temp.i(u), (select role::user_role from person where k = u));
  return n;
end $$;
select is(pg_temp.rows_of('ex') || ' ' || pg_temp.rows_of('f2'), '12 12', 'the Executive and a Finance member see the twelve requests');
set local session_replication_role = replica;
delete from payment_request_steps where org_id = pg_temp.i('org') and step = 'project';
set local session_replication_role = origin;
select is((select string_agg(k || ' ' || pg_temp.rows_of(k), ', ' order by k) from barred), 'bo 0, ds 0, lt 0, xb 0, xl 0, xs 0', 'they see no waiting row, although each step names them');

-- ── one project, another category, another currency ────────────────────────────────────────────────
-- Project six has approvers pm and ex, and 5,000 for Materials and 600 for Labor. An approved purchase uses 500 of Labor, so 300 fits Materials and not Labor.
-- A purchase in dollars fits no budget in rupiah. Within the budget the approvers of the project decide, and above it the seniors: f3 for an amount below
-- 10,000, and f1 above it. An amount in another currency goes to the highest level.
select pg_temp.act(null);
set local session_replication_role = replica;
insert into projects (id, org_id, name, code, status, project_manager_id, currency, pmo_project_number) values
  (pg_temp.i('prj6'), pg_temp.i('org'), 'Project Six', 'PR3373-6', 'Ongoing Project', pg_temp.i('pm2'), 'IDR', 'PR3373-6');
insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.i('org'), pg_temp.i('prj6'), pg_temp.i('pm')), (pg_temp.i('org'), pg_temp.i('prj6'), pg_temp.i('ex'));
insert into spend_approvers (org_id, project_id, profile_id, min_amount) values (pg_temp.i('org'), null, pg_temp.i('f3'), 0), (pg_temp.i('org'), null, pg_temp.i('f1'), 10000);
insert into spend_approval_settings (org_id, tiers_enabled) values (pg_temp.i('org'), true) on conflict (org_id) do update set tiers_enabled = true;
insert into budget_versions (id, org_id, project_id, version, status, currency, name, activated_at) values (pg_temp.i('bv6'), pg_temp.i('org'), pg_temp.i('prj6'), 1, 'Active', 'IDR', 'Budget', now() - interval '9 days');
insert into budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount) values
  (pg_temp.i('bl6m'), pg_temp.i('org'), pg_temp.i('bv6'), 'Materials', 'Materials', 5000), (pg_temp.i('bl6l'), pg_temp.i('org'), pg_temp.i('bv6'), 'Labor', 'Labor', 600);
set local session_replication_role = origin;
do $$ begin
  perform pg_temp.purchase('used', '{"project":"prj6","total":500}');
  perform pg_temp.purchase('cm', '{"project":"prj6","total":300,"status":"Requested"}'), pg_temp.purchase('cl', '{"project":"prj6","total":300,"status":"Requested"}'),
          pg_temp.purchase('cd', '{"project":"prj6","total":300,"status":"Requested","currency":"USD"}');
  set local session_replication_role = replica;
  update procurements set budget_category = 'Labor' where id in (pg_temp.i('used'), pg_temp.i('cl'));
  set local session_replication_role = origin;
  perform pg_temp.request('rcm', 'cm', '{"open":false}'), pg_temp.request('rcl', 'cl', '{"open":false}'), pg_temp.request('rcd', 'cd', '{"open":false,"currency":"USD"}');
end $$;
select pg_temp.act('ex');
create function pg_temp.routes(ks text[]) returns text language sql as $$
  select string_agg(k || ': ' || pg_temp.names(h.holder_ids), ', ' order by k) from unnest(ks) k
    join public.payment_request_project_holders_many((select array_agg(pg_temp.i('r' || x) order by o) from unnest(ks) with ordinality u(x, o))) h on h.request_id = pg_temp.i('r' || k) $$;
select is(pg_temp.routes(array['cm', 'cl', 'cd']), 'cd: f1, cl: f3, cm: ex pm', 'each request keeps its own route: Materials fits the budget, Labor does not, and the dollars go to the highest level');
select is(pg_temp.routes(array['cd', 'cl', 'cm']), pg_temp.routes(array['cm', 'cl', 'cd']), 'the order of the set changes no route');
select is((select string_agg(k || ': ' || r.reason, ', ' order by k) from unnest(array['cm', 'cl', 'cd']) k join procurements p on p.id = pg_temp.i(k)
    cross join lateral public.spend_approval_route(p.org_id, p.project_id, p.budget_category, p.total_value, p.currency, p.requested_by_id, p_procurement => p.id) r),
  'cd: currency_mismatch, cl: exceeds_line, cm: within_budget', 'the three purchases have three different reasons');
select * from finish();
rollback;
