-- 2886_site_supervisor_site_stock.test.sql. Migration under test: 2886_site_supervisor_site_stock.sql.
-- The supervisor files, the keeper posts. The site supervisor counts a delivery to the site of a work order they supervise; the
-- keeper (or the named receiver) posts it, and only a location with no keeper takes the supervisor's count as the receipt. The
-- supervisor sends leftover only from a site with no keeper (out of a kept site the keeper sends), only to a kept location and its
-- keeper, and never settles a shortfall on their own send. As a default
-- validator the supervisor validates, returns and corrects other people's reports on the work orders they supervise only.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:ss_receive_arm ......... 'S1 the supervisor counts a delivery to their work order''s site, 9 of 10'
--   mut:ss_files_only .......... 'S1 the supervisor''s count posts nothing where the site has a keeper'
--   mut:ss_count_once .......... 'S1 the supervisor counts a delivery once'
--   mut:ss_scope ............... (drop the work-order test) 'S1 the supervisor cannot count a delivery to another work order''s site'
--   mut:ss_send_arm ............ 'S1 the supervisor sends 3 back from their keeperless site to the store'
--   mut:ss_send_unkept_source .. 'S1 out of a site that has a keeper, the keeper sends: the supervisor cannot'
--   mut:ss_keeper_level ........ 'S1 a site an unkeyed member at the storekeeper level works on has a keeper (2825''s level default)'
--   mut:ss_send_receiver ....... 'S1 the supervisor cannot name a receiver who does not keep the destination'
--   mut:ss_send_kept ........... 'S1 the supervisor cannot send to a location with no keeper'
--   mut:ss_sender_settles ...... 'S1 the supervisor cannot settle the shortfall on their own send'
--   mut:ss_dsr_default ......... 'S1 the supervisor validates the quantity surveyor''s report on their work order'
--   mut:ss_dsr_wo_scope ........ 'S1 the supervisor does not validate a report on a work order they do not supervise'
--   mut:ss_dsr_return .......... 'S1 the supervisor returns a report on their work order'
--   mut:ss_dsr_correct ......... 'S1 the supervisor corrects a validated report on their work order'
--   mut:ss_dsr_queue ........... 'S1 the supervisor''s queue lists the two reports of others on their work order'
--   mut:ss_queue_per_wo ........ (group my_waiting_decisions' reports by project only) 'S1 the needs-you list holds the same two reports'
--   mut:ss_dsr_default_only .... 'S1 an Admin list that leaves the key out leaves the supervisor out'
--   mut:ss_route_held .......... 'S1 the route does not name the site supervisor for an organisation with no key holder'
begin;
create extension if not exists pgtap;
select plan(71);

-- ── fixtures ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- org A: two-step, every location names its keeper, a storekeeper key holder. org B: another organisation's supervisor.
-- org C: no key holders (the route). org D: two-step, no storekeeper key holder; only its store names a keeper, the yard and the
-- supervisor's site have none, one site is kept by its level default (an unkeyed Engineer on its work order).
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('28860000-0000-0000-0000-00000000000a', 'SS Org',    'IDR', 'UTC', true),
  ('28860000-0000-0000-0000-00000000000b', 'SS Other',  'IDR', 'UTC', true),
  ('28860000-0000-0000-0000-00000000000c', 'SS Plain',  'IDR', 'UTC', true),
  ('28860000-0000-0000-0000-00000000000d', 'SS Unkept', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('28860000-0000-0000-0000-0000000000a1', 'ss-admin@example.com'),
  ('28860000-0000-0000-0000-0000000000a2', 'ss-sup@example.com'),
  ('28860000-0000-0000-0000-0000000000a3', 'ss-eng@example.com'),
  ('28860000-0000-0000-0000-0000000000a4', 'ss-keeper@example.com'),
  ('28860000-0000-0000-0000-0000000000a5', 'ss-qs@example.com'),
  ('28860000-0000-0000-0000-0000000000b1', 'ss-other-sup@example.com'),
  ('28860000-0000-0000-0000-0000000000c1', 'ss-plain-admin@example.com'),
  ('28860000-0000-0000-0000-0000000000c2', 'ss-plain-author@example.com'),
  ('28860000-0000-0000-0000-0000000000c3', 'ss-plain-eng@example.com'),
  ('28860000-0000-0000-0000-0000000000d1', 'ss-unkept-admin@example.com'),
  ('28860000-0000-0000-0000-0000000000d2', 'ss-unkept-sup@example.com'),
  ('28860000-0000-0000-0000-0000000000d3', 'ss-unkept-eng@example.com'),
  ('28860000-0000-0000-0000-0000000000d4', 'ss-unkept-keeper@example.com'),
  ('28860000-0000-0000-0000-0000000000a6', 'ss-field@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('28860000-0000-0000-0000-0000000000a1', '28860000-0000-0000-0000-00000000000a', 'SS Admin',   'ss-admin@example.com',   'Admin',    'active', null),
  ('28860000-0000-0000-0000-0000000000a2', '28860000-0000-0000-0000-00000000000a', 'SS Sup',     'ss-sup@example.com',     'Engineer', 'active', 'site_supervisor'),
  ('28860000-0000-0000-0000-0000000000a3', '28860000-0000-0000-0000-00000000000a', 'SS Eng',     'ss-eng@example.com',     'Engineer', 'active', null),
  ('28860000-0000-0000-0000-0000000000a4', '28860000-0000-0000-0000-00000000000a', 'SS Keeper',  'ss-keeper@example.com',  'Engineer', 'active', 'storekeeper'),
  ('28860000-0000-0000-0000-0000000000a5', '28860000-0000-0000-0000-00000000000a', 'SS QS',      'ss-qs@example.com',      'Engineer', 'active', 'quantity_surveyor'),
  ('28860000-0000-0000-0000-0000000000b1', '28860000-0000-0000-0000-00000000000b', 'SS Other',   'ss-other-sup@example.com', 'Engineer', 'active', 'site_supervisor'),
  ('28860000-0000-0000-0000-0000000000c1', '28860000-0000-0000-0000-00000000000c', 'SS P Admin', 'ss-plain-admin@example.com', 'Admin', 'active', null),
  ('28860000-0000-0000-0000-0000000000c2', '28860000-0000-0000-0000-00000000000c', 'SS P Auth',  'ss-plain-author@example.com', 'Engineer', 'active', null),
  ('28860000-0000-0000-0000-0000000000c3', '28860000-0000-0000-0000-00000000000c', 'SS P Eng',   'ss-plain-eng@example.com', 'Engineer', 'active', null),
  ('28860000-0000-0000-0000-0000000000d1', '28860000-0000-0000-0000-00000000000d', 'SS U Admin', 'ss-unkept-admin@example.com', 'Admin', 'active', null),
  ('28860000-0000-0000-0000-0000000000d2', '28860000-0000-0000-0000-00000000000d', 'SS U Sup',   'ss-unkept-sup@example.com', 'Engineer', 'active', 'site_supervisor'),
  ('28860000-0000-0000-0000-0000000000d3', '28860000-0000-0000-0000-00000000000d', 'SS U Eng',   'ss-unkept-eng@example.com', 'Engineer', 'active', null),
  ('28860000-0000-0000-0000-0000000000d4', '28860000-0000-0000-0000-00000000000d', 'SS U Keeper', 'ss-unkept-keeper@example.com', 'Engineer', 'active', 'safety_officer'),
  ('28860000-0000-0000-0000-0000000000a6', '28860000-0000-0000-0000-00000000000a', 'SS Field',   'ss-field@example.com',   'Engineer', 'active', 'field_user');
insert into projects (id, org_id, name, status) values
  ('28860000-0000-0000-0000-0000000000e1', '28860000-0000-0000-0000-00000000000a', 'SS Job', 'Ongoing Project'),
  ('28860000-0000-0000-0000-0000000000e3', '28860000-0000-0000-0000-00000000000c', 'SS Plain Job', 'Ongoing Project'),
  ('28860000-0000-0000-0000-0000000000e4', '28860000-0000-0000-0000-00000000000d', 'SS Unkept Job', 'Ongoing Project');
insert into stock_units (id, org_id, code, name, whole_only) values
  ('28860000-0000-0000-0000-0000000000d1', '28860000-0000-0000-0000-00000000000a', 'pc', 'Piece', false),
  ('28860000-0000-0000-0000-0000000000d4', '28860000-0000-0000-0000-00000000000d', 'pc', 'Piece', false);
insert into stock_items (id, org_id, code, name, unit_id) values
  ('28860000-0000-0000-0000-000000001001', '28860000-0000-0000-0000-00000000000a', 'SS-PIPE', 'Pipe', '28860000-0000-0000-0000-0000000000d1'),
  ('28860000-0000-0000-0000-000000001004', '28860000-0000-0000-0000-00000000000d', 'SS-PIPE', 'Pipe', '28860000-0000-0000-0000-0000000000d4');
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-00000000000a', 'SS-CEN', 'Central', 'central', null),
  ('28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-00000000000a', 'SS-S1',  'Site one', 'site', '28860000-0000-0000-0000-0000000000e1'),
  ('28860000-0000-0000-0000-000000002003', '28860000-0000-0000-0000-00000000000a', 'SS-S2',  'Site two', 'site', '28860000-0000-0000-0000-0000000000e1'),
  ('28860000-0000-0000-0000-000000002041', '28860000-0000-0000-0000-00000000000d', 'SS-UC',  'Unkept store', 'central', null),
  ('28860000-0000-0000-0000-000000002042', '28860000-0000-0000-0000-00000000000d', 'SS-US',  'Unkept site', 'site', '28860000-0000-0000-0000-0000000000e4'),
  ('28860000-0000-0000-0000-000000002043', '28860000-0000-0000-0000-00000000000d', 'SS-UY',  'Unkept yard', 'central', null),
  ('28860000-0000-0000-0000-000000002044', '28860000-0000-0000-0000-00000000000d', 'SS-UL',  'Level site', 'site', '28860000-0000-0000-0000-0000000000e4'),
  ('28860000-0000-0000-0000-000000002045', '28860000-0000-0000-0000-00000000000d', 'SS-UB',  'Bare site', 'site', '28860000-0000-0000-0000-0000000000e4');
insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-0000000000a4'),
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-0000000000a4'),
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000002003', '28860000-0000-0000-0000-0000000000a4'),
  ('28860000-0000-0000-0000-00000000000d', '28860000-0000-0000-0000-000000002041', '28860000-0000-0000-0000-0000000000d4');
-- WO 1: the unkeyed Engineer is its responsible person; the supervisor controls a crew rostered on it today. WO 2: nobody's.
-- WO 4 (org D): the supervisor is its responsible person. WO 5 (org D): the unkeyed Engineer is, so its site is kept by level.
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, responsible_person_id, site_warehouse_id) values
  ('28860000-0000-0000-0000-000000000401', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1', 'SS WO one', 'Issued', 0, 'exclusive', 0,
   '28860000-0000-0000-0000-0000000000a3', '28860000-0000-0000-0000-000000002002'),
  ('28860000-0000-0000-0000-000000000402', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1', 'SS WO two', 'Issued', 0, 'exclusive', 0,
   null, '28860000-0000-0000-0000-000000002003'),
  ('28860000-0000-0000-0000-000000000403', '28860000-0000-0000-0000-00000000000c', '28860000-0000-0000-0000-0000000000e3', 'SS plain WO', 'Issued', 0, 'exclusive', 0, null, null),
  ('28860000-0000-0000-0000-000000000404', '28860000-0000-0000-0000-00000000000d', '28860000-0000-0000-0000-0000000000e4', 'SS unkept WO', 'Issued', 0, 'exclusive', 0,
   '28860000-0000-0000-0000-0000000000d2', '28860000-0000-0000-0000-000000002042'),
  ('28860000-0000-0000-0000-000000000405', '28860000-0000-0000-0000-00000000000d', '28860000-0000-0000-0000-0000000000e4', 'SS level WO', 'Issued', 0, 'exclusive', 0,
   '28860000-0000-0000-0000-0000000000d3', '28860000-0000-0000-0000-000000002044');
insert into crews (id, org_id, code, name, field_controller_id) values
  ('28860000-0000-0000-0000-000000000501', '28860000-0000-0000-0000-00000000000a', 'SS-K', 'SS crew', '28860000-0000-0000-0000-0000000000a2');
insert into work_order_crews (org_id, work_order_id, crew_id, valid_from) values
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000000401', '28860000-0000-0000-0000-000000000501',
   public.native_org_today('28860000-0000-0000-0000-00000000000a') - 5);
update organizations set stock_transfer_mode = 'two_step'
 where id in ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-00000000000d');

-- daily reports: the QS's on WO 1 (601, 605) and on WO 2 (604), the supervisor's own on WO 1 (602), one in org C (603)
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at) values
  ('28860000-0000-0000-0000-000000000601', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1',
   '28860000-0000-0000-0000-000000000401', current_date - 1, '28860000-0000-0000-0000-0000000000a5', 'submitted', now()),
  ('28860000-0000-0000-0000-000000000602', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1',
   '28860000-0000-0000-0000-000000000401', current_date - 2, '28860000-0000-0000-0000-0000000000a2', 'submitted', now()),
  ('28860000-0000-0000-0000-000000000603', '28860000-0000-0000-0000-00000000000c', '28860000-0000-0000-0000-0000000000e3',
   '28860000-0000-0000-0000-000000000403', current_date - 1, '28860000-0000-0000-0000-0000000000c2', 'submitted', now()),
  ('28860000-0000-0000-0000-000000000604', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1',
   '28860000-0000-0000-0000-000000000402', current_date - 1, '28860000-0000-0000-0000-0000000000a5', 'submitted', now()),
  ('28860000-0000-0000-0000-000000000605', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1',
   '28860000-0000-0000-0000-000000000401', current_date - 3, '28860000-0000-0000-0000-0000000000a5', 'submitted', now());
