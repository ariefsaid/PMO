-- 3377: the queue of daily reports asks each right once for a project or a work order, and looks once for the people who may check every project.
-- The other rules of the queue have their tests in 2290, 2825, 2886, 3181, 3184, 3185 and 3186.
-- Mutations in 3377: leave out the project manager (m.id) -> 'the project manager is another person who may check, and only for their own project'.
-- Take every project in v_projects -> 'a project manager gets the reports of their own project only'.
begin;
create extension if not exists pgtap;
select plan(6);
create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('33770000-0000-0000-0000-' || lpad(s, 12, '0'))::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values (pg_temp.i('0a'), 'Queue', 'IDR', 'UTC', true), (pg_temp.i('0b'), 'Other', 'IDR', 'UTC', true);
insert into auth.users (id, email) select pg_temp.i(k), '3377-' || k || '@example.com' from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'b1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) select pg_temp.i(k), pg_temp.i(o), 'Person ' || k, '3377-' || k || '@example.com', r::user_role, 'active', b from (values
  ('a1', '0a', 'Admin', null), ('a2', '0a', 'Project Manager', 'project_manager'), ('a3', '0a', 'Engineer', null), ('a4', '0a', 'Engineer', 'site_supervisor'), ('a5', '0a', 'Project Manager', 'project_control_manager'), ('b1', '0b', 'Admin', null)) x(k, o, r, b);
insert into projects (id, org_id, name, currency, pmo_project_number, status, project_manager_id) values (pg_temp.i('e1'), pg_temp.i('0a'), 'With a manager', 'IDR', '3377-1', 'Ongoing Project', pg_temp.i('a2')), (pg_temp.i('e2'), pg_temp.i('0a'), 'Without', 'IDR', '3377-2', 'Ongoing Project', null);
insert into work_orders (id, org_id, project_id, title, currency, status, order_value, tax_treatment, tax_amount, responsible_person_id) values
  (pg_temp.i('f1'), pg_temp.i('0a'), pg_temp.i('e1'), 'One', 'IDR', 'Issued', 0, 'exclusive', 0, null), (pg_temp.i('f2'), pg_temp.i('0a'), pg_temp.i('e2'), 'Two', 'IDR', 'Issued', 0, 'exclusive', 0, null),
  (pg_temp.i('f3'), pg_temp.i('0a'), pg_temp.i('e2'), 'Three', 'IDR', 'Issued', 0, 'exclusive', 0, pg_temp.i('a4'));
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at)
  select pg_temp.i('d' || n), pg_temp.i('0a'), pg_temp.i(e), pg_temp.i('f' || n), current_date - 2, pg_temp.i(a), 'submitted', now() - n * interval '1 hour' from (values (1, 'e1', 'a3'), (2, 'e2', 'a3'), (3, 'e2', 'a3')) x(n, e, a);
set local session_replication_role = origin;
-- report=alone for each row, in the order of the answer. alone: nobody else may check it.
create function pg_temp.queue(u text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text, true);
  return (select string_agg(right(q.report_id::text, 2) || '=' || q.waiting_for_validator, ' ' order by q.n) from dsr_validation_queue() with ordinality q(report_id, b, c, d, e, f, g, h, i, j, k, waiting_for_validator, n));
end $$;
select is(pg_temp.queue('a1'), 'd3=false d2=false d1=false', 'the oldest report comes first, and the Admin may check all');
select is(pg_temp.queue('a2'), 'd1=false', 'a project manager gets the reports of their own project only');
select is(pg_temp.queue('a4'), 'd3=false', 'a site supervisor gets the reports of their own work order only');
select is(pg_temp.queue('b1'), null, 'an Admin of another organisation gets nothing');
-- With a list of its own, the organisation lets a project control manager check without counting them as one who may. So the mark shows who else is left.
set local session_replication_role = replica;
update organizations set daily_report_validate_roles = array['quantity_surveyor'] where id = pg_temp.i('0a');
update profiles set status = 'disabled' where id = pg_temp.i('a1');
set local session_replication_role = origin;
select is(pg_temp.queue('a5'), 'd3=true d2=true d1=false', 'the project manager is another person who may check, and only for their own project');
set local session_replication_role = replica;
update daily_site_reports set checked_by_ids = array[pg_temp.i('a2')] where id = pg_temp.i('d1');
set local session_replication_role = origin;
select is(pg_temp.queue('a5'), 'd3=true d2=true d1=true', 'not when they took part in the report');
select * from finish();
rollback;
