-- 2886_site_supervisor_site_stock.test.sql. Migration under test: 2886_site_supervisor_site_stock.sql.
-- The site supervisor counts a delivery to the site of a work order they supervise (the shortfall stays for the keeper), sends
-- leftover material back (the destination's keeper receives it), and validates other people's daily reports by default.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:ss_receive_arm .... 'S1 the supervisor counts a delivery to their work order''s site, 9 of 10'
--   mut:ss_held ........... (return true before the key test) 'S1 an unkeyed Engineer responsible for the work order cannot count its delivery'
--   mut:ss_scope .......... (drop the work-order test) 'S1 the supervisor cannot count a delivery to another work order''s site'
--   mut:ss_send_arm ....... 'S1 the supervisor sends 3 back from their site to the store'
--   mut:ss_dsr_default .... 'S1 the supervisor validates the quantity surveyor''s report'
--   mut:ss_route_held ..... 'S1 the route does not name the site supervisor for an organisation with no key holder'
begin;
create extension if not exists pgtap;
select plan(24);

-- ── fixtures: org A (two-step, built-in roles on), org B (another organisation's supervisor), org C (no key holders) ──────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28860000-0000-0000-0000-00000000000a', 'SS Org',   'IDR', 'UTC', true),
  ('28860000-0000-0000-0000-00000000000b', 'SS Other', 'IDR', 'UTC', true),
  ('28860000-0000-0000-0000-00000000000c', 'SS Plain', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('28860000-0000-0000-0000-0000000000a1', 'ss-admin@example.com'),
  ('28860000-0000-0000-0000-0000000000a2', 'ss-sup@example.com'),
  ('28860000-0000-0000-0000-0000000000a3', 'ss-eng@example.com'),
  ('28860000-0000-0000-0000-0000000000a4', 'ss-keeper@example.com'),
  ('28860000-0000-0000-0000-0000000000a5', 'ss-qs@example.com'),
  ('28860000-0000-0000-0000-0000000000b1', 'ss-other-sup@example.com'),
  ('28860000-0000-0000-0000-0000000000c1', 'ss-plain-admin@example.com'),
  ('28860000-0000-0000-0000-0000000000c2', 'ss-plain-author@example.com'),
  ('28860000-0000-0000-0000-0000000000c3', 'ss-plain-eng@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28860000-0000-0000-0000-0000000000a1', '28860000-0000-0000-0000-00000000000a', 'SS Admin',   'ss-admin@example.com',   'Admin',    'active', null),
  ('28860000-0000-0000-0000-0000000000a2', '28860000-0000-0000-0000-00000000000a', 'SS Sup',     'ss-sup@example.com',     'Engineer', 'active', 'site_supervisor'),
  ('28860000-0000-0000-0000-0000000000a3', '28860000-0000-0000-0000-00000000000a', 'SS Eng',     'ss-eng@example.com',     'Engineer', 'active', null),
  ('28860000-0000-0000-0000-0000000000a4', '28860000-0000-0000-0000-00000000000a', 'SS Keeper',  'ss-keeper@example.com',  'Engineer', 'active', 'storekeeper'),
  ('28860000-0000-0000-0000-0000000000a5', '28860000-0000-0000-0000-00000000000a', 'SS QS',      'ss-qs@example.com',      'Engineer', 'active', 'quantity_surveyor'),
  ('28860000-0000-0000-0000-0000000000b1', '28860000-0000-0000-0000-00000000000b', 'SS Other',   'ss-other-sup@example.com', 'Engineer', 'active', 'site_supervisor'),
  ('28860000-0000-0000-0000-0000000000c1', '28860000-0000-0000-0000-00000000000c', 'SS P Admin', 'ss-plain-admin@example.com', 'Admin', 'active', null),
  ('28860000-0000-0000-0000-0000000000c2', '28860000-0000-0000-0000-00000000000c', 'SS P Auth',  'ss-plain-author@example.com', 'Engineer', 'active', null),
  ('28860000-0000-0000-0000-0000000000c3', '28860000-0000-0000-0000-00000000000c', 'SS P Eng',   'ss-plain-eng@example.com', 'Engineer', 'active', null);
insert into projects (id, org_id, name, status) values
  ('28860000-0000-0000-0000-0000000000e1', '28860000-0000-0000-0000-00000000000a', 'SS Job', 'Ongoing Project'),
  ('28860000-0000-0000-0000-0000000000e3', '28860000-0000-0000-0000-00000000000c', 'SS Plain Job', 'Ongoing Project');
insert into stock_units (id, org_id, code, name, whole_only) values
  ('28860000-0000-0000-0000-0000000000d1', '28860000-0000-0000-0000-00000000000a', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values
  ('28860000-0000-0000-0000-000000001001', '28860000-0000-0000-0000-00000000000a', 'SS-PIPE', 'Pipe', '28860000-0000-0000-0000-0000000000d1');
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-00000000000a', 'SS-CEN', 'Central', 'central', null),
  ('28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-00000000000a', 'SS-S1',  'Site one', 'site', '28860000-0000-0000-0000-0000000000e1'),
  ('28860000-0000-0000-0000-000000002003', '28860000-0000-0000-0000-00000000000a', 'SS-S2',  'Site two', 'site', '28860000-0000-0000-0000-0000000000e1');
-- every location names its keeper, so no keeperless default applies to anyone below
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-0000000000a4'),
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-0000000000a4'),
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000002003', '28860000-0000-0000-0000-0000000000a4');
-- WO 1: the unkeyed Engineer is its responsible person; the supervisor controls a crew rostered on it today. WO 2: nobody's.
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, responsible_person_id, site_warehouse_id) values
  ('28860000-0000-0000-0000-000000000401', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1', 'SS WO one', 'Issued', 0, 'exclusive', 0,
   '28860000-0000-0000-0000-0000000000a3', '28860000-0000-0000-0000-000000002002'),
  ('28860000-0000-0000-0000-000000000402', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1', 'SS WO two', 'Issued', 0, 'exclusive', 0,
   null, '28860000-0000-0000-0000-000000002003'),
  ('28860000-0000-0000-0000-000000000403', '28860000-0000-0000-0000-00000000000c', '28860000-0000-0000-0000-0000000000e3', 'SS plain WO', 'Issued', 0, 'exclusive', 0, null, null);
insert into crews (id, org_id, code, name, field_controller_id) values
  ('28860000-0000-0000-0000-000000000501', '28860000-0000-0000-0000-00000000000a', 'SS-K', 'SS crew', '28860000-0000-0000-0000-0000000000a2');
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000000401', '28860000-0000-0000-0000-000000000501',
   public.native_org_today('28860000-0000-0000-0000-00000000000a'));
update organizations set stock_transfer_mode = 'two_step' where id = '28860000-0000-0000-0000-00000000000a';

-- daily reports: one by the quantity surveyor, one by the supervisor, one in the organisation with no key holders
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at) values
  ('28860000-0000-0000-0000-000000000601', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1',
   '28860000-0000-0000-0000-000000000401', current_date - 1, '28860000-0000-0000-0000-0000000000a5', 'submitted', now()),
  ('28860000-0000-0000-0000-000000000602', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1',
   '28860000-0000-0000-0000-000000000401', current_date - 2, '28860000-0000-0000-0000-0000000000a2', 'submitted', now()),
  ('28860000-0000-0000-0000-000000000603', '28860000-0000-0000-0000-00000000000c', '28860000-0000-0000-0000-0000000000e3',
   '28860000-0000-0000-0000-000000000403', current_date - 1, '28860000-0000-0000-0000-0000000000c2', 'submitted', now());
