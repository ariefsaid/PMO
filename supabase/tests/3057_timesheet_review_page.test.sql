-- 3057_timesheet_review_page.test.sql: the paged timesheet review read shows each reader the sheets they could already read,
-- applies each filter as the page did, and counts and pages in the database.
begin;
create extension if not exists pgtap;
select plan(24);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('30570000-0000-0000-0000-00000000000a', 'TRP Org', 'IDR', 'UTC', true),
  ('30570000-0000-0000-0000-00000000000b', 'TRP Other', 'IDR', 'UTC', true);
insert into auth.users (id, email)
select ('30570000-0000-0000-0000-0000000000' || k)::uuid, 'trp-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30570000-0000-0000-0000-0000000000a1', '30570000-0000-0000-0000-00000000000a', 'Ani Admin',   'trp-a1@example.com', 'Admin', 'active', null),
  ('30570000-0000-0000-0000-0000000000a2', '30570000-0000-0000-0000-00000000000a', 'Hana Officer','trp-a2@example.com', 'Engineer', 'active', 'hr_officer'),
  ('30570000-0000-0000-0000-0000000000a3', '30570000-0000-0000-0000-00000000000a', 'Budi Welder', 'trp-a3@example.com', 'Engineer', 'active', null),
  ('30570000-0000-0000-0000-0000000000a4', '30570000-0000-0000-0000-00000000000a', 'Citra Fitter','trp-a4@example.com', 'Engineer', 'active', null),
  ('30570000-0000-0000-0000-0000000000b1', '30570000-0000-0000-0000-00000000000b', 'Other Admin', 'trp-b1@example.com', 'Admin', 'active', null);
insert into projects (id, org_id, name, code, status) values
  ('30570000-0000-0000-0000-000000000011', '30570000-0000-0000-0000-00000000000a', 'Alpha Jetty', 'TRP-1', 'Ongoing Project'),
  ('30570000-0000-0000-0000-000000000012', '30570000-0000-0000-0000-00000000000a', 'Beta Tank 50%', 'TRP-2', 'Ongoing Project');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('30570000-0000-0000-0000-000000000021', '30570000-0000-0000-0000-00000000000a', '30570000-0000-0000-0000-0000000000a3', '2026-11-16', 'Draft'),
  ('30570000-0000-0000-0000-000000000022', '30570000-0000-0000-0000-00000000000a', '30570000-0000-0000-0000-0000000000a4', '2026-11-16', 'Draft'),
  ('30570000-0000-0000-0000-000000000023', '30570000-0000-0000-0000-00000000000a', '30570000-0000-0000-0000-0000000000a3', '2026-11-02', 'Draft');
insert into timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours) values
  ('30570000-0000-0000-0000-00000000000a', '30570000-0000-0000-0000-000000000021', '30570000-0000-0000-0000-000000000011', '2026-11-17', 7.5),
  ('30570000-0000-0000-0000-00000000000a', '30570000-0000-0000-0000-000000000021', '30570000-0000-0000-0000-000000000012', '2026-11-16', 1),
  ('30570000-0000-0000-0000-00000000000a', '30570000-0000-0000-0000-000000000023', '30570000-0000-0000-0000-000000000011', '2026-11-03', 6);
update timesheets set status = 'Submitted' where id = '30570000-0000-0000-0000-000000000023';

create function pg_temp.page(p_user text, p_args text default '') returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"30570000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute 'select public.timesheet_review_page(' || p_args || ')' into v;
  execute 'reset role';
  return v;
end $$;
-- The last two characters of each sheet id, in the order the page shows them.
create function pg_temp.ids(p jsonb) returns text language sql as $$
  select coalesce(string_agg(right(r ->> 'id', 2), ',' order by n), '') from jsonb_array_elements(p -> 'rows') with ordinality x(r, n) $$;

