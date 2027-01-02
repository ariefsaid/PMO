-- 3382: who may decide the site reports is asked for the whole set, and the holders of equal payment requests are worked out once.
-- What can break: a person decides their own report, a report they entered or checked, or one where they are the foreman; a site supervisor loses or gains a work order;
-- a request gets the holders of another request; or the questions for each row come back.
-- The earlier bodies are kept in fixtures/3382_earlier_bodies.inc for the comparison (_was_3382_*), word for word but for their names.
-- MUTATION NOTES (break the line tagged in 3382; the named assertion must go red; restore):
--   mut:dsr_decide_parties, dsr_foreman_never, the author ........ 'each report is decided by the same people'
--   mut:ss_dsr_default (the work order left out) ................. 'each report is decided by the same people'
--   offset 0 removed, or distinct removed ........................ 'each project is asked once'
--   mut:pr_holder_requester, pr_holder_overhead .................. 'each step has the holders of the earlier body'
--   requester_id left out of the group ........................... 'each step has the holders of the earlier body'
--   mut:dl_no_requester (a plain = on the requester) .............. 'the waiting list has the same rows in the same order'
--   mut:bo_key_held .............................................. 'the billing officer key is held by the same people'
begin;
create extension if not exists pgtap;
select plan(14);
\ir 3240_payment_request_fixture.inc
\ir fixtures/3382_earlier_bodies.inc
create temp table rights as select f, r, has_function_privilege(r, f, 'execute') as may from unnest(array['anon', 'authenticated', 'service_role']) r,
  unnest(array['public.daily_reports_may_decide(uuid[])', 'public.daily_report_may_decide(uuid)', 'public.payment_request_step_holders_many(uuid[],text[])', 'public.billing_officer_key_held(uuid)', 'public.my_waiting_decisions()']) f;

-- More people: a site supervisor of some work orders, one of none, a project control manager, a billing officer, and an operational manager.
insert into person values ('ss', 'org', 'Engineer', 'active', 'site_supervisor'), ('s2', 'org', 'Engineer', 'active', 'site_supervisor'), ('pc', 'org', 'Engineer', 'active', 'project_control_manager'),
  ('bo', 'org', 'Finance', 'active', 'billing_officer'), ('bx', 'org', 'Finance', 'disabled', 'billing_officer'), ('om', 'org', 'Project Manager', 'active', 'operational_manager');
insert into auth.users (id, email) select pg_temp.i(k), 'pr3240-' || k || '@example.com' from person where k in ('ss', 's2', 'pc', 'bo', 'bx', 'om');
set local session_replication_role = replica;   -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select pg_temp.i(k), pg_temp.i(org), 'Person ' || k, 'pr3240-' || k || '@example.com', role::user_role, status::profile_status, job from person where k in ('ss', 's2', 'pc', 'bo', 'bx', 'om');
insert into people (id, org_id, code, kind, name, profile_id) select pg_temp.i('as ' || k), pg_temp.i('org'), '3382-' || k, 'own', 'Foreman ' || k, pg_temp.i(k) from person where k in ('pm', 'f1', 'ss');
insert into projects (id, org_id, name, code, status, project_manager_id, currency, pmo_project_number) values (pg_temp.i('oprj'), pg_temp.i('other'), 'Other Project', '3382-o', 'Ongoing Project', pg_temp.i('oa'), 'IDR', '3382-o');
-- 40 work orders of two projects, and three of the other organisation. The supervisor is responsible for every fourth. One of those is cancelled and one is over.
insert into work_orders (id, org_id, project_id, title, status, order_value, currency, tax_treatment, tax_amount, responsible_person_id, end_date)
  select pg_temp.i('wo' || n), pg_temp.i('org'), pg_temp.i(case when n % 2 = 0 then 'prj' else 'prj2' end), 'Work ' || n, (case when n = 4 then 'Cancelled' else 'Issued' end)::work_order_status, 1000, 'IDR', 'exclusive', 0,
         case when n % 4 = 0 then pg_temp.i('ss') end, case when n = 8 then current_date - 9 end from generate_series(1, 40) n;
insert into work_orders (id, org_id, project_id, title, status, order_value, currency, tax_treatment, tax_amount)
  select pg_temp.i('owo' || n), pg_temp.i('other'), pg_temp.i('oprj'), 'Other work ' || n, 'Issued', 1000, 'IDR', 'exclusive', 0 from generate_series(1, 3) n;
