-- 2844_work_order_billing_scope_once.test.sql — the work-order billing list is limited to the reader's money scope, read once per
-- statement (migration 2844; the rule is 2769's). Who sees which work order, per role:
--   a Project Manager (job role project_manager / none): their own projects; a deputy: the projects they deputise; a stand-in: the
--   absent manager's projects today; the Project Control Manager, Finance, Executive, Admin: every work order of the organisation.
-- Mutation checks: make the project-set clause `true` → the "other project" cases go red; make the `not actor_money_scoped()` clause
-- `true` → the limited PMs see everything; delete the whole clause → same; call project_money_in_scope again → the plan guard goes red.
begin;
create extension if not exists pgtap;
select no_plan();

insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('28440000-0000-0000-0000-00000000000a', 'WS Org',       'IDR', true),
  ('28440000-0000-0000-0000-00000000000b', 'WS Other Org', 'IDR', true);
insert into auth.users (id, email)
select ('28440000-0000-0000-0000-0000000000' || k)::uuid, 'ws-' || k || '@example.test'
  from unnest(array['a1','a2','a3','a4','a5','a6','b1','b2','b3','c1']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28440000-0000-0000-0000-0000000000a1', '28440000-0000-0000-0000-00000000000a', 'WS Admin',    'ws-a1@example.test', 'Admin',           'active', null),
  ('28440000-0000-0000-0000-0000000000a2', '28440000-0000-0000-0000-00000000000a', 'WS Finance',  'ws-a2@example.test', 'Finance',         'active', null),
  ('28440000-0000-0000-0000-0000000000a3', '28440000-0000-0000-0000-00000000000a', 'WS PM A',     'ws-a3@example.test', 'Project Manager', 'active', 'project_manager'),
  ('28440000-0000-0000-0000-0000000000a4', '28440000-0000-0000-0000-00000000000a', 'WS PM B',     'ws-a4@example.test', 'Project Manager', 'active', null),
  ('28440000-0000-0000-0000-0000000000a5', '28440000-0000-0000-0000-00000000000a', 'WS Deputy A', 'ws-a5@example.test', 'Project Manager', 'active', 'deputy_project_manager'),
  ('28440000-0000-0000-0000-0000000000a6', '28440000-0000-0000-0000-00000000000a', 'WS Exec',     'ws-a6@example.test', 'Executive',       'active', null),
  ('28440000-0000-0000-0000-0000000000b1', '28440000-0000-0000-0000-00000000000a', 'WS PCM',      'ws-b1@example.test', 'Project Manager', 'active', 'project_control_manager'),
  ('28440000-0000-0000-0000-0000000000b2', '28440000-0000-0000-0000-00000000000a', 'WS Stand-in', 'ws-b2@example.test', 'Project Manager', 'active', 'project_manager'),
  ('28440000-0000-0000-0000-0000000000b3', '28440000-0000-0000-0000-00000000000a', 'WS Old SI',   'ws-b3@example.test', 'Project Manager', 'active', 'project_manager'),
  ('28440000-0000-0000-0000-0000000000c1', '28440000-0000-0000-0000-00000000000b', 'WS XOrg PM',  'ws-c1@example.test', 'Project Manager', 'active', 'project_manager');
-- A: managed by PM A, deputy Deputy A. B: managed by PM B (no job role). X: another organisation's.
insert into projects (id, org_id, name, status, project_manager_id, deputy_manager_id, currency) values
  ('28440000-0000-0000-0000-0000000000d1', '28440000-0000-0000-0000-00000000000a', 'WS Project A', 'Ongoing Project', '28440000-0000-0000-0000-0000000000a3', '28440000-0000-0000-0000-0000000000a5', 'IDR'),
  ('28440000-0000-0000-0000-0000000000d2', '28440000-0000-0000-0000-00000000000a', 'WS Project B', 'Ongoing Project', '28440000-0000-0000-0000-0000000000a4', null, 'IDR'),
  ('28440000-0000-0000-0000-0000000000d3', '28440000-0000-0000-0000-00000000000b', 'WS Project X', 'Ongoing Project', '28440000-0000-0000-0000-0000000000c1', null, 'IDR');
-- Stand-ins for PM B: b2 today, b3 revoked.
insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, created_by, revoked_at) values
  ('28440000-0000-0000-0000-00000000000a', '28440000-0000-0000-0000-0000000000a4', '28440000-0000-0000-0000-0000000000b2', native_org_today('28440000-0000-0000-0000-00000000000a') - 1, native_org_today('28440000-0000-0000-0000-00000000000a') + 1, '28440000-0000-0000-0000-0000000000a1', null),
  ('28440000-0000-0000-0000-00000000000a', '28440000-0000-0000-0000-0000000000a4', '28440000-0000-0000-0000-0000000000b3', native_org_today('28440000-0000-0000-0000-00000000000a') - 1, native_org_today('28440000-0000-0000-0000-00000000000a') + 1, '28440000-0000-0000-0000-0000000000a1', now());
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('28440000-0000-0000-0000-000000000401', '28440000-0000-0000-0000-00000000000a', '28440000-0000-0000-0000-0000000000d1', 'WO-A1', 'WS WO A1', 'Issued', 900, 'exclusive', 0, 'IDR'),
  ('28440000-0000-0000-0000-000000000402', '28440000-0000-0000-0000-00000000000a', '28440000-0000-0000-0000-0000000000d1', 'WO-A2', 'WS WO A2', 'Issued', 700, 'inclusive', 70, 'IDR'),
  ('28440000-0000-0000-0000-000000000403', '28440000-0000-0000-0000-00000000000a', '28440000-0000-0000-0000-0000000000d2', 'WO-B1', 'WS WO B1', 'Issued', 500, 'exclusive', 0, 'IDR'),
  ('28440000-0000-0000-0000-000000000404', '28440000-0000-0000-0000-00000000000b', '28440000-0000-0000-0000-0000000000d3', 'WO-X1', 'WS WO X1', 'Issued', 300, 'exclusive', 0, 'IDR');
-- A claim on A1 so a billed figure travels with the row.
insert into progress_claims (id, org_id, project_id, work_order_id, kind, currency, gross_amount, created_by) values
  ('28440000-0000-0000-0000-000000000a01', '28440000-0000-0000-0000-00000000000a', '28440000-0000-0000-0000-0000000000d1', '28440000-0000-0000-0000-000000000401', 'progress', 'IDR', 400, '28440000-0000-0000-0000-0000000000a3');

create or replace function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.seen(p_uid uuid) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(p_uid);
  return (select coalesce(string_agg(wo_number, ',' order by wo_number), '-')
            from (select wo.wo_number from public.work_order_billing b join public.work_orders wo on wo.id = b.work_order_id) s);
end $$;
grant execute on function pg_temp.act_as(uuid), pg_temp.seen(uuid) to authenticated;
grant usage on schema pg_temp to authenticated;
set local role authenticated;

select is(pg_temp.seen('28440000-0000-0000-0000-0000000000a3'), 'WO-A1,WO-A2', 'WS the manager of A sees A''s work orders and not B''s');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000a4'), 'WO-B1',       'WS the manager of B (no job role) sees only B''s');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000a5'), 'WO-A1,WO-A2', 'WS the deputy of A sees A''s, not B''s');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000b2'), 'WO-B1',       'WS a stand-in for B''s manager sees B''s today');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000b3'), '-',            'WS a revoked stand-in sees none');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000a1'), 'WO-A1,WO-A2,WO-B1', 'WS an Admin sees every work order of the organisation, not another''s');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000a2'), 'WO-A1,WO-A2,WO-B1', 'WS Finance sees every work order of the organisation');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000a6'), 'WO-A1,WO-A2,WO-B1', 'WS an Executive sees every work order of the organisation');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000b1'), 'WO-A1,WO-A2,WO-B1', 'WS the Project Control Manager sees every work order of the organisation');
select is(pg_temp.seen('28440000-0000-0000-0000-0000000000c1'), 'WO-X1',       'WS another organisation''s manager sees only their own');

-- The figures travel with the row, unchanged by the scope.
select pg_temp.act_as('28440000-0000-0000-0000-0000000000a3');
select is((select order_net::text || '/' || pending::text || '/' || remaining::text from public.work_order_billing where work_order_id = '28440000-0000-0000-0000-000000000401'),
          '900/400/500', 'WS the figures of a work order in scope are unchanged (net, not yet submitted, remaining)');
select is((select order_net from public.work_order_billing where work_order_id = '28440000-0000-0000-0000-000000000402'), 630::numeric, 'WS an inclusive-tax work order is read net of tax');

-- The plan guard: the scope is read once per statement, never by a per-row call to the function that cannot be folded in.
reset role;
select unlike(pg_get_viewdef('public.work_order_billing'::regclass), '%project_money_in_scope%', 'WS the billing list does not call project_money_in_scope once per work order');
select ok(not has_table_privilege('anon', 'public.work_order_billing', 'select') and has_table_privilege('authenticated', 'public.work_order_billing', 'select'),
          'WS the grants are unchanged: signed-in readers only');

select * from finish();
rollback;