insert into storage.objects (bucket_id, name, owner) values
  ('site-report-photos', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000601/28860000-0000-0000-0000-0000000006f1/form.jpg', '28860000-0000-0000-0000-0000000000a5'),
  ('site-report-photos', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000602/28860000-0000-0000-0000-0000000006f2/form.jpg', '28860000-0000-0000-0000-0000000000a2'),
  ('site-report-photos', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000604/28860000-0000-0000-0000-0000000006f4/form.jpg', '28860000-0000-0000-0000-0000000000a5');
insert into dsr_photos (org_id, report_id, kind, file_path) values
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000000601', 'paper_form', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000601/28860000-0000-0000-0000-0000000006f1/form.jpg'),
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000000602', 'paper_form', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000602/28860000-0000-0000-0000-0000000006f2/form.jpg'),
  ('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-000000000604', 'paper_form', '28860000-0000-0000-0000-00000000000a/28860000-0000-0000-0000-000000000604/28860000-0000-0000-0000-0000000006f4/form.jpg');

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
-- a send (p_recv names a receiver, or null) and its id or error
create function pg_temp.send(p_from uuid, p_to uuid, p_qty numeric, p_recv uuid default null,
                             p_item uuid default '28860000-0000-0000-0000-000000001001') returns text language sql as $$
  select format($q$ select public.send_stock_transfer(jsonb_strip_nulls(jsonb_build_object('warehouse_id', %L, 'to_warehouse_id', %L, 'to_user_id', %L)),
                     jsonb_build_array(jsonb_build_object('item_id', %L, 'quantity', %s)))::text $q$, p_from, p_to, p_recv, p_item, p_qty) $$;
create function pg_temp.recv(p_transfer uuid, p_counted numeric) returns text language sql as $$
  select format($q$ select public.receive_stock_transfer(%L, (select jsonb_agg(jsonb_build_object('line_id', l.id, 'counted', %s, 'accepted', %s))
                     from public.stock_transfer_lines l where l.transfer_id = %L)) $q$, p_transfer, p_counted, p_counted, p_transfer) $$;
create function pg_temp.settle(p_transfer uuid, p_how text) returns text language sql as $$
  select format($q$ select public.resolve_stock_transfer_shortfall(%L, %L) $q$,
                (select id from public.stock_transfer_lines where transfer_id = p_transfer), p_how) $$;
create function pg_temp.bal(p_wh uuid) returns text language sql as $$
  select coalesce((select sum(qty_on_hand)::numeric(14,0)::text from public.stock_balances where warehouse_id = p_wh), '0') $$;
create function pg_temp.status(p_transfer text) returns text language sql as $$
  select status from public.stock_transfers where id = p_transfer::uuid $$;

-- the Admins stock their stores and send the deliveries
select pg_temp.val('28860000-0000-0000-0000-0000000000a1', $$ select public.create_stock_document(
  jsonb_build_object('kind', 'receive', 'warehouse_id', '28860000-0000-0000-0000-000000002001'),
  jsonb_build_array(jsonb_build_object('item_id', '28860000-0000-0000-0000-000000001001', 'quantity', 100, 'unit_cost', 4)), true)::text $$);
select pg_temp.val('28860000-0000-0000-0000-0000000000d1', $$ select public.create_stock_document(
  jsonb_build_object('kind', 'receive', 'warehouse_id', '28860000-0000-0000-0000-000000002041'),
  jsonb_build_array(jsonb_build_object('item_id', '28860000-0000-0000-0000-000000001004', 'quantity', 100, 'unit_cost', 4)), true)::text $$);
select set_config('ss.t1', pg_temp.val('28860000-0000-0000-0000-0000000000a1', pg_temp.send('28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-000000002002', 10)), true);
select set_config('ss.t2', pg_temp.val('28860000-0000-0000-0000-0000000000a1', pg_temp.send('28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-000000002003', 10)), true);
select set_config('ss.t3', pg_temp.val('28860000-0000-0000-0000-0000000000a1', pg_temp.send('28860000-0000-0000-0000-000000002001', '28860000-0000-0000-0000-000000002002', 5)), true);
-- org D: one delivery with no receiver named, one addressed to the unkeyed Engineer
select set_config('ss.d1', pg_temp.val('28860000-0000-0000-0000-0000000000d1', pg_temp.send('28860000-0000-0000-0000-000000002041', '28860000-0000-0000-0000-000000002042', 10,
  null, '28860000-0000-0000-0000-000000001004')), true);
select set_config('ss.d2', pg_temp.val('28860000-0000-0000-0000-0000000000d1', pg_temp.send('28860000-0000-0000-0000-000000002041', '28860000-0000-0000-0000-000000002042', 4,
  '28860000-0000-0000-0000-0000000000d3', '28860000-0000-0000-0000-000000001004')), true);
select ok(current_setting('ss.t1') ~ '^[0-9a-f-]{36}$' and current_setting('ss.t3') ~ '^[0-9a-f-]{36}$'
          and current_setting('ss.d1') ~ '^[0-9a-f-]{36}$' and current_setting('ss.d2') ~ '^[0-9a-f-]{36}$', 'fixture: the Admins sent the deliveries');

-- ── a delivery to a kept site: the supervisor files the count, the keeper posts ──────────────────────────────────────────
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.recv(current_setting('ss.t1')::uuid, 9)), 'ok',
  'S1 the supervisor counts a delivery to their work order''s site, 9 of 10');                                -- mut:ss_receive_arm
