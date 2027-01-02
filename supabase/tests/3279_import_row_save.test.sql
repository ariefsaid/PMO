-- 3279_import_row_save.test.sql — one import row saves the person or the machine and its home project together (REQ-09, migration 3279).
-- Each row is called as the signed-in role. A refusal of either half leaves no half, and the function gives no right that the two
-- separate saves do not give.
-- MUTATION NOTES (break the rule in the migration; the named assertion must go red; restore):
--   mut:dp_import_row_people ..... 'REQ-09 a refused home project adds no person'
--   mut:dp_import_row_machine .... 'REQ-09 a refused home project adds no machine'
begin;
create extension if not exists pgtap;
select plan(40);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('32790000-0000-0000-0000-00000000000a', 'DPI Org', 'IDR', 'Asia/Jakarta', true), ('32790000-0000-0000-0000-00000000000b', 'DPI Other', 'IDR', 'Asia/Jakarta', true);
create temp table who (k text primary key, label text, role text, job text, org text, status text);
insert into who values ('a1', 'Admin', 'Admin', null, 'a', 'active'), ('a2', 'Finance', 'Finance', null, 'a', 'active'), ('a3', 'Executive', 'Executive', null, 'a', 'active'),
  ('a4', 'PM', 'Project Manager', null, 'a', 'active'), ('a8', 'HR Officer', 'Engineer', 'hr_officer', 'a', 'active'), ('a9', 'Engineer', 'Engineer', null, 'a', 'active'),
  ('b1', 'Equipment Manager', 'Project Manager', 'equipment_manager', 'a', 'active'), ('b2', 'Equipment Officer', 'Engineer', 'equipment_officer', 'a', 'active'),
  ('b4', 'Field', 'Engineer', 'field_user', 'a', 'active'), ('b5', 'Left Admin', 'Admin', null, 'a', 'disabled'), ('c1', 'Other Admin', 'Admin', null, 'b', 'active');
insert into auth.users (id, email) select ('32790000-0000-0000-0000-0000000000' || k)::uuid, 'dpi-' || k || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select ('32790000-0000-0000-0000-0000000000' || k)::uuid, ('32790000-0000-0000-0000-00000000000' || org)::uuid, label, 'dpi-' || k || '@example.com', role::user_role, status::profile_status, job from who;
insert into projects (id, org_id, code, name, status, currency) values
  ('32790000-0000-0000-0000-000000000c01', '32790000-0000-0000-0000-00000000000a', 'DPI-1', 'Warehouse South', 'Ongoing Project', 'IDR'),
  ('32790000-0000-0000-0000-000000000c02', '32790000-0000-0000-0000-00000000000a', 'DPI-2', 'Harbour Road', 'Ongoing Project', 'IDR'),
  ('32790000-0000-0000-0000-000000000c04', '32790000-0000-0000-0000-00000000000a', 'DPI-4', 'Lost Bridge', 'Loss Tender', 'IDR'),
  ('32790000-0000-0000-0000-000000000c09', '32790000-0000-0000-0000-00000000000b', 'DPI-9', 'Other site', 'Ongoing Project', 'IDR');
insert into companies (id, org_id, name, type) values ('32790000-0000-0000-0000-000000000701', '32790000-0000-0000-0000-00000000000a', 'DPI Vendor', 'Vendor'),
  ('32790000-0000-0000-0000-000000000709', '32790000-0000-0000-0000-00000000000b', 'DPI Other vendor', 'Vendor');
insert into people (id, org_id, kind, code, name, job_title) values
  ('32790000-0000-0000-0000-000000000f01', '32790000-0000-0000-0000-00000000000a', 'own', 'DPI-W1', 'Worker one', 'Welder'),
  ('32790000-0000-0000-0000-000000000f09', '32790000-0000-0000-0000-00000000000b', 'own', 'DPI-W9', 'Worker nine', 'Welder');