select is(pg_temp.ids(pg_temp.page('a2')), '21,22,23', 'TRP-01 the HR Officer reads every sheet, newest week first, then by name');
select is(pg_temp.ids(pg_temp.page('a1')), '21,22,23', 'TRP-01 the Admin reads the same list');
select is(pg_temp.ids(pg_temp.page('a4')), '22', 'TRP-02 an engineer reads only their own sheet');
select is(pg_temp.page('a4') ->> 'all', '1', 'TRP-02 and the count tells them of no other sheet');
select is(pg_temp.page('a4') -> 'people', '[{"id": "30570000-0000-0000-0000-0000000000a4", "full_name": "Citra Fitter"}]'::jsonb, 'TRP-02 nor of another person');
select is(pg_temp.page('b1') - 'people', '{"all": 0, "rows": [], "total": 0}'::jsonb, 'TRP-03 another organisation reads nothing');
select is(pg_temp.ids(pg_temp.page('b1', $$p_sheet => '30570000-0000-0000-0000-000000000021'$$)), '', 'TRP-03 not even by a sheet id');

select is(pg_temp.ids(pg_temp.page('a2', $$p_person => '30570000-0000-0000-0000-0000000000a3'$$)), '21,23', 'TRP-04 one person');
select is(pg_temp.ids(pg_temp.page('a2', $$p_project => '30570000-0000-0000-0000-000000000012'$$)), '21', 'TRP-04 one project');
select is(pg_temp.ids(pg_temp.page('a2', $$p_from => '2026-11-08'$$)), '21,22,23', 'TRP-04 from: a week that ends on that day counts');
select is(pg_temp.ids(pg_temp.page('a2', $$p_from => '2026-11-09'$$)), '21,22', 'TRP-04 from: a week that ended the day before does not');
select is(pg_temp.ids(pg_temp.page('a2', $$p_to => '2026-11-15'$$)), '23', 'TRP-04 to: a week that starts later does not count');
select is(pg_temp.ids(pg_temp.page('a2', $$p_search => ' BUDI '$$)), '21,23', 'TRP-05 search finds the person in any case');
select is(pg_temp.ids(pg_temp.page('a2', $$p_search => 'jetty'$$)), '21,23', 'TRP-05 the project name');
select is(pg_temp.ids(pg_temp.page('a2', $$p_search => '2026-11-02'$$)), '23', 'TRP-05 the week');
select is(pg_temp.ids(pg_temp.page('a2', $$p_search => 'submitted'$$)), '23', 'TRP-05 the status');
select is(pg_temp.ids(pg_temp.page('a2', $$p_search => '50%'$$)), '21', 'TRP-05 a percent sign is plain text');
select is(pg_temp.ids(pg_temp.page('a2', $$p_search => 'zzz'$$)), '', 'TRP-05 and a miss is empty');

select is(pg_temp.ids(pg_temp.page('a2', 'p_page => 2, p_size => 2')), '23', 'TRP-06 the second page holds the rest');
select is(pg_temp.page('a2', $$p_page => 2, p_size => 1, p_person => '30570000-0000-0000-0000-0000000000a3'$$) - 'people' - 'rows', '{"all": 3, "total": 2}'::jsonb,
  'TRP-06 the totals count every match, not the page');
select is(pg_temp.ids(pg_temp.page('a2', $$p_sheet => '30570000-0000-0000-0000-000000000023'$$)), '23', 'TRP-07 one sheet by its id');
select is((select string_agg((e ->> 'hours') || ' ' || (e -> 'project' ->> 'name'), ', ' order by n)
    from jsonb_array_elements(pg_temp.page('a2') -> 'rows' -> 0 -> 'entries') with ordinality x(e, n)),
  (select string_agg(hours::text || ' ' || p.name, ', ' order by entry_date) from timesheet_entries e join projects p on p.id = e.project_id
    where timesheet_id = '30570000-0000-0000-0000-000000000021'), 'TRP-08 a filtered sheet keeps its whole week, oldest day first');
select is(pg_temp.page('a2') -> 'rows' -> 0 -> 'owner' ->> 'full_name', 'Budi Welder', 'TRP-08 with its owner');
select ok(not has_function_privilege('anon', 'public.timesheet_review_page(date, date, uuid, uuid, text, integer, integer, uuid)', 'execute'), 'TRP-09 a visitor cannot call it');

select * from finish();
rollback;