select is(pg_temp.status(current_setting('ss.t1')), 'Sent', 'S1 the supervisor''s count posts nothing where the site has a keeper');   -- mut:ss_files_only
select is(pg_temp.bal('28860000-0000-0000-0000-000000002002'), '0', 'S1 nothing reached the site''s stock on the supervisor''s count');
select is((select c.counts->0->>'counted' from stock_transfer_site_counts c where c.transfer_id = current_setting('ss.t1')::uuid
            and c.counted_by = '28860000-0000-0000-0000-0000000000a2'), '9', 'S1 the supervisor''s count of 9 is on record for the keeper');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.recv(current_setting('ss.t1')::uuid, 9)), 'STK_NOT_RECEIVER',
  'S1 the supervisor counts a delivery once');                                                                 -- mut:ss_count_once
select ok(pg_temp.val('28860000-0000-0000-0000-0000000000a4', $$ select string_agg(record_id::text, ',') from public.my_waiting_decisions() where kind = 'transfer_receipt' $$)
  like '%' || current_setting('ss.t1') || '%', 'S1 the counted delivery waits in the keeper''s list');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a4', pg_temp.recv(current_setting('ss.t1')::uuid, 9)), 'ok', 'S1 the site''s keeper receives the delivery');
select is(pg_temp.status(current_setting('ss.t1')) || ' ' || pg_temp.bal('28860000-0000-0000-0000-000000002002'), 'Received 9',
  'S1 the keeper''s receipt posts the 9 and the shortfall of 1 stays open');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.settle(current_setting('ss.t1')::uuid, 'returned')), 'STK_NOT_KEEPER',
  'S1 the supervisor cannot settle the delivery''s shortfall');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a4', pg_temp.settle(current_setting('ss.t1')::uuid, 'returned')), 'ok', 'S1 the keeper settles the shortfall');

