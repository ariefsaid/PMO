-- 3308_daily_profit_shared_speed.test.sql — the shared functions of 3308 answer as the definitions before them.
-- Migration under test: 3308. The Finance report read (3144) adds up its cost lines (PACK). The functions named old_ are the earlier definitions (3202, 1041, 2132, 2046, 3185, 3270), kept here as the reference. Each
-- comparison states how many cases it holds, so that an empty fixture cannot pass. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:dp_split_rest: leave the rest out, or "w > v_top" becomes ">=" ................. 'SPLIT-1 ...'
--   mut:vendor_named: leave the vendor condition out .................................. 'LINES-2 ...'
--   leave "b.rate > 0" out of dsr_line_rate ........................................... 'RATE-1 ...'
--   give the own rate of a login the rank 2 for an archived people row ................ 'OWN-1 ...'
--   mut:pack_lines: group by the record too ........................................... 'PACK-1 ...'
--   mut:pack_unknown: sum the known amounts only ...................................... 'PACK-2 ...'
--   mut:pack_alone: leave the date and the reference out of a line that stands alone .. 'PACK-4 ...'
--   mut:rr_pcm_revenue, mut:ds_om_revenue (3295): leave the line out .................. 'RIGHT-1 ...'
begin;
create extension if not exists pgtap;
select plan(18);

-- ── the earlier definitions ─────────────────────────────────────────────────────────────────────────
create function pg_temp.old_labour_own_rate_persons(p_org uuid)
returns table(person uuid, rank integer, rate_id uuid, effective_from date, effective_to date)
language sql stable security definer set search_path = public, pg_temp as $$
  select k.person, k.rank, r.id, r.effective_from, r.effective_to
    from public.labour_cost_rates r
   cross join lateral (
     select r.worker_id as person, 0 as rank where r.worker_id is not null
     union all select r.person_id, 1 where r.person_id is not null
     union all select w.profile_id, case when w.archived_at is null then 2 else 3 end
                 from public.people w where w.id = r.worker_id and w.profile_id is not null
     union all select o.id, case when w.archived_at is null then 2 else 3 end
                 from public.people w join public.people o on o.profile_id = w.profile_id and o.id <> w.id where w.id = r.worker_id
     union all select o.id, 4 from public.people o where o.profile_id = r.person_id) k
   where r.org_id = p_org and r.subject_kind = 'person' and r.archived_at is null