insert into storage.objects (bucket_id, name, owner) values
  ('site-report-photos', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000601/28860000-0000-0000-0000-0000000006f1/form.jpg', '28860000-0000-0000-0000-0000000000a5'),
  ('site-report-photos', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000602/28860000-0000-0000-0000-0000000006f2/form.jpg', '28860000-0000-0000-0000-0000000000a2');
insert into dsr_photos (org_id, report_id, kind, file_path) values
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000000601', 'paper_form', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000601/28860000-0000-0000-0000-0000000006f1/form.jpg'),
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000000602', 'paper_form', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000602/28860000-0000-0000-0000-0000000006f2/form.jpg');

-- ── helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.err(p_uid uuid, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_uid);
  execute p_sql;
  reset role;
  return 'ok';
exception when others then
  reset role;
  return split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.val(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_uid);
  execute p_sql into v;
  reset role;
  return coalesce(v, '<null>');
exception when others then
  reset role;
  return 'error ' || sqlerrm;
end $$;
create function pg_temp.send(p_from uuid, p_to uuid, p_qty numeric) returns text language sql as $$
  select format($q$ select public.send_stock_transfer(jsonb_build_object('warehouse_id', %L, 'to_warehouse_id', %L),
                     jsonb_build_array(jsonb_build_object('item_id', '28860000-0000-0000-0000-000000001001', 'quantity', %s)))::text $q$, p_from, p_to, p_qty) $$;
