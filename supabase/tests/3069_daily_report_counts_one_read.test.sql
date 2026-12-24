-- 3069: the four daily report tab counts come from one function that gives the same numbers as four separate counts.
-- Migration under test: 3069_daily_report_counts_one_read.sql.
begin;
create extension if not exists pgtap;
select plan(10);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('30690000-0000-0000-0000-000000000001', '3069 org', 'IDR', true),
  ('30690000-0000-0000-0000-000000000002', '3069 other org', 'IDR', true);
insert into auth.users (id, email) values
  ('30690000-0000-0000-0000-0000000000a1', '3069-admin@example.test'),
  ('30690000-0000-0000-0000-0000000000a2', '3069-field@example.test'),
  ('30690000-0000-0000-0000-0000000000a3', '3069-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30690000-0000-0000-0000-0000000000a1', '30690000-0000-0000-0000-000000000001', 'Admin', '3069-admin@example.test', 'Admin', 'active', null),
  ('30690000-0000-0000-0000-0000000000a2', '30690000-0000-0000-0000-000000000001', 'Field', '3069-field@example.test', 'Engineer', 'active', 'field_user'),
  ('30690000-0000-0000-0000-0000000000a3', '30690000-0000-0000-0000-000000000002', 'Other', '3069-other@example.test', 'Admin', 'active', null);
insert into projects (id, org_id, name, status) values
  ('30690000-0000-0000-0000-0000000000e1', '30690000-0000-0000-0000-000000000001', 'Alpha', 'Ongoing Project'),
  ('30690000-0000-0000-0000-0000000000e2', '30690000-0000-0000-0000-000000000002', 'Beta', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('30690000-0000-0000-0000-0000000000f1', '30690000-0000-0000-0000-000000000001', '30690000-0000-0000-0000-0000000000e1', 'WO', 'Issued', 100, 'exclusive', 0),
  ('30690000-0000-0000-0000-0000000000f2', '30690000-0000-0000-0000-000000000002', '30690000-0000-0000-0000-0000000000e2', 'WO', 'Issued', 100, 'exclusive', 0);
insert into crews (id, org_id, code, name) values
  ('30690000-0000-0000-0000-0000000000c1', '30690000-0000-0000-0000-000000000001', 'C1', 'Crew 1');
set local session_replication_role = replica;
insert into daily_site_reports (org_id, project_id, work_order_id, work_date, status, author_id, crew_id, archived_at, validated_by, validated_at)
select '30690000-0000-0000-0000-000000000001', '30690000-0000-0000-0000-0000000000e1', '30690000-0000-0000-0000-0000000000f1',
       current_date - n, (array['draft','submitted','returned','validated','validated'])[1 + n % 5],
       '30690000-0000-0000-0000-0000000000a1', case when n % 3 = 0 then '30690000-0000-0000-0000-0000000000c1'::uuid end,
       case when n % 7 = 0 then now() end,
       case when (1 + n % 5) >= 4 then '30690000-0000-0000-0000-0000000000a2'::uuid end, case when (1 + n % 5) >= 4 then now() end
  from generate_series(1, 40) n;
insert into daily_site_reports (org_id, project_id, work_order_id, work_date, status, author_id)
select '30690000-0000-0000-0000-000000000002', '30690000-0000-0000-0000-0000000000e2', '30690000-0000-0000-0000-0000000000f2',
       current_date - n, 'draft', '30690000-0000-0000-0000-0000000000a3' from generate_series(1, 5) n;
set local session_replication_role = origin;

create function pg_temp.old_count(p_status text, p_crew uuid) returns bigint language sql stable as $$
  select count(*) from public.daily_site_reports r where r.archived_at is null and r.status = p_status and (p_crew is null or r.crew_id = p_crew) $$;
grant execute on function pg_temp.old_count(text, uuid) to authenticated;

select set_config('request.jwt.claims', '{"sub":"30690000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select is((select row(draft, submitted, returned, validated) from count_daily_reports_by_status()),
          row(pg_temp.old_count('draft', null), pg_temp.old_count('submitted', null), pg_temp.old_count('returned', null), pg_temp.old_count('validated', null)),
          'the four counts equal four separate counts of the whole organisation');
select ok((select draft + submitted + returned + validated from count_daily_reports_by_status()) = 35,
          'archived reports and the other organisation are not counted');
select is((select row(draft, submitted, returned, validated) from count_daily_reports_by_status('30690000-0000-0000-0000-0000000000c1')),
          row(pg_temp.old_count('draft', '30690000-0000-0000-0000-0000000000c1'), pg_temp.old_count('submitted', '30690000-0000-0000-0000-0000000000c1'),
              pg_temp.old_count('returned', '30690000-0000-0000-0000-0000000000c1'), pg_temp.old_count('validated', '30690000-0000-0000-0000-0000000000c1')),
          'the crew scope narrows the counts as the separate counts did');
select is((select count(*)::int from count_daily_reports_by_status()), 1, 'one row comes back');
select set_config('request.jwt.claims', '{"sub":"30690000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select row(draft, submitted, returned, validated) from count_daily_reports_by_status()),
          row(pg_temp.old_count('draft', null), pg_temp.old_count('submitted', null), pg_temp.old_count('returned', null), pg_temp.old_count('validated', null)),
          'a field account gets what the separate counts gave it');
select set_config('request.jwt.claims', '{"sub":"30690000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((select draft from count_daily_reports_by_status()), 5::bigint, 'another organisation counts only its own reports');
reset role;
select is((select prosecdef from pg_proc where proname = 'count_daily_reports_by_status'), false, 'the function runs with the rights of its caller, so the row rules apply');
select ok(has_function_privilege('authenticated', 'public.count_daily_reports_by_status(uuid)', 'execute'), 'a signed-in user may call it');
select ok(not has_function_privilege('anon', 'public.count_daily_reports_by_status(uuid)', 'execute'), 'a signed-out caller may not');
set local role anon;
select throws_ok($$select * from count_daily_reports_by_status()$$, '42501', null, 'a signed-out caller is refused');
select * from finish();
rollback;