-- ── who may count at all ─────────────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.recv(current_setting('ss.t2')::uuid, 10)), 'STK_NOT_RECEIVER',
  'S1 the supervisor cannot count a delivery to another work order''s site');                                  -- mut:ss_scope
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a3', pg_temp.recv(current_setting('ss.t3')::uuid, 5)), 'STK_NOT_RECEIVER',
  'S1 an unkeyed Engineer responsible for the work order cannot count its delivery');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000b1', pg_temp.recv(current_setting('ss.t3')::uuid, 5)), 'STK_NOT_FOUND',
  'S1 another organisation''s supervisor cannot count the delivery');
update profiles set status = 'disabled' where id = '28860000-0000-0000-0000-0000000000a2';
select ok(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.recv(current_setting('ss.t3')::uuid, 5)) like 'your account is not an active member of this organisation%',
  'S1 an inactive supervisor cannot count: refused as not an active member');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a1', $$ select public.dsr_supervisor_validates_wo('28860000-0000-0000-0000-00000000000a',
  '28860000-0000-0000-0000-0000000000a2', '28860000-0000-0000-0000-000000000401')::text $$), 'error permission denied for function dsr_supervisor_validates_wo',
  'S1 the validator rule is internal: no signed-in caller runs it');
select is((select public.dsr_supervisor_validates_wo('28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000a2',
  '28860000-0000-0000-0000-000000000401')), false, 'S1 an inactive supervisor validates nothing');