create function pg_temp.recv(p_transfer uuid, p_counted numeric) returns text language sql as $$
  select format($q$ select public.receive_stock_transfer(%L, (select jsonb_agg(jsonb_build_object('line_id', l.id, 'counted', %s, 'accepted', %s))
                     from public.stock_transfer_lines l where l.transfer_id = %L)) $q$, p_transfer, p_counted, p_counted, p_transfer) $$;
create function pg_temp.bal(p_wh uuid) returns text language sql as $$
  select coalesce((select qty_on_hand::numeric(14,0)::text from public.stock_balances
                    where warehouse_id = p_wh and item_id = '28860000-0000-0000-0000-000000001001'), '0') $$;

-- the Admin stocks the store and sends three deliveries
select pg_temp.val('28860000-0000-0000-0000-0000000000a1', $$ select public.create_stock_document(
  jsonb_build_object('kind', 'receive', 'warehouse_id', '28860000-0000-0000-0000-000000002001'),
  jsonb_build_array(jsonb_build_object('item_id', '28860000-0000-0000-0000-000000001001', 'quantity', 100, 'unit_cost', 4)), true)::text $$);
select set_config('ss.t1', pg_temp.val('28860000-0000-0000-0000-0000000000a1', pg_temp.send('28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-000000002002', 10)), true);
select set_config('ss.t2', pg_temp.val('28860000-0000-0000-0000-0000000000a1', pg_temp.send('28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-000000002003', 10)), true);
select set_config('ss.t3', pg_temp.val('28860000-0000-0000-0000-0000000000a1', pg_temp.send('28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-000000002002', 5)), true);
select ok(current_setting('ss.t1') ~ '^[0-9a-f-]{36}$' and current_setting('ss.t3') ~ '^[0-9a-f-]{36}$', 'fixture: the Admin sent the deliveries');

-- ── the delivery shortfall: the supervisor counts, the keeper resolves ───────────────────────────────────────────────────
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.recv(current_setting('ss.t1')::uuid, 9)), 'ok',
  'S1 the supervisor counts a delivery to their work order''s site, 9 of 10');                                -- mut:ss_receive_arm
select is((select status from stock_transfers where id = current_setting('ss.t1')::uuid), 'Received',
  'S1 the shortfall of 1 stays open on the delivery');