-- one row as the signed-in role: 'case reason first_allowed id', or the refusal as "sqlstate code". p_keep false takes the write back.
create function pg_temp.row_save(p_user text, p_kind text, p_record jsonb, p_project text, p_start text, p_keep boolean default true) returns text language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"32790000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute format('select public.%s_import_row_save($1, $2)', p_kind) into v using p_record, jsonb_build_object('index', 7, 'code', p_record ->> 'code', 'project_code', p_project, 'starts_on', p_start, 'new_person', false);
  execute 'reset role';
  if not p_keep then raise exception 'taken back' using errcode = 'ZZ001'; end if;
  return concat_ws(' ', v -> 'home' ->> 'case', v -> 'home' ->> 'reason', v -> 'home' ->> 'first_allowed', case when v ->> 'id' is null then 'no id' else 'id' end);
exception when sqlstate 'ZZ001' then return concat_ws(' ', v -> 'home' ->> 'case', v -> 'home' ->> 'reason');
when others then
  execute 'reset role';
  return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.person(p_code text, p_name text default 'New worker', p_more jsonb default '{}') returns jsonb language sql as $$ select jsonb_build_object('code', p_code, 'name', p_name) || p_more $$;
create function pg_temp.w1(p_more jsonb) returns jsonb language sql as $$ select '{"id":"32790000-0000-0000-0000-000000000f01","code":"DPI-W1"}'::jsonb || p_more $$;
create function pg_temp.machine(p_code text, p_rental jsonb default null, p_unit text default 'hours') returns jsonb language sql as $$ select jsonb_build_object('code', p_code, 'name', 'Crane', 'default_unit', p_unit, 'rental', p_rental) $$;
create function pg_temp.rental(p_vendor text default '701') returns jsonb language sql as $$
  select jsonb_build_object('vendor_id', '32790000-0000-0000-0000-000000000' || p_vendor, 'rate', '1500000.50', 'basis', 'day', 'currency', 'IDR', 'rented_from', '2026-10-01', 'rented_to', null) $$;
-- what is saved: each record with its home projects, and how many audit rows
create function pg_temp.saved(p_kind text) returns text language plpgsql as $$
declare v text;
begin
  if p_kind = 'people' then
    select string_agg(concat_ws(' ', w.code, w.name, w.job_title, h.t), ', ' order by w.code) into v from people w
      left join lateral (select string_agg(x.starts_on || ' ' || p.code, ' ' order by x.starts_on) t from people_home_projects x join projects p on p.id = x.project_id where x.worker_id = w.id) h on true where w.code like 'DPI-%';
  else
    select string_agg(concat_ws(' ', a.code, a.ownership, h.t, (select count(*) || ' terms' from equipment_rental_terms r where r.asset_id = a.id having count(*) > 0)), ', ' order by a.code) into v from equipment_assets a
      left join lateral (select string_agg(x.starts_on || ' ' || p.code, ' ' order by x.starts_on) t from equipment_home_projects x join projects p on p.id = x.project_id where x.asset_id = a.id) h on true where a.code like 'DPI-%';
  end if;
  return coalesce(v, 'none') || ' | ' || (select count(*) from audit_events where org_id::text like '32790000-%');
end $$;
create temp table start_state as select pg_temp.saved('people') as people, pg_temp.saved('equipment') as equipment;