update profiles set status = 'active' where id = '28860000-0000-0000-0000-0000000000a2';
update work_order_crews set valid_to = public.native_org_today('28860000-0000-0000-0000-00000000000a') - 1
 where crew_id = '28860000-0000-0000-0000-000000000501';
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', pg_temp.recv(current_setting('ss.t3')::uuid, 5)), 'STK_NOT_RECEIVER',
  'S1 once the crew''s roster on the work order ended, the supervisor cannot count its delivery');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_validate('28860000-0000-0000-0000-000000000601') $$),
  'you cannot validate site reports on this project', 'S1 once the roster ended, the supervisor does not validate the work order''s reports');
update work_order_crews set valid_to = null where crew_id = '28860000-0000-0000-0000-000000000501';
select is(pg_temp.status(current_setting('ss.t3')), 'Sent', 'S1 the refused delivery is still waiting');

-- ── org D: the site has no keeper ────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d2', pg_temp.recv(current_setting('ss.d2')::uuid, 4)), 'ok',
  'S1 the supervisor counts a delivery addressed to someone else');
select is(pg_temp.status(current_setting('ss.d2')), 'Sent', 'S1 a delivery addressed to another receiver waits for them after the supervisor''s count');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d3', pg_temp.recv(current_setting('ss.d2')::uuid, 4)), 'ok', 'S1 the named receiver receives it');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d2', pg_temp.recv(current_setting('ss.d1')::uuid, 9)), 'ok',
  'S1 the supervisor counts a delivery to a site with no keeper and no named receiver, 9 of 10');