select is(pg_temp.bal('28860000-0000-0000-0000-000000002002'), '9', 'S1 the site holds the 9 that arrived');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', format($$ select public.resolve_stock_transfer_shortfall(%L, 'returned') $$,
  (select id from stock_transfer_lines where transfer_id = current_setting('ss.t1')::uuid))), 'STK_NOT_KEEPER',
  'S1 the supervisor cannot settle the shortfall: the keeper does');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a4', format($$ select public.resolve_stock_transfer_shortfall(%L, 'returned') $$,
  (select id from stock_transfer_lines where transfer_id = current_setting('ss.t1')::uuid))), 'ok',
  'S1 the keeper settles the shortfall');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.recv(current_setting('ss.t2')::uuid, 10)), 'STK_NOT_RECEIVER',
  'S1 the supervisor cannot count a delivery to another work order''s site');                                  -- mut:ss_scope
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a3', pg_temp.recv(current_setting('ss.t3')::uuid, 5)), 'STK_NOT_RECEIVER',
  'S1 an unkeyed Engineer responsible for the work order cannot count its delivery');                          -- mut:ss_held
select isnt(pg_temp.err('28860000-0000-0000-0000-0000000000b1', pg_temp.recv(current_setting('ss.t3')::uuid, 5)), 'ok',
  'S1 another organisation''s supervisor cannot count the delivery');
select is((select status from stock_transfers where id = current_setting('ss.t3')::uuid), 'Sent', 'S1 the refused delivery is still waiting');

-- ── the return: the supervisor sends leftover material, the destination's keeper receives it ─────────────────────────────
select set_config('ss.r1', pg_temp.val('28860000-0000-0000-0000-0000000000a2',
  pg_temp.send('28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-000000002001', 3)), true);
select ok(current_setting('ss.r1') ~ '^[0-9a-f-]{36}$', 'S1 the supervisor sends 3 back from their site to the store');   -- mut:ss_send_arm
select is(pg_temp.bal('28860000-0000-0000-0000-000000002002'), '6', 'S1 the 3 left the site');
select isnt(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.recv(current_setting('ss.r1')::uuid, 3)), 'ok',
  'S1 the supervisor cannot receive their own return');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a4', pg_temp.recv(current_setting('ss.r1')::uuid, 3)), 'ok',
  'S1 the store''s keeper receives the return');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2',
  pg_temp.send('28860000-0000-0000-0000-000000002003', '28860000-0000-0000-0000-000000002001', 1)), 'error STK_NOT_KEEPER: you do not keep this warehouse',
  'S1 the supervisor cannot send from another work order''s site');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a3',
  pg_temp.send('28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-000000002001', 1)), 'error STK_NOT_KEEPER: you do not keep this warehouse',
  'S1 an unkeyed Engineer responsible for the work order cannot send from its site');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2', $$ select public.stock_my_supervised_sites()::text $$),
  '{28860000-0000-0000-0000-000000002002}', 'S1 the send screen lists the supervisor''s own site only');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a3', $$ select public.stock_my_supervised_sites()::text $$),
  '{}', 'S1 an unkeyed Engineer supervises no site');

-- ── daily-report validation by default ───────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a4', $$ select public.dsr_validate('28860000-0000-0000-0000-000000000601') $$),
  'you cannot validate site reports on this project', 'S1 a member holding another key does not validate');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_validate('28860000-0000-0000-0000-000000000601') $$),
  'ok', 'S1 the supervisor validates the quantity surveyor''s report');                                         -- mut:ss_dsr_default
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_validate('28860000-0000-0000-0000-000000000602') $$),
  'the author of a report cannot validate it', 'S1 the supervisor never validates their own report');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a1',
  $$ select (public.get_dsr_validation_route('28860000-0000-0000-0000-000000000602')->'validate_roles')::text $$),
  '["quantity_surveyor"]', 'S1 the route for the supervisor''s own report names the other validators, not the author''s key');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000c1',
  $$ select (public.get_dsr_validation_route('28860000-0000-0000-0000-000000000603')->'validate_roles')::text $$),
  '["quantity_surveyor"]', 'S1 the route does not name the site supervisor for an organisation with no key holder');  -- mut:ss_route_held
select is(pg_temp.val('28860000-0000-0000-0000-0000000000b1', $$ select count(*)::text from public.dsr_validation_queue() $$),
  '0', 'S1 another organisation''s supervisor sees none of these reports');

select * from finish();
rollback;
