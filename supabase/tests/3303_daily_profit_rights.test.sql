-- 3303_daily_profit_rights.test.sql — daily profit: every right, every read and every write, asked as each role on the real cost functions.
-- Migrations under test: 3270 to 3299. The rights of each function by role are in 3270, 3275 and 3292. This file holds the rules that go across them:
-- the history rows, the closed list of functions, a login that is over, ids of another organisation, and pay (INV-4) by the comparison of whole answers.
-- A comparison reads every answer as five readers without the pay right, changes one fact about one person, reads again and lists each place that moved.
-- Every name and amount is made up.
-- MUTATION NOTES (break the named rule in its migration; the named assertion must go red; restore):
--   3270 the grants of the two history tables ......... 'history rows: no role of the API'
--   3295 dp_day_json, 3296 mut:dpr_records_pay ........ 'INV-4 a higher rate moves totals only'
--   3296 mut:dpr_machine_order ........................ 'INV-4 two unused machines that exchange their cost'
--   3295 mut:dpr_file_pay, 3296 mut:dpr_changes_mask .. 'INV-4 the amount of unused capacity and the profits of a change stay out'
--   any client function without its first two lines .... 'a login that is over'
--   any read of an id without org_id .................. 'INV-2 an id of another organisation'
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;
select plan(41);

-- ── two organisations, five people, two machines, two projects ──────────────────────────────────────
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('dp3303-' || k)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.u('org'), 'DPR Org', 'IDR', 'Asia/Jakarta', true), (pg_temp.u('other'), 'DPR Other', 'IDR', 'Asia/Jakarta', true);
create temp table who (n integer primary key, k text unique, org text, role text, job text, status text default 'active', banned_until timestamptz);
insert into who (n, k, org, role, job, status, banned_until) values
  (1, 'Admin', 'org', 'Admin', null, 'active', null), (2, 'Finance', 'org', 'Finance', null, 'active', null), (3, 'Executive', 'org', 'Executive', null, 'active', null),
  (4, 'own PM', 'org', 'Project Manager', null, 'active', null), (5, 'other PM', 'org', 'Project Manager', null, 'active', null),
  (6, 'PCM', 'org', 'Project Manager', 'project_control_manager', 'active', null), (7, 'OM', 'org', 'Project Manager', 'operational_manager', 'active', null),
  (8, 'HR Officer', 'org', 'Engineer', 'hr_officer', 'active', null), (9, 'Engineer', 'org', 'Engineer', null, 'active', null),
  (10, 'Equipment Manager', 'org', 'Project Manager', 'equipment_manager', 'active', null), (11, 'Equipment Officer', 'org', 'Engineer', 'equipment_officer', 'active', null),
  (12, 'Field', 'org', 'Engineer', 'field_user', 'active', null), (13, 'switched off', 'org', 'Admin', null, 'disabled', null), (14, 'ended', 'org', 'Admin', null, 'active', '2999-01-01'),
  (15, 'Other Admin', 'other', 'Admin', null, 'active', null);
insert into auth.users (id, email, banned_until) select pg_temp.u(k), 'dp3303-' || n || '@example.com', banned_until from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) select pg_temp.u(k), pg_temp.u(org), k, 'dp3303-' || n || '@example.com', role::user_role, status::profile_status, job from who;
insert into projects (id, org_id, pmo_project_number, name, code, status, currency, project_manager_id) values
  (pg_temp.u('south'), pg_temp.u('org'), 'DPR-1', 'Warehouse South', 'DPR-1', 'Ongoing Project', 'IDR', pg_temp.u('own PM')), (pg_temp.u('road'), pg_temp.u('org'), 'DPR-2', 'Harbour Road', 'DPR-2', 'Ongoing Project', 'IDR', pg_temp.u('other PM')),
  (pg_temp.u('far'), pg_temp.u('other'), 'DPR-9', 'Far Site', 'DPR-9', 'Ongoing Project', 'IDR', null);
insert into people (id, org_id, kind, code, name) select pg_temp.u(k), pg_temp.u(case k when 'farid' then 'other' else 'org' end), 'own', 'DPR-' || k, 'Made-up ' || k from unnest(array['ayu', 'budi', 'citra', 'dedi', 'eko', 'farid']) k;
insert into labour_cost_classes (id, org_id, code, name) values (pg_temp.u('class'), pg_temp.u('org'), 'dpr', 'One');
insert into labour_cost_rates (org_id, subject_kind, worker_id, class_id, basis, amount, effective_from) select pg_temp.u('org'), 'person', pg_temp.u(k), pg_temp.u('class'), b, a, '2026-01-01'
  from (values ('ayu', 'monthly', 11000000), ('budi', 'daily', 240000), ('citra', 'monthly', 8800000), ('eko', 'monthly', 5500000)) v(k, b, a);