select is(pg_temp.status(current_setting('ss.d1')) || ' ' || pg_temp.bal('28860000-0000-0000-0000-000000002042'), 'Received 13',
  'S1 where the site has no keeper at all, the supervisor''s count is the receipt');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d2', pg_temp.settle(current_setting('ss.d1')::uuid, 'delivered')), 'STK_NOT_KEEPER',
  'S1 the shortfall on the supervisor''s receipt waits for a keeper or an Admin');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d1', pg_temp.settle(current_setting('ss.d1')::uuid, 'returned')), 'ok',
  'S1 the Admin settles it');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d2', $$ select public.receive_stock_transfer(gen_random_uuid(), '[]'::jsonb,
  jsonb_build_object('stage', 'receive')) $$), 'STK_NOT_FOUND', 'fixture: an unknown delivery is refused');

-- ── the send: out of a kept site the keeper sends; from a keeperless site the supervisor sends to a kept location ──────
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2',
  pg_temp.send('28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-000000002001', 1)), 'error STK_NOT_KEEPER: you do not keep this warehouse',
  'S1 out of a site that has a keeper, the keeper sends: the supervisor cannot');                              -- mut:ss_send_unkept_source
select is(pg_temp.val('28860000-0000-0000-0000-0000000000d2',
  pg_temp.send('28860000-0000-0000-0000-000000002042', '28860000-0000-0000-0000-000000002043', 1, null, '28860000-0000-0000-0000-000000001004')),
  'error STK_NO_KEEPER: send it to a location that has a keeper: that keeper receives it',
  'S1 the supervisor cannot send to a location with no keeper');                                               -- mut:ss_send_kept
select is(pg_temp.val('28860000-0000-0000-0000-0000000000d2',
  pg_temp.send('28860000-0000-0000-0000-000000002042', '28860000-0000-0000-0000-000000002041', 1, '28860000-0000-0000-0000-0000000000d3', '28860000-0000-0000-0000-000000001004')),
  'error STK_RECEIVER_NOT_KEEPER: name the destination''s keeper as the receiver, or leave it to them',
  'S1 the supervisor cannot name a receiver who does not keep the destination');                               -- mut:ss_send_receiver