$$;
create function pg_temp.old_dsr_line_rate(p_work_order_line uuid, p_sub_stage text, p_variant uuid, p_as_of date, p_area uuid default null)
returns table (rate numeric, rate_id uuid, source text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare b record; v_variant uuid; v_rate record; v_weight numeric; v_wfrom date; v_area uuid; v_area_rate numeric;
begin
  select bi.id, bi.project_id, bi.rate, bi.catalogue_item_id, bi.catalogue_variant_id, w.area_id as wo_area into b
    from public.work_order_lines l join public.boq_items bi on bi.id = l.boq_item_id
    join public.work_orders w on w.id = l.work_order_id where l.id = p_work_order_line;
  if b.id is null then return; end if;
  if b.catalogue_item_id is null then
    if p_sub_stage is null and b.rate > 0 then
      -- A contract rate may carry a rate per area: the report's own area, else the work order's, when one is set for this line.
      v_area := coalesce(p_area, b.wo_area);
      if v_area is not null then
        select ar.rate into v_area_rate from public.boq_item_area_rates ar where ar.boq_item_id = b.id and ar.area_id = v_area;
      end if;
      rate := coalesce(v_area_rate, b.rate); rate_id := null; source := 'contract'; return next;
    end if;
    return;
  end if;
  v_variant := coalesce(p_variant, b.catalogue_variant_id,
    (select v.id from public.rate_catalogue_variants v where v.project_id = b.project_id and v.is_default));
  if v_variant is null then return; end if;
  select r.id, r.rate into v_rate from public.rate_catalogue_rates r
   where r.item_id = b.catalogue_item_id and r.variant_id = v_variant and r.effective_from <= p_as_of
   order by r.effective_from desc limit 1;
  if v_rate.id is null then return; end if;
  if p_sub_stage is null then
    rate := v_rate.rate; rate_id := v_rate.id; source := 'catalogue'; return next; return;
  end if;
  select max(w.effective_from) into v_wfrom from public.rate_catalogue_stage_weights w
   where w.item_id = b.catalogue_item_id and w.effective_from <= p_as_of;
  select w.weight_pct into v_weight from public.rate_catalogue_stage_weights w
   where w.item_id = b.catalogue_item_id and w.effective_from = v_wfrom and lower(w.stage) = lower(btrim(p_sub_stage));
  if v_weight is null then return; end if;
  rate := v_rate.rate * v_weight / 100; rate_id := v_rate.id; source := 'catalogue'; return next;
end $$;
create function pg_temp.old_dp_split_amount(p_amount numeric, p_weights numeric[]) returns numeric[]
  language sql immutable set search_path = public, pg_temp as $$
  with w as (select u.i, coalesce(u.w, 0) as w from unnest(p_weights) with ordinality u(w, i)),
  t as (select sum(w.w) as total, (array_agg(w.i order by w.w desc, w.i))[1] as largest from w),
  parts as (select w.i, round(p_amount * w.w / t.total, 2) as part, w.i = t.largest as takes_rest from w cross join t where t.total > 0)
  select array_agg(p.part + case when p.takes_rest then p_amount - (select sum(q.part) from parts q) else 0 end order by p.i) from parts p  -- mut:dp_split_rest
$$;
create function pg_temp.old_dsr_may_see_revenue(p_project uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(public.is_active_member() and exists (
    select 1 from public.projects p
     where p.id = p_project and p.org_id = public.auth_org_id()
       and (public.auth_role() in ('Admin','Finance','Executive')
            or (public.auth_role() = 'Project Manager' and p.project_manager_id = auth.uid())
            or public.actor_holds_job_role('project_control_manager'))), false)                            -- mut:rr_pcm_revenue
$function$;
create function pg_temp.old_dsr_may_see_daily_revenue(p_project uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(pg_temp.old_dsr_may_see_revenue(p_project)
    or (public.is_active_member() and exists (
         select 1 from public.projects p
          where p.id = p_project and p.org_id = (select public.auth_org_id()))
        and public.actor_holds_job_role('operational_manager')), false)                                -- mut:ds_om_revenue
$function$;
create function pg_temp.old_dp_may_read(p_project uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(pg_temp.old_dsr_may_see_daily_revenue(p_project) and (select public.actor_shown_prices()), false)  -- mut:dp_read_prices
$$;

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3308-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values (pg_temp.u('org'), 'DQS Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.u('other'), 'DQS Other', 'IDR', 'Asia/Jakarta', true);
insert into auth.users (id, email) select pg_temp.u(k), 'dp3308-' || k || '@example.com' from unnest(array['Admin', 'Finance', 'Executive', 'pm', 'pm2', 'pcm', 'om', 'eng', 'eng2', 'gone', 'alien']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select pg_temp.u(k), pg_temp.u(org), 'Made-up ' || k, 'dp3308-' || k || '@example.com', r::user_role, s::profile_status, b from (values
    ('Admin', 'org', 'Admin', 'active', null), ('Finance', 'org', 'Finance', 'active', null), ('Executive', 'org', 'Executive', 'active', null), ('pm', 'org', 'Project Manager', 'active', null),
    ('pm2', 'org', 'Project Manager', 'active', null), ('pcm', 'org', 'Engineer', 'active', 'project_control_manager'), ('om', 'org', 'Engineer', 'active', 'operational_manager'),
    ('eng', 'org', 'Engineer', 'active', null), ('eng2', 'org', 'Engineer', 'active', null), ('gone', 'org', 'Admin', 'disabled', null), ('alien', 'other', 'Admin', 'active', null)) x(k, org, r, s, b);
insert into projects (id, org_id, pmo_project_number, name, status, currency, project_manager_id) values
  (pg_temp.u('p1'), pg_temp.u('org'), 'DQS-1', 'Project 1', 'Ongoing Project', 'IDR', pg_temp.u('pm')), (pg_temp.u('p2'), pg_temp.u('org'), 'DQS-2', 'Project 2', 'Ongoing Project', 'IDR', pg_temp.u('pm2')),
  (pg_temp.u('p3'), pg_temp.u('other'), 'DQS-3', 'Project 3', 'Ongoing Project', 'IDR', pg_temp.u('alien'));

-- ── the split of an amount ──────────────────────────────────────────────────────────────────────────
create temp table splits as
  select a.amount, w.weights from unnest(array[null, 0, 0.01, 100, 100.005, -33.33, 1234567.89, 7000000]) a(amount)
   cross join (values (null::numeric[]), ('{}'), ('{0}'), ('{0,0}'), ('{null}'), ('{null,0,3}'), ('{1}'), ('{1,1,1}'), ('{3.5,4.50,0}'), ('{2,7,7}'), ('{8,8,1.25,null}'), ('{0.01,1000000}')) w(weights)
  union all
  select round((g * 7919 % 100003)::numeric / 7, 2), array(select (g * k * 31 % 17)::numeric / 4 from generate_series(1, 1 + g % 9) k) from generate_series(1, 400) g;
select is_empty($$select s.*, public.dp_split_amount(amount, weights) as now, pg_temp.old_dp_split_amount(amount, weights) as before from splits s
                   where public.dp_split_amount(amount, weights)::text is distinct from pg_temp.old_dp_split_amount(amount, weights)::text$$, 'SPLIT-1 each split is the same to the last digit: no weight, a weight of nothing and equal weights too');
select is((select count(*)::integer from splits where public.dp_split_amount(amount, weights) is not null and cardinality(weights) > 1) > 300, true, 'SPLIT-2 the cases hold more than 300 real splits');
select is((select array[public.dsr_line_amount(2.005, 3), public.dsr_line_amount(null, 3), public.dsr_line_amount(3, null)]), array[6.02, null, null]::numeric[], 'AMOUNT-1 the amount of a line is rounded to two decimals, and null without a rate');

-- ── the own rates of all people ─────────────────────────────────────────────────────────────────────
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.u('class'), pg_temp.u('org'), 'dqs', 'Made-up class'), (pg_temp.u('class3'), pg_temp.u('other'), 'dqs', 'Made-up class');
-- w1 has no login, w2 has one, w3 is archived with the login of w4, w5 is a vendor's worker
insert into people (id, org_id, kind, code, name, profile_id, archived_at) values
  (pg_temp.u('w1'), pg_temp.u('org'), 'own', 'DQS-1', 'Person 1', null, null), (pg_temp.u('w2'), pg_temp.u('org'), 'own', 'DQS-2', 'Person 2', pg_temp.u('eng'), null),
  (pg_temp.u('w3'), pg_temp.u('org'), 'own', 'DQS-3', 'Person 3', pg_temp.u('eng2'), '2026-09-01'), (pg_temp.u('w4'), pg_temp.u('org'), 'own', 'DQS-4', 'Person 4', pg_temp.u('eng2'), null),
  (pg_temp.u('w5'), pg_temp.u('org'), 'vendor', 'DQS-5', 'Person 5', null, null);
insert into labour_cost_rates (id, org_id, subject_kind, worker_id, person_id, role_key, class_id, basis, amount, overtime_multiplier, effective_from, effective_to, archived_at) values
  (pg_temp.u('r1'), pg_temp.u('org'), 'person', pg_temp.u('w1'), null, null, pg_temp.u('class'), 'hourly', 50000, 1.5, '2026-01-01', '2026-10-06', null),
  (pg_temp.u('r2'), pg_temp.u('org'), 'person', pg_temp.u('w1'), null, null, pg_temp.u('class'), 'monthly', 9000000, 2, '2026-10-07', null, null),
  (pg_temp.u('r3'), pg_temp.u('org'), 'person', pg_temp.u('w3'), null, null, pg_temp.u('class'), 'daily', 300000, 1, '2026-01-01', null, null),
  (pg_temp.u('r4'), pg_temp.u('org'), 'person', null, pg_temp.u('eng2'), null, pg_temp.u('class'), 'daily', 310000, 1, '2026-01-01', null, null),
  (pg_temp.u('r5'), pg_temp.u('org'), 'person', pg_temp.u('w2'), null, null, pg_temp.u('class'), 'daily', 320000, 1, '2026-01-01', null, '2026-02-01'),
  (pg_temp.u('r6'), pg_temp.u('org'), 'person', pg_temp.u('w5'), null, null, pg_temp.u('class'), 'daily', 330000, 1, '2026-01-01', null, null),
  (pg_temp.u('r7'), pg_temp.u('org'), 'role', null, null, 'Engineer', pg_temp.u('class'), 'hourly', 70000, 1.25, '2026-01-01', null, null),
  (pg_temp.u('r8'), pg_temp.u('other'), 'person', null, pg_temp.u('alien'), null, pg_temp.u('class3'), 'hourly', 1, 1, '2026-01-01', null, null);
select results_eq($$select * from public.labour_own_rate_persons(pg_temp.u('org')) order by 1, 2, 3$$, $$select * from pg_temp.old_labour_own_rate_persons(pg_temp.u('org')) order by 1, 2, 3$$,
  'OWN-1 each own rate names the same persons with the same rank: the row, the login, and each other row of the login');
select is((select string_agg(distinct rank::text, ',' order by rank::text) from public.labour_own_rate_persons(pg_temp.u('org'))), '0,1,3,4', 'OWN-2 the cases hold a row, a login, an archived row of a login and a row of a login');

-- ── the lines of named people ───────────────────────────────────────────────────────────────────────
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  (pg_temp.u('o1'), pg_temp.u('org'), pg_temp.u('p1'), 'DQS-O1', 'Order 1', 'Issued', 1, 'exclusive', 0, 'IDR'), (pg_temp.u('o2'), pg_temp.u('org'), pg_temp.u('p2'), 'DQS-O2', 'Order 2', 'Issued', 1, 'exclusive', 0, 'IDR');
insert into attendance_days (org_id, worker_id, work_order_id, project_id, work_date, status, hours, overtime_hours, source, submitted_at, approved_at)
  select pg_temp.u('org'), pg_temp.u('w' || n), pg_temp.u('o' || o), pg_temp.u('p' || o), d::date, 'present', 3 + 2 * o, case when n = 1 then 1.5 end, 'roster_tick', now(), now()
    from generate_series(1, 5) n cross join generate_series(1, 2) o cross join generate_series(timestamp '2026-10-05', '2026-10-09', interval '1 day') d;
insert into timesheets (id, org_id, user_id, week_start_date, status) values (pg_temp.u('t1'), pg_temp.u('org'), pg_temp.u('eng'), '2026-10-05', 'Approved'), (pg_temp.u('t2'), pg_temp.u('org'), pg_temp.u('eng2'), '2026-10-05', 'Submitted');
insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours) values (pg_temp.u('org'), pg_temp.u('t1'), pg_temp.u('p1'), '2026-10-06', 9), (pg_temp.u('org'), pg_temp.u('t1'), pg_temp.u('p2'), '2026-10-06', 2), (pg_temp.u('org'), pg_temp.u('t2'), pg_temp.u('p1'), '2026-10-06', 9);
-- with both projects named the function finds the people from the records, and with people named it takes them from the caller
create temp table asked as select x.n, x.workers, y.sources, z.p_from, z.p_to
  from (values (1, array[pg_temp.u('w1')]), (2, array[pg_temp.u('w2'), pg_temp.u('w3')]), (3, array[pg_temp.u('w1'), pg_temp.u('w2'), pg_temp.u('w3'), pg_temp.u('w4'), pg_temp.u('w5')]), (4, array[pg_temp.u('w5')]), (5, array[pg_temp.u('eng')]), (6, '{}'::uuid[])) x(n, workers)
  cross join (values (null::text[]), (array['attendance_day']), (array['timesheet_entry'])) y(sources)
  cross join (values (null::date, null::date), ('2026-10-06', '2026-10-06'), ('2026-10-07', null)) z(p_from, p_to);
create function pg_temp.lines(p_workers uuid[], p_from date, p_to date, p_sources text[], p_projects uuid[]) returns table (line text) language sql as $$
  select l::text from public.labour_cost_lines(p_projects, p_workers, p_from, p_to, p_sources, pg_temp.u('org')) l $$;
select is_empty($$select a.n, a.sources, a.p_from, l.line from asked a cross join lateral (
      (select line from pg_temp.lines(a.workers, a.p_from, a.p_to, a.sources, null) except all select line from pg_temp.lines(a.workers, a.p_from, a.p_to, a.sources, array[pg_temp.u('p1'), pg_temp.u('p2')]))
      union all (select line from pg_temp.lines(a.workers, a.p_from, a.p_to, a.sources, array[pg_temp.u('p1'), pg_temp.u('p2')]) except all select line from pg_temp.lines(a.workers, a.p_from, a.p_to, a.sources, null))) l$$,
  'LINES-1 named people have the same lines, whether their projects are named or not');
select is((select string_agg(l.source || ' ' || p.code || ' ' || l.n || ' ' || coalesce(l.amount::text, 'no rate'), ', ' order by l.source, p.code) from (
      select x.source, x.worker_id, count(*) as n, sum(x.amount) as amount from public.labour_cost_lines(p_workers => (select workers from asked where n = 3 limit 1), p_lock_org => pg_temp.u('org')) x group by 1, 2) l join people p on p.id = l.worker_id),
  'attendance_day DQS-1 10 5283526.01, attendance_day DQS-2 8 no rate, attendance_day DQS-3 10 2250000.00, attendance_day DQS-4 10 2250000.00, timesheet_entry DQS-2 2 822500.00',
  'LINES-2 two lines a day with overtime past the day length, a timesheet before attendance, and no line of a vendor''s worker');

-- ── the rate of a report line ───────────────────────────────────────────────────────────────────────
insert into work_order_areas (id, org_id, code, name) values (pg_temp.u('a1'), pg_temp.u('org'), 'A1', 'Area 1'), (pg_temp.u('a2'), pg_temp.u('org'), 'A2', 'Area 2');
update work_orders set area_id = pg_temp.u('a1') where id = pg_temp.u('o1');
insert into rate_catalogue_variants (id, org_id, project_id, name, is_default) values (pg_temp.u('v1'), pg_temp.u('org'), pg_temp.u('p1'), 'V1', true), (pg_temp.u('v2'), pg_temp.u('org'), pg_temp.u('p1'), 'V2', false);
insert into rate_catalogue_rates (id, org_id, item_id, variant_id, rate, effective_from) values
  (pg_temp.u('c1'), pg_temp.u('org'), pg_temp.u('item'), pg_temp.u('v1'), 1000, '2026-01-01'), (pg_temp.u('c2'), pg_temp.u('org'), pg_temp.u('item'), pg_temp.u('v1'), 1100, '2026-10-07'), (pg_temp.u('c3'), pg_temp.u('org'), pg_temp.u('item'), pg_temp.u('v2'), 2000, '2026-10-01');
insert into rate_catalogue_stage_weights (org_id, item_id, effective_from, position, stage, weight_pct) values
  (pg_temp.u('org'), pg_temp.u('item'), '2026-01-01', 1, 'Dig', 40), (pg_temp.u('org'), pg_temp.u('item'), '2026-01-01', 2, 'Fill', 60), (pg_temp.u('org'), pg_temp.u('item'), '2026-10-07', 1, 'Dig', 33.33);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, catalogue_item_id, catalogue_variant_id, catalogue_priced_as_of)
  select pg_temp.u('b' || n), pg_temp.u('org'), pg_temp.u('p1'), 'B' || n, d, 'm', 1, r, case when v is not null then pg_temp.u('item') end, pg_temp.u(v), case when v is not null then date '2026-01-01' end
    from (values (1, 'Contract', 500, null), (2, 'No rate', 0, null), (3, 'Catalogue', 7, 'v1'), (4, 'Catalogue, second variant', 7, 'v2'), (5, 'Catalogue, variant without a rate', 7, 'v3')) x(n, d, r, v);
insert into boq_item_area_rates (org_id, project_id, boq_item_id, area_id, rate) values (pg_temp.u('org'), pg_temp.u('p1'), pg_temp.u('b1'), pg_temp.u('a1'), 512.5), (pg_temp.u('org'), pg_temp.u('p1'), pg_temp.u('b2'), pg_temp.u('a1'), 9), (pg_temp.u('org'), pg_temp.u('p1'), pg_temp.u('b3'), pg_temp.u('a1'), 9);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) select pg_temp.u('l' || b || o), pg_temp.u('org'), pg_temp.u('o' || o), pg_temp.u('b' || b), 1 from generate_series(1, 5) b cross join generate_series(1, 2) o;
create temp table rate_cases as select l.id as line, s.stage, v.variant, d.day, a.area
  from (select id from work_order_lines where org_id = pg_temp.u('org') union all select null union all select pg_temp.u('nothing')) l(id)
  cross join (values (null), ('dig'), (' FILL '), ('Paint'), ('')) s(stage) cross join (values (null::uuid), (pg_temp.u('v1')), (pg_temp.u('v2'))) v(variant)
  cross join (values (date '2025-12-31'), ('2026-09-30'), ('2026-10-06'), ('2026-10-07')) d(day) cross join (values (null::uuid), (pg_temp.u('a1')), (pg_temp.u('a2'))) a(area);
select is_empty($$select c.*, n as now, o as before from rate_cases c left join lateral public.dsr_line_rate(c.line, c.stage, c.variant, c.day, c.area) n on true left join lateral pg_temp.old_dsr_line_rate(c.line, c.stage, c.variant, c.day, c.area) o on true
                   where n::text is distinct from o::text$$, 'RATE-1 each line has the same rate, rate id and source, or none');
select is((select string_agg(x.source || ' ' || x.n || ' ' || x.rates, ', ' order by x.source) from (select r.source, count(distinct r.rate) as n, string_agg(distinct trim_scale(r.rate)::text, ' ' order by trim_scale(r.rate)::text) as rates
             from rate_cases c cross join lateral public.dsr_line_rate(c.line, c.stage, c.variant, c.day, c.area) r group by r.source) x),
  'catalogue 9 1000 1100 1200 2000 366.63 400 600 666.6 800, contract 2 500 512.5', 'RATE-2 the cases hold an area rate, two variants, two dates and two stages');

-- ── the rights ──────────────────────────────────────────────────────────────────────────────────────
set local session_replication_role = origin;
create temp table rights (who text, project text, now text, before text, listed boolean);
do $$
declare w text; p text; begin
  foreach w in array array['Admin', 'Finance', 'Executive', 'pm', 'pm2', 'pcm', 'om', 'eng', 'gone', 'alien', 'nobody'] loop
    perform set_config('request.jwt.claims', case when w = 'nobody' then '{}' else jsonb_build_object('sub', pg_temp.u(w), 'role', 'authenticated')::text end, true);
    foreach p in array array['p1', 'p2', 'p3', 'none', null] loop
      insert into rights select w, p, concat_ws(' ', public.dsr_may_see_revenue(pg_temp.u(p)), public.dsr_may_see_daily_revenue(pg_temp.u(p)), public.dp_may_read(pg_temp.u(p))),
        concat_ws(' ', pg_temp.old_dsr_may_see_revenue(pg_temp.u(p)), pg_temp.old_dsr_may_see_daily_revenue(pg_temp.u(p)), pg_temp.old_dp_may_read(pg_temp.u(p))),
        exists (select 1 from public.dp_readable_projects(array[pg_temp.u('p1'), pg_temp.u('p2'), pg_temp.u('p3'), null]) r where r.project_id = pg_temp.u(p));
    end loop;
  end loop;
end $$;
select is_empty('select * from rights where now is distinct from before', 'RIGHT-1 each person has the same three rights on each project, and nobody gets null');
select is((select string_agg(who || ' ' || ps, ', ' order by who collate "C") from (select who, string_agg(project || case now when 't t t' then '' else ' without the other revenue' end, '+' order by project) as ps from rights where now <> 'f f f' group by who) x),
  'Admin p1+p2, Executive p1+p2, Finance p1+p2, alien p3, om p1 without the other revenue+p2 without the other revenue, pcm p1+p2, pm p1, pm2 p2', 'RIGHT-2 who reads which project: a Project Manager the own one, an Operational Manager the daily revenue and the daily profit, nobody another organisation');
select is_empty($$select * from rights where listed is distinct from (split_part(now, ' ', 3) = 't')$$, 'RIGHT-3 the list of readable projects holds a project exactly when its right is true');
select is((select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('labour_own_rate_persons', 'labour_cost_lines', 'dsr_line_rate', 'dp_split_amount', 'dp_may_read', 'dsr_revenue_projects', 'dp_readable_projects')
             and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), null, 'RIGHT-4 no client calls an internal function');
-- ── the cost lines of the Finance report ────────────────────────────────────────────────────────────
-- Order 1 has three claims, and two purchases of which one is paid in another currency, so that its amount is unknown. Order 2 has one claim.
set local session_replication_role = replica;
update organizations set discipline_profit_enabled = true where id = pg_temp.u('org');
insert into expense_claims (id, org_id, claim_number, kind, project_id, work_order_id, claimant_id, title, amount, currency, budget_category, status, paid_on)
  select pg_temp.u('x' || n), pg_temp.u('org'), 'DQS-X' || n, 'claim', pg_temp.u('p' || o), pg_temp.u('o' || o), pg_temp.u('eng'), 'Made-up claim ' || n, a, 'IDR', 'Materials', 'Paid', '2026-10-08'
    from (values (1, 1, 100.10), (2, 1, 200.20), (3, 1, 300.33), (4, 2, 50.00)) x(n, o, a);
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id)
  select pg_temp.u('y' || n), pg_temp.u('org'), 'Made-up purchase ' || n, 'Ordered', 80, pg_temp.u('p1'), 'IDR', 'Materials', pg_temp.u('pm') from generate_series(1, 2) n;
insert into purchase_orders (id, org_id, procurement_id, work_order_id, po_number, currency, amount, status, date)
  select pg_temp.u('z' || n), pg_temp.u('org'), pg_temp.u('y' || n), pg_temp.u('o1'), 'DQS-Z' || n, 'IDR', 80, 'Issued', '2026-10-05' from generate_series(1, 2) n;
insert into payments (id, org_id, procurement_id, status, date, amount, currency) values
  (pg_temp.u('q1'), pg_temp.u('org'), pg_temp.u('y1'), 'Paid', '2026-10-08', 80, 'IDR'), (pg_temp.u('q2'), pg_temp.u('org'), pg_temp.u('y2'), 'Paid', '2026-10-08', 80, 'USD');
set local session_replication_role = origin;
create temp table pack (who text, one jsonb, apart jsonb);
grant all on pack to authenticated;
set local role authenticated;
do $$ declare w text; begin
  foreach w in array array['Admin', 'Finance', 'Executive', 'pm'] loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', md5('dp3308-' || w)::uuid, 'role', 'authenticated')::text, true);
    insert into pack select w, r.one, public.get_projects_plan_actual_sources(array(select (e ->> 'project_id')::uuid from jsonb_array_elements(r.one -> 'earned') e))
      from (select public.management_pack_earned_billed() as one) r;
  end loop;
end $$;
reset role;
create temp view pack_lines as
  select p.who, s.side, x.key as project, l.value as line,
         (select jsonb_object_agg(k.key, k.value) from jsonb_each(l.value) k where k.key in ('source', 'work_order_id', 'discipline_id', 'currency', 'reason', 'quantity_unit', 'labour_class_id', 'before_start')) as shared
    from pack p cross join lateral (values ('one', p.one -> 'sources'), ('apart', p.apart)) s(side, sources)
   cross join lateral jsonb_each(s.sources) x cross join lateral jsonb_array_elements(x.value #> '{money,data}') l;
select is((select string_agg(x.who || ' ' || x.side || ' ' || x.n || ' of ' || x.kinds, ', ' order by x.who, x.side) from (
             select who, side, count(*) as n, count(distinct (project, shared)) as kinds from pack_lines group by who, side) x),
  'Admin apart 12 of 8, Admin one 8 of 8, Executive apart 12 of 8, Executive one 8 of 8, Finance apart 12 of 8, Finance one 8 of 8, pm apart 10 of 6, pm one 6 of 6',
  'PACK-1 the report has one cost line for each source, work order, discipline, currency and reason, not one for each record');
select is((select string_agg((line ->> 'source') || ' ' || coalesce(line ->> 'amount', 'unknown'), ', ' order by line ->> 'source', line ->> 'amount') from pack_lines
            where who = 'Finance' and side = 'one' and line ->> 'work_order_id' = pg_temp.u('o1')::text and line ->> 'reason' = 'counted'),
  'expense_claim 600.63, purchase_balance unknown', 'PACK-2 the amounts are added up, and one unknown amount makes the sum unknown');
select is_empty($$with t as (select who, side, project, shared, case when count(line ->> 'amount') = count(*) then sum((line ->> 'amount')::numeric) end as amount, sum((line ->> 'quantity')::numeric) as quantity from pack_lines group by 1, 2, 3, 4)
                  (select who, project, shared, amount, quantity from t where side = 'one' except all select who, project, shared, amount, quantity from t where side = 'apart')
                  union all (select who, project, shared, amount, quantity from t where side = 'apart' except all select who, project, shared, amount, quantity from t where side = 'one')$$,
  'PACK-3 each sum is the sum of the lines of the project page, for each role');
select is_empty($$select who, project, shared from pack_lines group by 1, 2, 3 having count(*) filter (where side = 'apart') = 1 and count(distinct line) > 1$$, 'PACK-4 a line that stands alone keeps its record, date and reference');
select is_empty($$select p.who, a.key from pack p cross join lateral jsonb_each(p.apart) a
                   where (a.value #- '{money,data}') is distinct from (p.one #> array['sources', a.key] #- '{money,data}')$$, 'PACK-5 every other source is the same answer');
select * from finish();
rollback;