insert into people_home_projects (org_id, worker_id, project_id, starts_on) select pg_temp.u('org'), pg_temp.u(k), pg_temp.u(p), '2026-01-01' from (values ('ayu', 'south'), ('dedi', 'south'), ('citra', 'road')) v(k, p);
insert into equipment_assets (id, org_id, code, name, ownership) values (pg_temp.u('crane'), pg_temp.u('org'), 'DPR-M1', 'Crane', 'owned'), (pg_temp.u('loader'), pg_temp.u('org'), 'DPR-M2', 'Loader', 'owned'), (pg_temp.u('farm'), pg_temp.u('other'), 'DPR-M9', 'Far machine', 'owned');
insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) select pg_temp.u('org'), pg_temp.u(k), pg_temp.u('south'), '2026-01-01' from unnest(array['crane', 'loader']) k;
insert into equipment_monthly_costs (id, org_id, asset_id, starts_on, amount, currency) values (pg_temp.u('cost-crane'), pg_temp.u('org'), pg_temp.u('crane'), '2026-01-01', 22000000, 'IDR'), (pg_temp.u('cost-loader'), pg_temp.u('org'), pg_temp.u('loader'), '2026-01-01', 33000000, 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) select pg_temp.u('wo-' || p), pg_temp.u('org'), pg_temp.u(p), 'DPR-WO-' || p, 'Work', 'Issued', 1000, 'exclusive', 0, 'IDR' from unnest(array['south', 'road']) p;
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) select pg_temp.u('boq-' || p), pg_temp.u('org'), pg_temp.u(p), 'D1', 'Weld pipe', 'm', 1000, 10000 from unnest(array['south', 'road']) p;
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) select pg_temp.u('line-' || p), pg_temp.u('org'), pg_temp.u('wo-' || p), pg_temp.u('boq-' || p), 1000 from unnest(array['south', 'road']) p;
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, validated_by, validated_at, submitted_at)
  select pg_temp.u('report-' || p || d), pg_temp.u('org'), pg_temp.u(p), pg_temp.u('wo-' || p), d, 'validated', pg_temp.u('Engineer'), pg_temp.u('Finance'), now(), now() from unnest(array['south', 'road']) p, unnest(array['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08']::date[]) d;
insert into dsr_progress_lines (org_id, report_id, position, work_order_id, work_order_line_id, quantity, unit, frozen_amount)
  select pg_temp.u('org'), pg_temp.u('report-' || p || d), 1, pg_temp.u('wo-' || p), pg_temp.u('line-' || p), 300, 'm', 3000000 from unnest(array['south', 'road']) p, unnest(array['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08']::date[]) d;
insert into attendance_days (id, org_id, worker_id, work_order_id, project_id, work_date, status, hours, source, submitted_at, approved_at, approved_by)
  select pg_temp.u('att-' || w || p || d), pg_temp.u('org'), pg_temp.u(w), pg_temp.u('wo-' || p), pg_temp.u(p), d::date, 'present', h, 'roster_tick', now(), case when ok then now() end, case when ok then pg_temp.u('Admin') end
    from (values ('ayu', 'south', '2026-10-06', 6, true), ('ayu', 'road', '2026-10-06', 2, true), ('budi', 'south', '2026-10-05', 8, true), ('budi', 'south', '2026-10-07', 8, true), ('budi', 'south', '2026-10-08', 8, false)) v(w, p, d, h, ok);
-- records of the other organisation, and one own record beside each
insert into fuel_prices (id, org_id, starts_on, price_per_litre, currency) values (pg_temp.u('fuel-own'), pg_temp.u('org'), '2026-01-01', 10000, 'IDR'), (pg_temp.u('fuel-far'), pg_temp.u('other'), '2026-01-01', 10000, 'IDR');
insert into equipment_monthly_costs (id, org_id, asset_id, starts_on, amount, currency) values (pg_temp.u('cost-far'), pg_temp.u('other'), pg_temp.u('farm'), '2026-01-01', 7000000, 'IDR');
insert into people_home_projects (id, org_id, worker_id, project_id, starts_on) values (pg_temp.u('home-own'), pg_temp.u('org'), pg_temp.u('budi'), pg_temp.u('road'), '2099-01-01'), (pg_temp.u('home-far'), pg_temp.u('other'), pg_temp.u('farid'), pg_temp.u('far'), '2099-01-01');
insert into equipment_home_projects (id, org_id, asset_id, project_id, starts_on) values (pg_temp.u('mhome-own'), pg_temp.u('org'), pg_temp.u('crane'), pg_temp.u('road'), '2099-01-01'), (pg_temp.u('mhome-far'), pg_temp.u('other'), pg_temp.u('farm'), pg_temp.u('far'), '2099-01-01');
insert into org_non_working_dates (org_id, work_date, label, created_at) values (pg_temp.u('org'), '2099-01-06', 'Made-up day', '2026-01-01T00:00:00Z');
insert into stock_items (id, org_id, code, name, unit_id) values (pg_temp.u('item-far'), pg_temp.u('other'), 'DPR-F9', 'Far diesel', gen_random_uuid());
insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, approved_by_id) values
  (pg_temp.u('buy-own'), pg_temp.u('org'), pg_temp.u('south'), 'Diesel', 'Ordered', 'IDR', pg_temp.u('own PM'), pg_temp.u('Executive')), (pg_temp.u('buy-far'), pg_temp.u('other'), pg_temp.u('far'), 'Far diesel', 'Ordered', 'IDR', pg_temp.u('Other Admin'), pg_temp.u('Other Admin'));
insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, vi_number, amount, currency, tax_treatment, tax_amount) values
  (pg_temp.u('bill-own'), pg_temp.u('org'), pg_temp.u('buy-own'), 'Received', '2026-10-31', 'DPR-VI-1', 100, 'IDR', 'exclusive', 0), (pg_temp.u('bill-far'), pg_temp.u('other'), pg_temp.u('buy-far'), 'Received', '2026-10-31', 'DPR-VI-9', 100, 'IDR', 'exclusive', 0);
insert into dp_bill_covers (id, org_id, invoice_id, group_key, cover_from, cover_to) values (pg_temp.u('cover-own'), pg_temp.u('org'), pg_temp.u('bill-own'), 'fuel', '2026-12-01', '2026-12-31'), (pg_temp.u('cover-far'), pg_temp.u('other'), pg_temp.u('bill-far'), 'fuel', '2026-10-01', '2026-10-31');
set local session_replication_role = origin;


-- ── helpers ─────────────────────────────────────────────────────────────────────────────────────────
-- the answer of one call as one person, or its error code and text
create function pg_temp.call(who text, sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(who), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated'; execute sql into v; execute 'reset role';
  return v;
exception when others then execute 'reset role'; return sqlstate || ' ' || sqlerrm;
end $$;
-- the same call, with its writes taken back
create function pg_temp.undone(who text, sql text) returns text language plpgsql as $$
begin
  raise exception using errcode = 'UNDO1', message = coalesce(nullif(pg_temp.call(who, sql), ''), 'done');
exception when sqlstate 'UNDO1' then return sqlerrm;
end $$;
-- every value of an answer with its path
create function pg_temp.flat(p_path text, j jsonb) returns table (path text, val text) language plpgsql as $$
begin
  if jsonb_typeof(j) = 'object' then return query select f.* from jsonb_each(j) e, pg_temp.flat(p_path || '.' || e.key, e.value) f;
  elsif jsonb_typeof(j) = 'array' then return query select f.* from jsonb_array_elements(j) with ordinality e(v, n), pg_temp.flat(p_path || '[' || e.n || ']', e.v) f;
  else path := p_path; val := j #>> '{}'; return next; end if;
end $$;
-- ── the reads of daily profit ──────────────────────────────────────────────────────────────────────
create temp table reads (k text primary key, sql text);
insert into reads select 'page ' || p, format($q$select public.daily_profit_page('{"project_id":"%s","from":"2026-10-01","to":"2026-10-31"}')$q$, pg_temp.u(p)) from unnest(array['south', 'road']) p
  union all select 'day ' || p || ' ' || d, format($q$select public.daily_profit_day('{"project_id":"%s","date":"2026-10-0%s"}')$q$, pg_temp.u(p), d) from unnest(array['south', 'road']) p, unnest(array[5, 6, 8]) d
  union all select 'file', $q$select public.daily_profit_projects('{"from":"2026-10-01","to":"2026-10-31","days":true}')$q$
  union all select 'projects', $q$select public.daily_profit_projects('{"from":"2026-10-01","to":"2026-10-31"}')$q$
  union all select 'left out', $q$select public.daily_profit_left_out('{"from":"2026-10-01","to":"2026-10-31"}')$q$
  union all select 'setup', 'select public.get_daily_profit_setup()'
  union all select 'homes ' || w, format('select public.get_people_home_projects(%L)', pg_temp.u(w)) from unnest(array['ayu', 'budi']) w
  union all select 'machine homes', format('select public.get_equipment_home_projects(%L)', pg_temp.u('crane'))
  union all select 'machine costs', format('select public.get_equipment_monthly_costs(%L)', pg_temp.u('crane'))
  union all select 'people import', $q$select public.people_home_project_check('[{"index":0,"code":"DPR-ayu","project_code":"DPR-2","starts_on":"2027-02-01"},{"index":1,"code":"DPR-dedi","project_code":"DPR-9","starts_on":"2027-02-01"}]')$q$
  union all select 'machine import', $q$select public.equipment_home_project_check('[{"index":0,"code":"DPR-M1","project_code":"DPR-2","starts_on":"2027-02-01"}]')$q$;
create temp table answers (step text, who text, k text, a text);
create function pg_temp.read_all(p_step text) returns void language sql as $$
  insert into answers select p_step, w.k, r.k, pg_temp.call(w.k, r.sql) from who w cross join reads r where w.k in ('Admin', 'own PM', 'PCM', 'OM', 'HR Officer', 'Engineer') $$;
create temp view places as
  select a.step, a.who, a.k || f.path as place, f.val from answers a, pg_temp.flat('', case when a.a ~ '^[\[{]' then a.a::jsonb else to_jsonb(a.a) end) f;
-- the places that changed between two steps, without row numbers, as 'reader: read.place'
create function pg_temp.moved(p_from text, p_to text, p_who text[]) returns table (who text, place text, now text) language sql as $$
  select distinct coalesce(x.who, y.who), regexp_replace(regexp_replace(regexp_replace(coalesce(x.place, y.place), '\[\d+\]', '[]', 'g'), '^(day \w+) \d', '\1'), '^file\.rows\[\]\.days', 'page file.days'), y.val
    from (select * from pg_temp.places p where p.step = p_from and p.who = any (p_who)) x
    full join (select * from pg_temp.places p where p.step = p_to and p.who = any (p_who)) y on y.who = x.who and y.place = x.place
   where x.val is distinct from y.val $$;
-- the totals that REQ-29 and REQ-30 to REQ-36 show to a reader without the pay right, and a change note without amounts (REQ-27)
create function pg_temp.is_total(p_place text, p_now text) returns boolean language sql immutable as $$
  select p_place ~ '^(page|day) (south|road|file)\.(days\[\]|cells)\.(byGroup\.people_(monthly|day_hour)\.amount|fixed|variable|cost|pendingCost|profit|margin|expectedProfit)$'
      or p_place ~ '^page (south|road)\.summary\.(fixed|variable|profit|margin|averageProfit|noReportCost|lossDays|trend|(best|worst)\.(date|profit))$'
      or p_place ~ '^(projects|file)\.(rows\[\]\.(profit|margin|lossDays|trend)|total\.(profit|margin|lossDays))$'
      or p_place ~ '^day (south|road)\.records\[\]\.amount$'
      or (p_place ~ '^day (south|road)\.changes\[\]\.(id|date|projectId|settledAt|causes\[\]|amountsShown)$' and p_now is distinct from 'true') $$;
create function pg_temp.leaks(p_from text, p_to text, p_also text default '^$') returns text language sql as $$
  select string_agg(distinct m.who || ': ' || m.place || ' = ' || coalesce(m.now, 'gone'), E'\n') from pg_temp.moved(p_from, p_to, array['own PM', 'PCM', 'OM', 'HR Officer', 'Engineer']) m
   where (not pg_temp.is_total(m.place, m.now) and m.place !~ p_also) or (m.who in ('HR Officer', 'Engineer') and m.place !~ p_also) $$;

-- ── the tables and the history rows ─────────────────────────────────────────────────────────────────
create temp table tables_of (t text primary key);
insert into tables_of select unnest(array['equipment_monthly_costs', 'people_home_projects', 'equipment_home_projects', 'daily_profit_settings', 'fuel_prices', 'daily_cost_groups', 'daily_profit_seals', 'daily_profit_changes', 'dp_bill_covers']);
select is((select string_agg(t, ', ') from tables_of join pg_class c on c.oid = ('public.' || t)::regclass where not (c.relrowsecurity and c.relforcerowsecurity)), null, 'INV-2 every table forces row security');
select is((select string_agg(distinct g.table_name || ' ' || g.grantee || ' ' || g.privilege_type, ', ') from information_schema.column_privileges g join tables_of on t = g.table_name
            where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated', 'PUBLIC')), null, 'INV-2 no client role holds a right on a table or on one column of it');
select is((select string_agg(distinct c.relname, ', ') from pg_depend d join pg_rewrite r on r.oid = d.objid join pg_class c on c.oid = r.ev_class
             join tables_of on d.refobjid = ('public.' || t)::regclass where d.classid = 'pg_rewrite'::regclass), null, 'INV-2 no view shows a table');
select is((select string_agg(pt.tablename, ', ') from pg_publication_tables pt join tables_of on t = pt.tablename where pt.schemaname = 'public'), null, 'INV-2 no table is published to live listeners');
select is((select string_agg(r || ' ' || t || ' ' || p, ', ') from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['daily_profit_changes', 'daily_profit_seals']) t,
            unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'TRIGGER']) p where has_table_privilege(r, 'public.' || t, p)), null, 'history rows: no role of the API writes, changes or removes one');