select set_config('ss.r1', pg_temp.val('28860000-0000-0000-0000-0000000000d2',
  pg_temp.send('28860000-0000-0000-0000-000000002042', '28860000-0000-0000-0000-000000002041', 3, null, '28860000-0000-0000-0000-000000001004')), true);
select ok(current_setting('ss.r1') ~ '^[0-9a-f-]{36}$', 'S1 the supervisor sends 3 back from their keeperless site to the store');   -- mut:ss_send_arm
select set_config('ss.r2', pg_temp.val('28860000-0000-0000-0000-0000000000d2',
  pg_temp.send('28860000-0000-0000-0000-000000002042', '28860000-0000-0000-0000-000000002041', 1, '28860000-0000-0000-0000-0000000000d4', '28860000-0000-0000-0000-000000001004')), true);
select ok(current_setting('ss.r2') ~ '^[0-9a-f-]{36}$', 'S1 the supervisor may name the store''s keeper as the receiver');
select is(pg_temp.bal('28860000-0000-0000-0000-000000002042'), '9', 'S1 the 4 left the site');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d2', pg_temp.recv(current_setting('ss.r1')::uuid, 3)), 'STK_NOT_RECEIVER',
  'S1 the supervisor cannot receive their own return');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d4', pg_temp.recv(current_setting('ss.r1')::uuid, 2)), 'ok',
  'S1 the store''s keeper receives the return, 2 of 3');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d2', pg_temp.settle(current_setting('ss.r1')::uuid, 'returned')), 'STK_NOT_KEEPER',
  'S1 the supervisor cannot settle the shortfall on their own send');                                          -- mut:ss_sender_settles
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d2', pg_temp.settle(current_setting('ss.r1')::uuid, 'delivered')), 'STK_NOT_KEEPER',
  'S1 nor mark it delivered');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000d4', pg_temp.settle(current_setting('ss.r1')::uuid, 'returned')), 'ok',
  'S1 the keeper settles the return''s shortfall');
select is(pg_temp.bal('28860000-0000-0000-0000-000000002042'), '10', 'S1 the site holds 9 plus the 1 the keeper sent back');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2',
  pg_temp.send('28860000-0000-0000-0000-000000002003', '28860000-0000-0000-0000-000000002001', 1)), 'error STK_NOT_KEEPER: you do not keep this warehouse',
  'S1 the supervisor cannot send from another work order''s site');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a3',
  pg_temp.send('28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-000000002001', 1)), 'error STK_NOT_KEEPER: you do not keep this warehouse',
  'S1 an unkeyed Engineer responsible for the work order cannot send from its site');
select is(split_part(pg_temp.val('28860000-0000-0000-0000-0000000000b1',
  pg_temp.send('28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-000000002001', 1)), ':', 1), 'error STK_TWO_STEP_OFF',
  'S1 another organisation''s supervisor cannot send from the site');
update organizations set stock_transfer_mode = 'two_step' where id = '28860000-0000-0000-0000-00000000000b';
select is(split_part(pg_temp.val('28860000-0000-0000-0000-0000000000b1',
  pg_temp.send('28860000-0000-0000-0000-000000002002', '28860000-0000-0000-0000-000000002001', 1)), ':', 1), 'error STK_NOT_FOUND',
  'S1 another organisation''s supervisor cannot send from the site even with two-step transfers on');
select is(pg_temp.bal('28860000-0000-0000-0000-000000002002'), '9', 'S1 the refused sends moved nothing from the kept site');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2', $$ select public.stock_my_supervised_sites()::text $$),
  '{28860000-0000-0000-0000-000000002002}', 'S1 the send screen lists the supervisor''s own site only');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a3', $$ select public.stock_my_supervised_sites()::text $$),
  '{}', 'S1 an unkeyed Engineer supervises no site');

-- ── which locations have a keeper ────────────────────────────────────────────────────────────────────────────────────────
select is(public.stock_location_has_keeper('28860000-0000-0000-0000-00000000000d', '28860000-0000-0000-0000-000000002044'), true,
  'S1 a site an unkeyed member at the storekeeper level works on has a keeper (2825''s level default)');   -- mut:ss_keeper_level
