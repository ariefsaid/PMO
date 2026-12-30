-- 3173_my_tasks_page.test.sql: My Tasks reads one page of the caller's own tasks, filtered, searched, ordered and counted in the
-- database (#2970). The volume part gives one person 5,000 tasks.
begin;
create extension if not exists pgtap;
select plan(40);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31730000-0000-0000-0000-00000000000a', 'MTP Org', 'IDR', 'UTC'),
  ('31730000-0000-0000-0000-00000000000b', 'MTP Other', 'IDR', 'UTC');
insert into auth.users (id, email)
select ('31730000-0000-0000-0000-0000000000' || k)::uuid, 'mtp-' || k || '@example.com' from unnest(array['a1','a2','a3','a4','b1']) k;
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31730000-0000-0000-0000-0000000000a1', '31730000-0000-0000-0000-00000000000a', 'Ani Engineer', 'mtp-a1@example.com', 'Engineer', 'active'),
  ('31730000-0000-0000-0000-0000000000a2', '31730000-0000-0000-0000-00000000000a', 'Budi Manager', 'mtp-a2@example.com', 'Project Manager', 'active'),
  ('31730000-0000-0000-0000-0000000000a3', '31730000-0000-0000-0000-00000000000a', 'Citra Volume', 'mtp-a3@example.com', 'Engineer', 'active'),
  ('31730000-0000-0000-0000-0000000000a4', '31730000-0000-0000-0000-00000000000a', 'Dedi Idle',    'mtp-a4@example.com', 'Engineer', 'active'),
  ('31730000-0000-0000-0000-0000000000b1', '31730000-0000-0000-0000-00000000000b', 'Other Admin',  'mtp-b1@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, short_name, code, status) values
  ('31730000-0000-0000-0000-000000000011', '31730000-0000-0000-0000-00000000000a', 'North River Contract', 'Jetty', 'MTP-1', 'Ongoing Project'),
  ('31730000-0000-0000-0000-000000000012', '31730000-0000-0000-0000-00000000000a', 'Tank 50%', '  ', 'MTP-2', 'Ongoing Project'),
  ('31730000-0000-0000-0000-000000000013', '31730000-0000-0000-0000-00000000000a', 'Not Mine', null, 'MTP-3', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, wo_number, title, tax_treatment, tax_amount) values
  ('31730000-0000-0000-0000-000000000021', '31730000-0000-0000-0000-00000000000a', '31730000-0000-0000-0000-000000000011', 'WO-77', 'Piling', 'exclusive', 0);

-- Ani's tasks. The page's day is 2026-06-10.
insert into tasks (id, org_id, project_id, work_order_id, name, status, priority, end_date, assignee_id, created_at)
select ('31730000-0000-0000-0000-0000000000' || k)::uuid, '31730000-0000-0000-0000-00000000000a',
       case p when 'J' then '31730000-0000-0000-0000-000000000011'::uuid when 'T' then '31730000-0000-0000-0000-000000000012'::uuid end,
       case when wo then '31730000-0000-0000-0000-000000000021'::uuid end,
       n, s::task_status, pr::task_priority, d::date, '31730000-0000-0000-0000-0000000000a1', '2026-01-01'::timestamptz + make_interval(mins => m)
  from (values
    ('41', null, false, 'Undated note',    'To Do',       null,     null,         1),
    ('42', 'J',  true,  'Weld seam',       'In Progress', 'Urgent', '2026-06-12', 2),
    ('43', 'T',  false, 'Paint 100_a',     'To Do',       'High',   '2026-06-09', 3),
    ('44', 'J',  false, 'Order bolts',     'Blocked',     'Normal', '2026-06-10', 4),
    ('45', 'T',  false, 'Old survey',      'Done',        'High',   '2026-05-01', 5),
    ('46', 'J',  false, 'Later check',     'To Do',       'Low',    '2026-07-30', 6),
    ('47', 'J',  false, 'Gone',            'To Do',       null,     '2026-06-01', 7)) v(k, p, wo, n, s, pr, d, m);
update tasks set tombstoned_at = now() where id = '31730000-0000-0000-0000-000000000047';
insert into tasks (org_id, project_id, name, status, assignee_id) values
  ('31730000-0000-0000-0000-00000000000a', '31730000-0000-0000-0000-000000000013', 'For Budi', 'To Do', '31730000-0000-0000-0000-0000000000a2');

create function pg_temp.page(p_user text, p_args text default '') returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"31730000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute 'select public.my_tasks_page(' || case when p_args like '%p_today%' then p_args else concat_ws(', ', 'p_today => ''2026-06-10''', nullif(p_args, '')) end || ')' into v;
  execute 'reset role';
  return v;
end $$;
-- The last two characters of each task id, in the order the page shows them.
create function pg_temp.ids(p jsonb) returns text language sql as $$
  select coalesce(string_agg(right(r ->> 'id', 2), ',' order by n), '') from jsonb_array_elements(p -> 'rows') with ordinality x(r, n) $$;

select is(pg_temp.ids(pg_temp.page('a1')), '43,44,42,46,41', 'MTP-01 open tasks: late first, then by due date, undated last');
select is(pg_temp.page('a1') - 'rows' - 'projects' - 'work_orders' - 'project_order', '{"all": 6, "done": 1, "late": 1, "open": 5, "total": 5}'::jsonb,
  'MTP-02 the counts leave out a task that was removed at its source');
select is(pg_temp.page('a4') - 'rows', '{"all": 0, "done": 0, "late": 0, "open": 0, "total": 0, "projects": [], "work_orders": [], "project_order": []}'::jsonb,
  'MTP-03 a colleague with no tasks reads none of hers');
select is(pg_temp.page('a2') ->> 'all', '1', 'MTP-03 a project manager reads their own tasks only');
select is(pg_temp.page('b1') ->> 'all', '0', 'MTP-03 another organisation reads nothing');

select is(pg_temp.ids(pg_temp.page('a1', $$p_queue => 'completed'$$)), '45', 'MTP-04 the completed queue');
select is(pg_temp.ids(pg_temp.page('a1', $$p_queue => 'overdue'$$)), '43', 'MTP-04 the overdue queue: a task due today is not late');
select is(pg_temp.ids(pg_temp.page('a1', $$p_status => 'Blocked'$$)), '44', 'MTP-05 one status');
select is(pg_temp.ids(pg_temp.page('a1', $$p_priority => 'Urgent'$$)), '42', 'MTP-05 one priority');
select is(pg_temp.ids(pg_temp.page('a1', $$p_project => '31730000-0000-0000-0000-000000000012'$$)), '43', 'MTP-05 one project');
select is(pg_temp.ids(pg_temp.page('a1', $$p_project => '31730000-0000-0000-0000-000000000013'$$)), '43,44,42,46,41', 'MTP-05 a project none of her tasks belong to gives every project');
select is(pg_temp.ids(pg_temp.page('a1', $$p_project => 'stale'$$)), '43,44,42,46,41', 'MTP-05 and so does an address that names no project');
select is(pg_temp.ids(pg_temp.page('a1', $$p_work_order => '31730000-0000-0000-0000-000000000021'$$)), '42', 'MTP-05 one work order');
select is(pg_temp.ids(pg_temp.page('a1', $$p_work_order => 'none'$$)), '43,44,46,41', 'MTP-05 no work order');
select is(pg_temp.ids(pg_temp.page('a1', $$p_work_order => 'stale'$$)), '', 'MTP-05 an unknown work order matches nothing');
select is(pg_temp.ids(pg_temp.page('a1', $$p_due_by => '2026-06-12'$$)), '43,44,42', 'MTP-05 due by a day counts that day and leaves out undated tasks');
select is(pg_temp.ids(pg_temp.page('a1', $$p_due_by => '2026-04-01', p_queue => 'completed'$$)), '45', 'MTP-05 due by does not narrow finished tasks');

select is(pg_temp.ids(pg_temp.page('a1', $$p_search => ' WELD '$$)), '42', 'MTP-06 search finds the task name in any case');
select is(pg_temp.ids(pg_temp.page('a1', $$p_search => 'jetty'$$)), '44,42,46', 'MTP-06 the short project name');
select is(pg_temp.ids(pg_temp.page('a1', $$p_search => 'north river'$$)), '44,42,46', 'MTP-06 the contractual project name');
select is(pg_temp.ids(pg_temp.page('a1', $$p_search => '77 · pil'$$)), '42', 'MTP-06 the work order as the row shows it');
select is(pg_temp.ids(pg_temp.page('a1', $$p_search => '0_a'$$)) || '|' || pg_temp.ids(pg_temp.page('a1', $$p_search => '50%'$$)), '43|43', 'MTP-06 an underscore and a percent sign are plain text');
select is(pg_temp.page('a1', $$p_search => 'weld'$$) - 'rows' - 'projects' - 'work_orders' - 'project_order', '{"all": 6, "done": 1, "late": 0, "open": 5, "total": 1}'::jsonb,
  'MTP-06 a search narrows the total and the late count, not the open and completed counts');

select is(pg_temp.page('a1') -> 'projects', '[{"id": "31730000-0000-0000-0000-000000000011", "name": "North River Contract", "short_name": "Jetty"}, {"id": "31730000-0000-0000-0000-000000000012", "name": "Tank 50%", "short_name": "  "}]'::jsonb,
  'MTP-07 the project choices are the projects of all her tasks, oldest task first');
select is(pg_temp.page('a1', $$p_queue => 'completed'$$) -> 'work_orders', '[{"id": "31730000-0000-0000-0000-000000000021", "title": "Piling", "wo_number": "WO-77"}]'::jsonb,
  'MTP-07 the work order choices do not shrink with a filter');
select is(pg_temp.page('a1') -> 'project_order', '["31730000-0000-0000-0000-000000000012", "31730000-0000-0000-0000-000000000011", null]'::jsonb,
  'MTP-08 the project with the latest task comes first, and tasks without a project or a date come last');
select is(pg_temp.page('a1', 'p_page => 2, p_size => 2') -> 'project_order', '["31730000-0000-0000-0000-000000000011"]'::jsonb, 'MTP-08 a page names only its own projects');
select is(pg_temp.page('a1', $$p_search => 'weld'$$) -> 'rows' -> 0 -> 'work_order' ->> 'wo_number', 'WO-77', 'MTP-08 a row carries its work order');

select is(pg_temp.page('a1', 'p_today => null'), pg_temp.page('a1', $$p_today => org_today('31730000-0000-0000-0000-00000000000a')$$), 'MTP-08 without a day, late is judged by the organisation''s day');

-- Volume: 5,000 tasks for one person. 4,000 are finished. Of the 1,000 open ones, every one has its own due date.
insert into tasks (id, org_id, project_id, name, status, end_date, assignee_id, created_at)
select ('31730000-0000-0000-0001-' || lpad(i::text, 12, '0'))::uuid, '31730000-0000-0000-0000-00000000000a',
       case i % 2 when 0 then '31730000-0000-0000-0000-000000000011'::uuid else '31730000-0000-0000-0000-000000000012'::uuid end,
       'Bulk ' || lpad(i::text, 4, '0'), case when i <= 4000 then 'Done' else 'To Do' end::task_status,
       case when i <= 4000 then '2020-01-01'::date + i else '2026-06-10'::date + (4100 - i) end,
       '31730000-0000-0000-0000-0000000000a3', '2026-01-01'::timestamptz + make_interval(mins => i)
  from generate_series(1, 5000) i;

select is(pg_temp.page('a3') - 'rows' - 'projects' - 'work_orders' - 'project_order', '{"all": 5000, "done": 4000, "late": 900, "open": 1000, "total": 1000}'::jsonb,
  'MTP-09 every count is exact at 5,000 tasks');
select is(jsonb_array_length(pg_temp.page('a3') -> 'rows'), 50, 'MTP-09 and the first read holds one page');
select ok(jsonb_array_length(pg_temp.page('a3', 'p_size => 100000') -> 'rows') < 200, 'MTP-09 no page size reads 200 rows or more');
select is(jsonb_array_length(pg_temp.page('a3') -> 'projects'), 2, 'MTP-09 the choices do not grow with the tasks');
select is(pg_temp.page('a3') -> 'rows' -> 0 ->> 'name', 'Bulk 5000', 'MTP-10 the latest task is first');
select is(pg_temp.page('a3', 'p_page => 20') -> 'rows' -> 49 ->> 'name', 'Bulk 4001', 'MTP-10 and the last page ends with the task due last');
select is((select string_agg(r ->> 'name', ',' order by n) from jsonb_array_elements(pg_temp.page('a3', $$p_queue => 'completed', p_page => 80$$) -> 'rows') with ordinality x(r, n)),
  (select string_agg('Bulk ' || i, ',' order by i) from generate_series(3951, 4000) i), 'MTP-10 finished tasks come a page at a time, up to the last page');
select is((select count(distinct r ->> 'id') from generate_series(1, 20) p, lateral jsonb_array_elements(pg_temp.page('a3', 'p_page => ' || p) -> 'rows') r), 1000::bigint,
  'MTP-10 the pages together hold every open task once');
select is(pg_temp.page('a3', $$p_search => 'bulk 49', p_project => '31730000-0000-0000-0000-000000000011'$$) ->> 'total', '50', 'MTP-11 search and a filter together count every match');
select is(pg_temp.page('a3', $$p_queue => 'overdue'$$) ->> 'total', '900', 'MTP-11 the overdue queue counts every late task');
select ok(not has_function_privilege('anon', 'public.my_tasks_page(text, text, text, text, text, date, text, date, integer, integer)', 'execute'), 'MTP-12 a visitor cannot call it');

select * from finish();
rollback;