select is((select string_agg(distinct p.proname, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~* '(insert\s+into|update|delete\s+from|truncate|merge\s+into)\s+(public\.)?daily_profit_(changes|seals)'),
  'daily_profit_settle', 'history rows: only the nightly record writes them');
select is((select string_agg(distinct p.proname, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~* '(update|delete\s+from|truncate)\s+(public\.)?daily_profit_changes'), null,
  'REQ-27 history rows: no function changes or removes a recorded change');

-- ── the closed list of functions ────────────────────────────────────────────────────────────────────
-- each client function with arguments that an Admin may use
create temp table calls (fn text primary key, sql text);
insert into calls
  select v.fn, 'select ' || v.fn || case when v.args = '' then '()' else '(' || v.args || ')' end from (values
    ('daily_profit_page', format('%L', jsonb_build_object('project_id', pg_temp.u('south'), 'from', '2026-10-01', 'to', '2026-10-31'))), ('daily_profit_projects', $q$'{"from":"2026-10-01","to":"2026-10-31"}'$q$),
    ('daily_profit_day', format('%L', jsonb_build_object('project_id', pg_temp.u('south'), 'date', '2026-10-05'))),
    ('daily_profit_left_out', $q$'{"from":"2026-10-01","to":"2026-10-31"}'$q$), ('get_daily_profit_setup', ''),
    ('get_people_home_projects', format('%L', pg_temp.u('ayu'))), ('get_equipment_home_projects', format('%L', pg_temp.u('crane'))), ('get_equipment_monthly_costs', format('%L', pg_temp.u('crane'))), ('get_dp_bill_covers', format('%L', pg_temp.u('buy-own'))),
    ('save_equipment_monthly_cost', format('%L', jsonb_build_object('asset_id', pg_temp.u('crane'), 'starts_on', '2026-10-01', 'amount', 5, 'currency', 'IDR'))), ('end_equipment_monthly_cost', format('%L, %L', pg_temp.u('cost-crane'), '2026-12-31')),
    ('save_people_home_project', format('%L', jsonb_build_object('worker_id', pg_temp.u('budi'), 'project_id', pg_temp.u('road'), 'starts_on', '2099-02-01'))), ('save_equipment_home_project', format('%L', jsonb_build_object('asset_id', pg_temp.u('crane'), 'project_id', pg_temp.u('road'), 'starts_on', '2099-02-01'))),
    ('cancel_people_home_project', format('%L', pg_temp.u('home-own'))), ('cancel_equipment_home_project', format('%L', pg_temp.u('mhome-own'))),
    ('save_fuel_price', $q$'{"starts_on":"2026-10-01","price_per_litre":5,"currency":"IDR"}'$q$), ('archive_fuel_price', format('%L', pg_temp.u('fuel-own'))), ('save_daily_profit_settings', $q$'{"fuel_method":"stock"}'$q$),
    ('save_daily_cost_group', $q$'{"group_key":"fuel","name":null,"mark":"variable"}'$q$), ('save_dp_bill_cover', format('%L', jsonb_build_object('invoice_id', pg_temp.u('bill-own'), 'group_key', 'fuel', 'cover_from', '2026-10-01', 'cover_to', '2026-10-31'))),
    ('remove_dp_bill_cover', format('%L', pg_temp.u('cover-own'))), ('set_work_weekdays', $q$'{1,2,3,4,5}'$q$), ('people_home_project_check', $q$'[]'$q$), ('people_home_project_apply', $q$'[]'$q$),
    ('equipment_home_project_check', $q$'[]'$q$), ('equipment_home_project_apply', $q$'[]'$q$), ('non_working_date_add', $q$'2099-01-05', 'Made-up day'$q$), ('non_working_date_remove', $q$'2099-01-06'$q$),
    ('non_working_date_relabel', $q$'2099-01-06', 'Made-up day', '2026-01-01T00:00:00Z', 'Other day'$q$), ('non_working_date_remove_if_unchanged', $q$'2099-01-06', 'Made-up day', '2026-01-01T00:00:00Z'$q$)) v(fn, args);
-- a function belongs to daily profit when its name says so or when it names a table or an internal function of daily profit
create temp view epic as select p.oid, p.proname, p.prosecdef, p.proconfig, p.prosrc from pg_proc p
  where p.pronamespace = 'public'::regnamespace and (p.proname ~ '^(daily_profit|dp)_' or p.proname in (select fn from calls)
    or regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ ('\m(' || (select string_agg(t, '|') from tables_of) || '|daily_profit_\w+|dp_[a-z_]+\s*\()'));
select is((select string_agg(distinct e.proname, ', ' order by e.proname) from epic e where has_function_privilege('authenticated', e.oid, 'execute') and e.proname not in (select fn from calls)), null,
  'INV-4 a signed-in person calls the listed functions and no helper behind them');
select is((select string_agg(fn, ', ') from calls where not exists (select 1 from epic e where e.proname = fn and has_function_privilege('authenticated', e.oid, 'execute'))), null, 'every listed function is there for a signed-in person');
select is((select string_agg(e.proname, ', ') from epic e where has_function_privilege('anon', e.oid, 'execute')), null, 'a caller without a session calls no function');
select is((select string_agg(e.proname, ', ') from epic e where e.prosecdef and not coalesce(array_to_string(e.proconfig, ';') ~ 'search_path=public, pg_temp', false)), null, 'every function with the rights of its owner has a fixed search path');
-- One form of a dynamic statement is allowed: one constant text whose values are all parameters. It builds nothing, and the connection keeps no plan of it (3281).
create function pg_temp.builds_sql(src text) returns boolean language sql immutable as $f$
  select regexp_replace(regexp_replace(src, '\mreturn query execute \$q\$([^$]|\$[0-9])*\$q\$ using [a-z_]+(, [a-z_]+)*;', '', 'g'), '--[^\n]*|''[^'']*''', '', 'g') ~* '\mexecute\M'
$f$;
select is((select string_agg(e.proname, ', ') from epic e where (e.proname in (select fn from calls) or e.proname ~ '^(dp|daily_profit)_') and pg_temp.builds_sql(e.prosrc)), null, 'no function builds SQL from a text');
select is((select string_agg(x.src, E'\n') from (values
    ($x$return query execute $q$select 1 where $q$ || p_text || $q$ = 1$q$ using p_org;$x$), ($x$return query execute $q$select 1$q$ || p_text using p_org;$x$), ($x$return query execute p_text using p_org;$x$),
    ($x$return query execute format($q$select %s$q$, p_text) using p_org;$x$), ($x$return query execute $q$select $1$q$ using p_org; execute p_text;$x$)) x(src) where not pg_temp.builds_sql(x.src)), null,
  'a text that is joined, formatted or handed over as a value counts as SQL built from a text');

-- ── a login that is over ────────────────────────────────────────────────────────────────────────────
select is((select string_agg(w.k || ' ' || c.fn || ': ' || left(coalesce(x.a, 'null'), 60), E'\n') from who w cross join calls c cross join lateral (select pg_temp.call(w.k, c.sql) a) x
            where w.k in ('switched off', 'ended', 'Field') and x.a is distinct from '' and x.a !~ '^42501 '), null, 'a login that is over, switched off or of the field app is refused by every function');
select is((select string_agg(c.fn || ': ' || x.a, E'\n') from calls c cross join lateral (select pg_temp.undone('Admin', c.sql) a) x where x.a ~ '^[0-9A-Z]{5} '), null, 'the same calls pass the right of an active Admin');
select is((select string_agg(c.fn || ': ' || left(coalesce(pg_temp.call('nobody at all', c.sql), 'null'), 60), E'\n') from calls c where coalesce(pg_temp.call('nobody at all', c.sql), 'null') !~ '^42501 '), null,
  'a session without a profile is refused by every function');

-- ── another organisation ────────────────────────────────────────────────────────────────────────────
create temp table ids (what text primary key, sql text, far text);
insert into ids values
  ('page', $q$select daily_profit_page('{"project_id":"%s","from":"2026-10-01","to":"2026-10-31"}')$q$, 'far'), ('day', $q$select daily_profit_day('{"project_id":"%s","date":"2026-10-05"}')$q$, 'far'),
  ('homes of a person', $q$select get_people_home_projects('%s')$q$, 'farid'),
  ('homes of a machine', $q$select get_equipment_home_projects('%s')$q$, 'farm'), ('costs of a machine', $q$select get_equipment_monthly_costs('%s')$q$, 'farm'), ('covers of a bill', $q$select get_dp_bill_covers('%s')$q$, 'buy-far'),
  ('save a cost', $q$select save_equipment_monthly_cost('{"asset_id":"%s","starts_on":"2026-10-01","amount":5,"currency":"IDR"}')$q$, 'farm'), ('end a cost', $q$select end_equipment_monthly_cost('%s', '2026-12-31')$q$, 'cost-far'),
  ('home of a person', $q$select save_people_home_project('{"worker_id":"%s","project_id":null,"starts_on":"2099-02-01"}')$q$, 'farid'), ('project of a person', format($q$select save_people_home_project('{"worker_id":"%s","project_id":"%%s","starts_on":"2099-02-01"}')$q$, pg_temp.u('budi')), 'far'),
  ('home of a machine', $q$select save_equipment_home_project('{"asset_id":"%s","project_id":null,"starts_on":"2099-02-01"}')$q$, 'farm'), ('project of a machine', format($q$select save_equipment_home_project('{"asset_id":"%s","project_id":"%%s","starts_on":"2099-02-01"}')$q$, pg_temp.u('crane')), 'far'),
  ('cancel a home of a person', $q$select cancel_people_home_project('%s')$q$, 'home-far'), ('cancel a home of a machine', $q$select cancel_equipment_home_project('%s')$q$, 'mhome-far'), ('archive a fuel price', $q$select archive_fuel_price('%s')$q$, 'fuel-far'),
  ('fuel item', $q$select save_daily_profit_settings('{"fuel_item_ids":["%s"]}')$q$, 'item-far'), ('cover of a bill', $q$select save_dp_bill_cover('{"invoice_id":"%s","group_key":"fuel","cover_from":"2026-10-01","cover_to":"2026-10-31"}')$q$, 'bill-far'),
  ('machine of a cover', format($q$select save_dp_bill_cover('{"invoice_id":"%s","group_key":"machines_monthly","asset_id":"%%s","cover_from":"2026-10-01","cover_to":"2026-10-31"}')$q$, pg_temp.u('bill-own')), 'farm'), ('remove a cover', $q$select remove_dp_bill_cover('%s')$q$, 'cover-far');
create temp table met as select i.what, w.k as who, pg_temp.call(w.k, format(i.sql, pg_temp.u(i.far))) as far, pg_temp.call(w.k, format(i.sql, pg_temp.u('no such record'))) as none
  from ids i cross join who w where w.k in ('Admin', 'Finance', 'own PM', 'HR Officer', 'Engineer');
select is((select string_agg(what || ' ' || who || ': ' || coalesce(far, 'null') || ' / ' || coalesce(none, 'null'), E'\n') from met where far is distinct from none), null, 'INV-2 an id of another organisation is answered like an id that does not exist');
select is((select string_agg(what || ': ' || coalesce(far, 'null'), E'\n') from met where who = 'Admin' and coalesce(far, 'null') !~ '^(P0002 DP_NOT_FOUND|42501 DP_ROLE|\[\]$)'), null, 'INV-2 such an id reads nothing and writes nothing');
select is(pg_temp.call('own PM', format($q$select daily_profit_page('{"project_id":"%s","from":"2026-10-01","to":"2026-10-31"}')$q$, pg_temp.u('road'))),
  (select far from met where what = 'page' and who = 'own PM'), 'REQ-28 a project of another manager is answered like a project that does not exist');
select is((select string_agg(r.k, ', ') from reads r where r.sql like $q$%('{%$q$ and pg_temp.call('Admin', r.sql) is distinct from pg_temp.call('Admin', replace(r.sql, $q$('{$q$, $q$('{"org_id":"$q$ || pg_temp.u('other') || $q$",$q$))), null,
  'INV-2 the organisation comes from the login, and one in the arguments of a read changes nothing');
create temp table wrote as select pg_temp.call('Finance', format($q$select save_fuel_price('{"org_id":"%s","starts_on":"2026-11-01","price_per_litre":5,"currency":"IDR"}') ->> 'id'$q$, pg_temp.u('other'))) as id;
select is((select f.org_id from fuel_prices f, wrote where f.id::text = wrote.id), pg_temp.u('org'), 'INV-2 a write goes to the organisation of the login');

-- ── bounds ──────────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(distinct left(pg_temp.call('Admin', format(q, pg_temp.u('south'))), 15), ', ') from unnest(array[$q$select daily_profit_page('{"project_id":"%s","from":"2025-01-01","to":"2026-01-02"}')$q$,
    $q$select daily_profit_projects('{"x":"%s","from":"2025-01-01","to":"2026-01-02"}')$q$, $q$select daily_profit_left_out('{"x":"%s","from":"2025-01-01","to":"2026-01-02"}')$q$]) q),
  '22023 DP_PERIOD', 'REQ-31 no read takes more than 366 days');
select is((select string_agg(distinct left(pg_temp.call('Admin', format('select %s((select jsonb_agg(jsonb_build_object(''index'', i)) from generate_series(1, 501) i))', f)), 6), ', ')
            from unnest(array['people_home_project_check', 'people_home_project_apply', 'equipment_home_project_check', 'equipment_home_project_apply']) f), '22023 ', 'REQ-09 no import call takes more than 500 rows');
select is(pg_temp.call('Admin', format($q$select daily_profit_page(jsonb_build_object('project_id', '%s', 'from', '2026-10-01''; select pg_sleep(0) --', 'to', '2026-10-31'))$q$, pg_temp.u('south'))) like '23514 DP_BAD_DATE%', true, 'REQ-31 a text that is no date is refused and never run');

-- ── pay: one fact about one person changes, and whole answers are compared (INV-4, REQ-29) ──────────
do $$ begin perform daily_profit_settle(pg_temp.u('org'), '2026-10-01', '2026-10-31'); end $$;
select pg_temp.read_all('start');
select is((select string_agg(distinct p.who || ' ' || p.place, ', ') from pg_temp.places p where p.who in ('own PM', 'PCM', 'OM', 'Engineer') and p.place !~ '^homes' and (p.val ~ 'Made-up' or p.val in (select pg_temp.u(x)::text from unnest(array['ayu', 'budi', 'citra', 'dedi', 'eko']) x))), null,
  'INV-4 no daily answer without the pay right names a person');
select is((select string_agg(distinct a.who || ' ' || a.k, ', ') from answers a where a.who = 'HR Officer' and a.a ~ '\d{4,}\.\d\d'), null, 'INV-4 the HR Officer, who sets home projects, gets no amount at all');
select is((select string_agg(distinct p.who || ' ' || p.place, ', ') from pg_temp.places p where p.who in ('own PM', 'PCM', 'OM') and p.place ~ '\.(unused|oldProfit|newProfit)$' and p.place !~ 'records' and p.val is not null), null,
  'INV-4 the amount of unused capacity and the profits of a change stay out');
update labour_cost_rates set amount = amount * 2 where worker_id = pg_temp.u('ayu');
do $$ begin perform daily_profit_settle(pg_temp.u('org'), '2026-10-01', '2026-10-31'); end $$;
select pg_temp.read_all('rate');
select is(pg_temp.leaks('start', 'rate'), null, 'INV-4 a higher rate moves totals only, and nothing for the HR Officer and the Engineer');
select ok(exists (select 1 from pg_temp.moved('start', 'rate', array['Admin']) m where m.place ~ 'byGroup\.people_monthly\.unused$') and exists (select 1 from pg_temp.moved('start', 'rate', array['own PM']) m where m.place = 'page south.summary.profit')
  and exists (select 1 from pg_temp.moved('start', 'rate', array['Admin']) m where m.place = 'day south.changes[].newProfit'), 'the comparison sees the same change in the answer of a reader with the pay right, and in the total of the others');
update labour_cost_rates set basis = 'hourly', amount = 50000 where worker_id = pg_temp.u('ayu');
select pg_temp.read_all('basis');
select is(pg_temp.leaks('rate', 'basis', '^(page|day) (south|road|file)\.((days\[\]|cells)\.byGroup\.people_(monthly|day_hour)\.(peopleCount|unusedPeople)|records\[\]\.(foreign|groupKey|isEstimate|kind|label|missing|unused|countedWithPurchase))$'), null,
  'INV-4 another pay basis moves totals and the count of people of each group only');
delete from labour_cost_rates where worker_id = pg_temp.u('ayu');
select pg_temp.read_all('none');
select is(pg_temp.leaks('basis', 'none', '^(page|day) (south|road|file)\.((days\[\]|cells)\.(counted|costIncomplete|byGroup\.people_(monthly|day_hour)\.(peopleCount|unusedPeople|missingCount))|records\[\]\.(foreign|groupKey|isEstimate|kind|label|missing|unused|countedWithPurchase)|summary\..*)$|^(projects|file)\.rows\[\]\.costIncompleteDays$'), null,
  'REQ-11, REQ-40 a missing rate marks the group and never the person: the left-out list and the import stay equal');
update people_home_projects set project_id = pg_temp.u('south') where worker_id = pg_temp.u('citra');
select pg_temp.read_all('home');
select is(pg_temp.leaks('none', 'home', '^(page|day) (south|road|file)\.((days\[\]|cells)\.(counted|costIncomplete|byGroup\.people_(monthly|day_hour)\.(peopleCount|unusedPeople|missingCount))|records\[\]\.(foreign|groupKey|isEstimate|kind|label|missing|unused|countedWithPurchase)|summary\..*)$|^(projects|file)\.(rows\[\]|total)\.\w+$'), null,
  'INV-4 another home project moves totals and counts of the two projects only');
update attendance_days set hours = 3 where id = pg_temp.u('att-ayusouth2026-10-06');
update attendance_days set hours = 5 where id = pg_temp.u('att-budisouth2026-10-05');
select pg_temp.read_all('hours');
select is(pg_temp.leaks('home', 'hours'), null, 'INV-4 other hours move totals only');
update attendance_days set approved_at = now(), approved_by = pg_temp.u('Admin') where id = pg_temp.u('att-budisouth2026-10-08');
select pg_temp.read_all('attendance');
select is(pg_temp.leaks('hours', 'attendance', '^(page|day) (south|road|file)\.((days\[\]|cells)\.(state|counted|costIncomplete|byGroup\.people_(monthly|day_hour)\.(peopleCount|unusedPeople|missingCount))|records\[\]\.(foreign|groupKey|isEstimate|kind|label|missing|unused|countedWithPurchase)|summary\..*)$|^(projects|file)\.(rows\[\]|total)\.\w+$|^left out\.people\[\]\.records$'), null,
  'INV-4 an approved attendance moves totals, counts and the state of the day only');
-- two machines stand still on one project and exchange their monthly cost: every total stays equal, so nothing may move
update equipment_monthly_costs set amount = 55000000 - amount where org_id = pg_temp.u('org');
select pg_temp.read_all('machines');
select is(pg_temp.leaks('attendance', 'machines', '^machine costs'), null, 'INV-4 two unused machines that exchange their cost change nothing for a reader without the pay right, also not the order');

-- ── the nightly record ──────────────────────────────────────────────────────────────────────────────
select is((select string_agg(j.username || ' ' || j.command, ', ') from cron.job j where j.command ~ 'daily_profit'), $$postgres set statement_timeout = '1h'; select public.daily_profit_settle_all()$$, 'REQ-27 the nightly record runs as one job of the database, without an argument');
select is((select string_agg(distinct r || ' ' || p.proname, ', ') from unnest(array['anon', 'authenticated']) r, pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'daily\_profit\_settle%' and has_function_privilege(r, p.oid, 'execute')), null, 'REQ-27 no client role starts the nightly record');
select is((select string_agg(distinct left(pg_temp.call(w.k, q), 6), ', ') from who w, unnest(array['select public.daily_profit_settle_all()', format($q$select public.daily_profit_settle('%s', '2026-10-01', '2026-10-31')$q$, pg_temp.u('other'))]) q), '42501 ', 'INV-2 nobody starts it for an own or another organisation');
select ok(not has_schema_privilege('authenticated', 'cron', 'usage') and not has_schema_privilege('anon', 'cron', 'usage'), 'REQ-27 no client role sets a job');
select is((select string_agg(pg_get_function_identity_arguments(p.oid), ' | ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'daily\_profit\_settle%'), 'p_org uuid, p_from date, p_to date | ', 'REQ-27 the nightly record takes days and no figure');
select is((select string_agg(distinct s.org_id::text, ', ') from daily_profit_seals s where s.org_id in (pg_temp.u('org'), pg_temp.u('other'))), pg_temp.u('org')::text, 'INV-2 a run for one organisation records that organisation only');

select * from finish();
rollback;