-- ── a person ────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.row_save('a1', 'people', pg_temp.person('DPI-W2'), 'DPI-4', '2026-10-01'), 'refused project_closed no id', 'REQ-09 a closed home project is refused with its reason');
select is(pg_temp.saved('people'), (select people from start_state), 'REQ-09 a refused home project adds no person');
select is(pg_temp.row_save('a1', 'people', pg_temp.w1('{"name":"Renamed","job_title":"Foreman"}'), 'NOPE', '2026-10-01'), 'refused unknown_project no id', 'REQ-09 an unknown home project is refused with its reason');
select is(pg_temp.saved('people'), (select people from start_state), 'REQ-09 a refused home project changes no field of a person');
select is(pg_temp.row_save('a1', 'people', pg_temp.person('DPI-W1'), 'DPI-1', '2026-10-01'), '23505 duplicate key value violates unique constraint "people_code_live"', 'REQ-09 a code that is taken is refused');
select is(pg_temp.row_save('a1', 'people', pg_temp.w1('{"manager_id":"32790000-0000-0000-0000-0000000000c1"}'), 'DPI-1', '2026-10-01') ~ '^(23|42|P0)', true, 'INV-2 a manager of another organisation is refused');
select is(pg_temp.saved('people'), (select people from start_state), 'REQ-09 refused person fields save no home project');
select is(pg_temp.row_save('a1', 'people', pg_temp.w1('{"job_title":"Foreman","name":" "}'), 'DPI-1', '2026-10-01'), 'new id', 'REQ-09 a changed person gets the home project');
select is(pg_temp.row_save('a1', 'people', pg_temp.person('DPI-W2', 'Worker two'), 'DPI-1', '2026-10-01'), 'new id', 'REQ-09 a new person gets the home project');
select is(split_part(pg_temp.saved('people'), ' |', 1), 'DPI-W1 Worker one Foreman 2026-10-01 DPI-1, DPI-W2 Worker two 2026-10-01 DPI-1, DPI-W9 Worker nine Welder', 'REQ-09 both halves are saved, and a blank field stays');
select is((select org_id from people where code = 'DPI-W2'), '32790000-0000-0000-0000-00000000000a'::uuid, 'INV-2 the new person belongs to the organisation of the caller');
select is(pg_temp.row_save('a1', 'people', pg_temp.w1('{"name":"Renamed"}'), 'DPI-2', '2026-09-01'), 'refused not_after_current 2026-10-02 no id', 'REQ-09 a start before the latest one is refused with the first allowed date');
select is((select name from people where code = 'DPI-W1'), 'Worker one', 'REQ-09 and the name stays');
select is(pg_temp.row_save('a1', 'people', pg_temp.w1('{"name":"Renamed"}'), 'DPI-1', '2026-10-01'), 'unchanged id', 'REQ-09 a saved home project lets the other fields change');
select is((select name || ' ' || (select count(*) from people_home_projects where worker_id = w.id) from people w where code = 'DPI-W1'), 'Renamed 1', 'REQ-09 and adds no second row');
select is(pg_temp.row_save('a1', 'people', pg_temp.w1('{"code":"DPI-W2","name":"Worker one"}'), 'DPI-2', '2026-12-01'), 'changed id', 'REQ-09 the home project goes to the person that is saved');
select is(split_part(pg_temp.saved('people'), ' |', 1), 'DPI-W1 Worker one Foreman 2026-10-01 DPI-1 2026-12-01 DPI-2, DPI-W2 Worker two 2026-10-01 DPI-1, DPI-W9 Worker nine Welder', 'REQ-09 and to no other person, whatever code the row names');