select is(public.stock_location_has_keeper('28860000-0000-0000-0000-00000000000d', '28860000-0000-0000-0000-000000002045'), false, 'S1 a site nobody keeps has no keeper');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000d2', $$ select public.stock_kept_locations()::text $$),
  '{28860000-0000-0000-0000-000000002041,28860000-0000-0000-0000-000000002044}', 'S1 the send screen learns which of its organisation''s locations have a keeper');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000b1', $$ select public.stock_kept_locations()::text $$),
  '{}', 'S1 another organisation''s member learns none of them');

-- ── the site count record: read inside the organisation only, written by the receipt only ───────────────────────────────
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a4', $$ select count(*)::text from public.stock_transfer_site_counts $$), '1',
  'S1 the keeper reads the supervisor''s count on record');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000b1', $$ select count(*)::text from public.stock_transfer_site_counts $$), '0',
  'S1 another organisation''s member reads no site count');
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a6', $$ select count(*)::text from public.stock_transfer_site_counts $$), '0',
  'S1 a field account reads no site count of a delivery not addressed to it');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', format($$ insert into public.stock_transfer_site_counts (org_id, transfer_id, counted_by, counts)
  values ('28860000-0000-0000-0000-00000000000a', %L, '28860000-0000-0000-0000-0000000000a2', '[{}]') $$, current_setting('ss.t3'))),
  'permission denied for table stock_transfer_site_counts', 'S1 nobody writes a site count directly');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ update public.stock_transfer_site_counts set counts = '[{}]' $$),
  'permission denied for table stock_transfer_site_counts', 'S1 nobody changes a site count');
set local role anon;
select throws_ok($$ select count(*) from public.stock_transfer_site_counts $$, '42501', null, 'S1 an anonymous caller reads no site count');
reset role;

-- ── daily-report validation by default: on the supervisor's work orders only ─────────────────────────────────────────────
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2', $$ select string_agg(report_id::text, ',' order by report_id) from public.dsr_validation_queue() $$),
  '28860000-0000-0000-0000-000000000601,28860000-0000-0000-0000-000000000605',
  'S1 the supervisor''s queue lists the two reports of others on their work order');                          -- mut:ss_dsr_queue
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2', $$ select count(*)::text from public.my_waiting_decisions() where kind = 'daily_report' $$),
  '2', 'S1 the needs-you list holds the same two reports');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a4', $$ select public.dsr_validate('28860000-0000-0000-0000-000000000601') $$),
  'you cannot validate site reports on this project', 'S1 a member holding another key does not validate');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_validate('28860000-0000-0000-0000-000000000604') $$),
  'you cannot validate site reports on this project', 'S1 the supervisor does not validate a report on a work order they do not supervise');   -- mut:ss_dsr_wo_scope
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_return('28860000-0000-0000-0000-000000000604', 'redo') $$),
  'you cannot return this report', 'S1 nor return it');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_validate('28860000-0000-0000-0000-000000000601') $$),
  'ok', 'S1 the supervisor validates the quantity surveyor''s report on their work order');                   -- mut:ss_dsr_default
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_validate('28860000-0000-0000-0000-000000000602') $$),
  'the author of a report cannot validate it', 'S1 the supervisor never validates their own report');
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_return('28860000-0000-0000-0000-000000000605', 'redo the count') $$),
  'ok', 'S1 the supervisor returns a report on their work order');                                            -- mut:ss_dsr_return
select is(pg_temp.err('28860000-0000-0000-0000-0000000000a2', $$ select public.dsr_correct('28860000-0000-0000-0000-000000000601', 'wrong quantity') $$),
  'ok', 'S1 the supervisor corrects a validated report on their work order');                                 -- mut:ss_dsr_correct
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, author_id, status, submitted_at) values
  ('28860000-0000-0000-0000-000000000606', '28860000-0000-0000-0000-00000000000a', '28860000-0000-0000-0000-0000000000e1',
   '28860000-0000-0000-0000-000000000401', current_date - 4, '28860000-0000-0000-0000-0000000000a5', 'submitted', now());
update organizations set daily_report_validate_roles = array['quantity_surveyor'] where id = '28860000-0000-0000-0000-00000000000a';
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2', $$ select count(*)::text from public.dsr_validation_queue() $$),
  '0', 'S1 an Admin list that leaves the key out leaves the supervisor out');                                 -- mut:ss_dsr_default_only
update organizations set daily_report_validate_roles = '{}' where id = '28860000-0000-0000-0000-00000000000a';
select is(pg_temp.val('28860000-0000-0000-0000-0000000000a2', $$ select count(*)::text from public.dsr_validation_queue() $$),
  '1', 'S1 with the default back, the new report on their work order waits for the supervisor');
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