-- Eight reports for each work order: each kind of person who may not decide, next to plain ones.
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at, entered_by_ids, checked_by_ids, foreman_person_id)
  select pg_temp.i('dr' || n || '-' || d), pg_temp.i('org'), pg_temp.i(case when n % 2 = 0 then 'prj' else 'prj2' end), pg_temp.i('wo' || n), current_date - d, case when d = 8 then 'draft' else 'submitted' end,
         pg_temp.i(case d when 1 then 'pm' when 2 then 'ss' else 'en' end), now() - d * interval '1 day', case d when 3 then array[pg_temp.i('f1'), pg_temp.i('pm')] else '{}' end,
         case d when 4 then array[pg_temp.i('ad'), pg_temp.i('ss')] else '{}' end, case d when 5 then pg_temp.i('as pm') when 6 then pg_temp.i('as ss') when 7 then pg_temp.i('as f1') end
    from generate_series(1, 40) n, generate_series(1, 8) d;
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at)
  select pg_temp.i('odr' || n), pg_temp.i('other'), pg_temp.i('oprj'), pg_temp.i('owo' || n), current_date, 'submitted', pg_temp.i('of'), now() from generate_series(1, 3) n;
-- The documents step names its people. One is an operational manager, who decides no cost without a project.
insert into payment_request_step_people (org_id, step, user_id) select pg_temp.i('org'), 'documents', pg_temp.i(k) from unnest(array['om', 'f1', 'pm2']) k;
-- Ordered purchases that wait for a delivery record: of two people, and one of nobody.
insert into procurements (id, org_id, title, requested_by_id, status, total_value, currency, project_id)
  select pg_temp.i('del' || n), pg_temp.i('org'), 'Delivery ' || n, pg_temp.i((array['en', 'pm', null])[1 + n % 3]), 'Ordered', 100, 'IDR', pg_temp.i('prj') from generate_series(1, 9) n;
set local session_replication_role = origin;
-- Requests of three people on each project and without one. Their steps are equal in groups.
create temp table made as select row_number() over ()::int as n, pr, req, st from unnest(array['prj', 'prj2', null]) pr, unnest(array['en', 'pm', 'f1', 'om']) req, unnest(array['Requested', 'Approved']) st, generate_series(1, 3);
do $$ declare m record; begin
  for m in select * from made loop
    perform pg_temp.purchase('q' || m.n, jsonb_build_object('status', m.st, 'project', m.pr, 'by', m.req));
    perform pg_temp.request('h' || m.n, 'q' || m.n, jsonb_build_object('by', m.req, 'amount', 100 + m.n));
  end loop; end $$;
create temp table report as select id from daily_site_reports where org_id in (pg_temp.i('org'), pg_temp.i('other'));
create temp table step as select pg_temp.i('h' || n) as request_id, s as step from made, unnest(array['project', 'documents', 'tax', 'finance', 'fast_track', 'unknown']) s;

analyze profiles; analyze projects; analyze work_orders; analyze daily_site_reports; analyze procurements; analyze payment_requests; analyze payment_request_steps;
create temp table seen (k text, reports text, reports_set text, reports_was text, steps_differ bigint, keys text, keys_was text, waits text, waits_was text, reports_wait bigint);
create function pg_temp.waiting(f text) returns text language plpgsql as $$
declare v text; begin execute format('select string_agg(w::text, chr(10)) from %s() w', f) into v; return v; exception when others then return sqlstate; end $$;
do $$
declare p record;
begin
  for p in select person.k from person order by 1 loop
    perform pg_temp.act(p.k);
    insert into seen select p.k,
      (select string_agg(d.id::text, ' ' order by d.id) from report d where public.daily_report_may_decide(d.id)),
      (select string_agg(d::text, ' ' order by d) from public.daily_reports_may_decide(array(select id from report)) d),
      (select string_agg(d.id::text, ' ' order by d.id) from report d where public._was_3382_report(d.id)),
      (select count(*) from ((select to_jsonb(a) from public.payment_request_step_holders_many(array(select request_id from step order by 1, step), array(select step from step order by request_id, 1)) a
                              except all select to_jsonb(b) from public._was_3382_holders(array(select request_id from step order by 1, step), array(select step from step order by request_id, 1)) b)
                       union all (select to_jsonb(b) from public._was_3382_holders(array(select request_id from step order by 1, step), array(select step from step order by request_id, 1)) b
                              except all select to_jsonb(a) from public.payment_request_step_holders_many(array(select request_id from step order by 1, step), array(select step from step order by request_id, 1)) a)) d) where p.k <> 'fu';
    update seen set keys = (select string_agg(x.k, ' ' order by x.k) from person x where public.billing_officer_key_held(pg_temp.i(x.k))),
                    keys_was = (select string_agg(x.k, ' ' order by x.k) from person x where public._was_3382_key(pg_temp.i(x.k))),
                    waits = pg_temp.waiting('public.my_waiting_decisions'), waits_was = pg_temp.waiting('public._was_3382_waiting') where seen.k = p.k;
    update seen set reports_wait = (select count(*) from regexp_matches(coalesce(waits, ''), '\(daily_report,', 'g')) where seen.k = p.k;
  end loop;
  perform pg_temp.act(null);