-- ── rights: no more than the two separate saves ─────────────────────────────────────────────────────
create temp table before_rights as select pg_temp.saved('people') as people, pg_temp.saved('equipment') as equipment;
select is(pg_temp.row_save('a4', 'people', pg_temp.person('DPI-W3'), 'DPI-1', '2026-10-01'), 'refused no_right no id', 'INV-4 a Project Manager adds people and sets no home project');
select is(pg_temp.row_save('a4', 'people', pg_temp.w1('{"name":"Renamed"}'), 'DPI-1', '2027-02-01'), 'refused no_right no id', 'INV-4 a Project Manager changes people and sets no home project');
select is(pg_temp.row_save('c1', 'people', pg_temp.w1('{"name":"Renamed"}'), 'DPI-9', '2026-10-01'), '42501 Person not found, or you may not change them.', 'INV-2 an Admin of another organisation changes no person');
select is(pg_temp.row_save('c1', 'people', pg_temp.person('DPI-W3'), 'DPI-1', '2026-10-01'), 'refused unknown_project no id', 'INV-2 a project of another organisation is unknown');
select is(pg_temp.saved('people'), (select people from before_rights), 'INV-4 and nothing of these rows is saved');
-- the ordinary insert or update as the same role, taken back
create function pg_temp.plain(p_user text, p_sql text) returns boolean language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claims', '{"sub":"32790000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute p_sql;
  get diagnostics n = row_count;
  execute 'reset role';
  raise exception using errcode = 'ZZ001', message = (n > 0)::text;
exception when sqlstate 'ZZ001' then return sqlerrm::boolean;
when others then execute 'reset role'; return false;
end $$;
create temp table rights as select w.label,
    pg_temp.plain(w.k, $$insert into public.people (code, name) values ('DPI-W3', 'New worker')$$) and pg_temp.plain(w.k, $$select public.save_people_home_project('{"worker_id":"32790000-0000-0000-0000-000000000f01","project_id":"32790000-0000-0000-0000-000000000c01","starts_on":"2027-02-01"}')$$) as apart_add,
    pg_temp.row_save(w.k, 'people', pg_temp.person('DPI-W3'), 'DPI-1', '2027-02-01', false) = 'new' as one_add,
    pg_temp.plain(w.k, $$update public.people set name = 'Renamed' where code = 'DPI-W1' returning id$$) and pg_temp.plain(w.k, $$select public.save_people_home_project('{"worker_id":"32790000-0000-0000-0000-000000000f01","project_id":"32790000-0000-0000-0000-000000000c01","starts_on":"2027-02-01"}')$$) as apart_change,
    pg_temp.row_save(w.k, 'people', pg_temp.w1('{"name":"Renamed"}'), 'DPI-1', '2027-02-01', false) = 'changed' as one_change
  from who w where w.org = 'a';
select is((select string_agg(label, ', ') from rights where apart_add <> one_add or apart_change <> one_change), null, 'INV-4 the one save of a person is open to the roles of the two saves');
select is((select string_agg(label, ', ' order by label) from rights where one_add) is not null and (select bool_or(not one_add) from rights), true, 'INV-4 the comparison saw both answers');
select is((select string_agg(label, ', ') from rights where label in ('Engineer', 'Field', 'Left Admin', 'PM') and (one_add or one_change)), null, 'INV-4 an Engineer, a field user, a person who left and a Project Manager save no such row');

-- ── a machine ───────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.row_save('a1', 'equipment', pg_temp.machine('DPI-M1'), 'DPI-4', '2026-10-01') || ', ' || pg_temp.row_save('a1', 'equipment', pg_temp.machine('DPI-M1', pg_temp.rental()), 'DPI-1', null), 'refused project_closed no id, refused start_missing no id', 'REQ-09 a refused home project of a machine has its reason');
select is(pg_temp.saved('equipment'), (select equipment from before_rights), 'REQ-09 a refused home project adds no machine');
select is(pg_temp.row_save('a1', 'equipment', pg_temp.machine('DPI-M1', null, 'weeks'), 'DPI-1', '2026-10-01') ~ '^23514 ', true, 'REQ-09 refused machine fields are refused as in the ordinary insert');
select is(pg_temp.row_save('a1', 'equipment', pg_temp.machine('DPI-M1', pg_temp.rental('709')), 'DPI-1', '2026-10-01'), 'P0002 vendor not found', 'INV-2 a supplier of another organisation is refused');
select is(pg_temp.saved('equipment'), (select equipment from before_rights), 'REQ-09 refused machine fields save no home project');
select is(pg_temp.row_save('a1', 'equipment', pg_temp.machine('DPI-M1'), 'DPI-1', '2026-10-01') || ', ' || pg_temp.row_save('b1', 'equipment', pg_temp.machine('DPI-M2', pg_temp.rental()), 'DPI-2', '2026-10-01'), 'new id, new id', 'REQ-09 an owned and a rented machine get the home project');
select is(split_part(pg_temp.saved('equipment'), ' |', 1), 'DPI-M1 owned 2026-10-01 DPI-1, DPI-M2 rented 2026-10-01 DPI-2 1 terms', 'REQ-09 both halves of a machine are saved, a rented one with its terms');
select is(pg_temp.row_save('a1', 'equipment', pg_temp.machine('DPI-M1'), 'DPI-2', '2026-12-01') ~ '^23505 ', true, 'REQ-09 a machine that exists is not added again');
select is(pg_temp.row_save('b2', 'equipment', pg_temp.machine('DPI-M3'), 'DPI-1', '2026-10-01'), '42501 DP_ROLE', 'INV-4 an Equipment Officer adds machines and sets no home project');
select is(pg_temp.row_save('c1', 'equipment', pg_temp.machine('DPI-M3'), 'DPI-1', '2026-10-01'), 'refused unknown_project no id', 'INV-2 a machine of another organisation gets no project of this one');
select is((select count(*) from equipment_assets where code = 'DPI-M3'), 0::bigint, 'INV-4 and neither machine is saved');
select is(has_function_privilege('anon', 'public.people_import_row_save(jsonb, jsonb)', 'execute') or has_function_privilege('anon', 'public.equipment_import_row_save(jsonb, jsonb)', 'execute'), false, 'a person who is not signed in calls neither function');