end $$;
select is((select string_agg(k, ', ') from seen where reports is distinct from reports_was), null, 'each report is decided by the same people as in the earlier body');
select is((select string_agg(k, ', ') from seen where reports_set is distinct from reports), null, 'the set gives the same answer as one report at a time');
select is((select string_agg(k || ' ' || steps_differ, ', ') from seen where steps_differ > 0), null, 'each step has the holders of the earlier body, for every caller');
select is((select string_agg(k, ', ') from seen where keys is distinct from keys_was), null, 'the billing officer key is held by the same people');
select is((select string_agg(k, ', ') from seen where waits is distinct from waits_was), null, 'the waiting list has the same rows in the same order, for everybody');

-- The comparison is about something. 40 work orders with seven submitted reports: each person misses the days where they are a part of the report.
select is((select string_agg(k || ' ' || reports_wait, ', ' order by k) from seen where k in ('ad', 'f1', 'f2', 'pm', 'pm2', 'ss', 's2', 'pc', 'en', 'oa', 'of')), 'ad 240, en 80, f1 200, f2 280, oa 3, of 0, pc 280, pm 160, pm2 280, s2 0, ss 32',
  'each person has the reports that wait for them, without their own, entered, checked and led ones');
select is((select count(*) from regexp_matches((select waits from seen where k = 'ad'), '\(delivery_record,', 'g')), 9::bigint, 'an ordered purchase without a requester waits for a delivery record too');
select is((select string_agg(distinct keys, ', ') from seen where k = 'ad'), 'bo', 'an active billing officer holds the key, and one who is not active does not');
select cmp_ok((select count(distinct holder_ids) from (select pg_temp.act('ad')) a, public._was_3382_holders(array(select request_id from step order by 1, step), array(select step from step order by request_id, 1))), '>', 8::bigint, 'the steps have many different lists of people');

-- The work of one waiting list, counted in calls. Before 3382 the right was asked for each work order and each kind of part, and the key with the slow check first.
set local track_functions = 'all';
create function pg_temp.calls(f text) returns bigint language sql as $$ select coalesce(sum(pg_stat_get_xact_function_calls(oid)), 0)::bigint from pg_proc where pronamespace = 'public'::regnamespace and proname = f $$;
create temp table before as select f, pg_temp.calls(f) as n from unnest(array['dsr_may_validate', 'holds_job_role']) f;
select pg_temp.act('pc');
do $$ begin perform count(*) from public.daily_reports_may_decide(array(select id from report)); end $$;
select is(pg_temp.calls('dsr_may_validate') - (select n from before where f = 'dsr_may_validate'), 2::bigint, 'each project is asked once, and not each of the 320 reports');
update before set n = pg_temp.calls(f);
do $$ begin perform count(*) from public.my_waiting_decisions(); end $$;
select is(pg_temp.calls('dsr_may_validate') - (select n from before where f = 'dsr_may_validate'), 2::bigint, 'the waiting list asks each project once');
select pg_temp.act(null);

select ok((select count(*) = 2 and bool_and(not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']) from pg_proc p where p.oid in ('public.daily_reports_may_decide(uuid[])'::regprocedure, 'public.daily_report_may_decide(uuid)'::regprocedure))
      and (select count(*) = 2 and bool_and(p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']) from pg_proc p where p.oid in ('public.my_waiting_decisions()'::regprocedure, 'public.payment_request_step_holders_many(uuid[],text[])'::regprocedure))
      and (select p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=pg_catalog, public, pg_temp'] from pg_proc p where p.oid = 'public.billing_officer_key_held(uuid)'::regprocedure), 'the functions keep their security mode and search path');
select is((select string_agg(f || ' ' || r, ', ' order by f, r) from rights where may and r <> 'service_role' and f !~ 'my_waiting_decisions'), null, 'no signed-in person may call the helpers');
select is((select string_agg(r, ', ' order by r) from rights where may and f ~ 'my_waiting_decisions'), 'authenticated, service_role', 'signed-in people may read the waiting list');
select * from finish();
rollback;