-- ── a home project row without a project ends the home project from its start ───────────────────────
create function pg_temp.no_home(p_kind text, p_start text) returns text language plpgsql as $$
declare v jsonb; v_subject uuid;
begin
  if p_kind = 'people' then select id into v_subject from people where code = 'DPI-W2'; else select id into v_subject from equipment_assets where code = 'DPI-M1'; end if;
  perform set_config('request.jwt.claims', '{"sub":"32790000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute format('select public.save_%s_home_project($1)', p_kind) using jsonb_build_object(case p_kind when 'people' then 'worker_id' else 'asset_id' end, v_subject, 'project_id', null, 'starts_on', p_start);
  execute format('select public.get_%s_home_projects($1)', p_kind) into v using v_subject;
  execute 'reset role';
  return (select string_agg(concat_ws(' ', x ->> 'startsOn', coalesce(x ->> 'projectName', 'no project')), ', ' order by n) from jsonb_array_elements(v) with ordinality j(x, n));
exception when others then
  execute 'reset role';
  return sqlstate || ' ' || sqlerrm;
end $$;
select is(pg_temp.no_home('people', '2026-11-01') || ' / ' || pg_temp.no_home('equipment', '2026-11-01'), '2026-11-01 no project, 2026-10-01 Warehouse South / 2026-11-01 no project, 2026-10-01 Warehouse South', 'REQ-08 a row without a project means no home project from its start, and the earlier one stays');
select is(pg_temp.no_home('people', '2026-11-01') || ' / ' || pg_temp.no_home('equipment', '2026-10-15'), '2026-11-01 no project, 2026-10-01 Warehouse South / 23514 DP_HOME_NOT_AFTER: the start date must be 2026-11-02 or later', 'REQ-08 the same row again changes nothing, and an earlier start is refused');
select is(pg_temp.row_save('a1', 'people', jsonb_build_object('id', (select id from people where code = 'DPI-W2'), 'name', 'Worker two B'), 'DPI-2', '2026-11-01') || ', ' || pg_temp.row_save('a1', 'people', jsonb_build_object('id', (select id from people where code = 'DPI-W2'), 'name', 'Worker two B'), 'DPI-2', '2027-01-01'),
  'refused not_after_current 2026-11-02 no id, changed id', 'REQ-09 an import starts a home project again after such a row');

select * from finish();
rollback;
