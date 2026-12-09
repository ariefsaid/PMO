-- 2966_closeout_item_dependency.test.sql — a close-out item waits only for the item it records a dependency on (#3143).
-- An item with no recorded dependency is done in any order, whatever its position; an item whose recorded dependency is
-- open is refused with item-blocked; the dependency is copied from the organisation's list when the work order is issued.
-- Ids: 31430000-… (synthetic). Org a1 has the list; users b1 admin, b2 finance, b3 storekeeper (owner job role).
begin;
create extension if not exists pgtap;
select plan(19);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('31430000-0000-0000-0000-0000000000a1', 'COD Org A', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('31430000-0000-0000-0000-0000000000b1', 'cod-admin@example.com'),
  ('31430000-0000-0000-0000-0000000000b2', 'cod-fin@example.com'),
  ('31430000-0000-0000-0000-0000000000b3', 'cod-store@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31430000-0000-0000-0000-0000000000b1', '31430000-0000-0000-0000-0000000000a1', 'COD Admin', 'cod-admin@example.com', 'Admin', 'active', null),
  ('31430000-0000-0000-0000-0000000000b2', '31430000-0000-0000-0000-0000000000a1', 'COD Finance', 'cod-fin@example.com', 'Finance', 'active', null),
  ('31430000-0000-0000-0000-0000000000b3', '31430000-0000-0000-0000-0000000000a1', 'COD Storekeeper', 'cod-store@example.com', 'Engineer', 'active', 'storekeeper');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, project_manager_id) values
  ('31430000-0000-0000-0000-0000000000c1', '31430000-0000-0000-0000-0000000000a1', 'COD project', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, null);
insert into project_documents (id, org_id, project_id, category, title, status, author_id, file_path) values
  ('31430000-0000-0000-0000-000000000f01', '31430000-0000-0000-0000-0000000000a1', '31430000-0000-0000-0000-0000000000c1', 'Acceptance', 'COD proof', 'Approved', '31430000-0000-0000-0000-0000000000b2', '31430000-0000-0000-0000-0000000000a1/31430000-0000-0000-0000-0000000000c1/31430000-0000-0000-0000-000000000f01/proof.pdf');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31430000-0000-0000-0000-000000000031', '31430000-0000-0000-0000-0000000000a1', '31430000-0000-0000-0000-0000000000c1', 'COD one', 'Draft', 10000, 'exclusive', 0),
  ('31430000-0000-0000-0000-000000000032', '31430000-0000-0000-0000-0000000000a1', '31430000-0000-0000-0000-0000000000c1', 'COD free', 'Draft', 10000, 'exclusive', 0);

create temp table _state (k text primary key, v text not null) on commit drop;
grant all on _state to authenticated;
create function pg_temp.detail(p_sql text) returns text language plpgsql as $$
declare d text;
begin execute p_sql; return 'ok';
exception when others then get stacked diagnostics d = pg_exception_detail; return sqlstate || ' ' || coalesce(d, ''); end $$;
create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"31430000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
end $$;
create function pg_temp.item(p_wo text, p_pos int) returns uuid language sql as $$
  select i.id from work_order_closeout_items i where i.work_order_id = p_wo::uuid and i.position = p_pos $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'UTC')::date $$;

-- ── the list records a dependency where one exists, and refuses one that points nowhere ────────────────────────────────
select pg_temp.as_user('b1');
select is((select set_closeout_checklist('[{"name":"Goods received","owner_job_role":"storekeeper"},{"name":"Safety report"},{"name":"Final account","depends_on":1}]'::jsonb)),
          3, 'AC-WCO-013 Admin saves a list whose third item waits for the first');
reset role;
select is((select string_agg(position || ':' || coalesce(depends_on_position::text, '-'), ',' order by position)
             from closeout_checklist_templates where org_id = '31430000-0000-0000-0000-0000000000a1'),
          '1:-,2:-,3:1', 'AC-WCO-013 only the named item records a dependency');
select pg_temp.as_user('b1');
select is(pg_temp.detail($$select set_closeout_checklist('[{"name":"One","depends_on":2},{"name":"Two"}]')$$),
          '23514 item-depends-invalid', 'AC-WCO-013 an item cannot wait for a later item');
select is(pg_temp.detail($$select set_closeout_checklist('[{"name":"One","depends_on":1}]')$$),
          '23514 item-depends-invalid', 'AC-WCO-013 an item cannot wait for itself');
select is(pg_temp.detail($$select set_closeout_checklist('[{"name":"One","depends_on":"x"}]')$$),
          '23514 item-depends-invalid', 'AC-WCO-013 a dependency must be a list position');
select is((select set_closeout_checklist('[{"name":"Goods received","owner_job_role":"storekeeper"},{"name":"Safety report"},{"name":"Final account","depends_on":1}]'::jsonb)),
          3, 'AC-WCO-013 the valid list is saved again');

-- ── issuing copies the dependency onto the work order ──────────────────────────────────────────────────────────────────
reset role;
update work_orders set status = 'Issued', issued_at = now() where id = '31430000-0000-0000-0000-000000000031';
select is((select d.position::text from work_order_closeout_items i
             join work_order_closeout_items d on d.id = i.depends_on_id
            where i.work_order_id = '31430000-0000-0000-0000-000000000031' and i.position = 3),
          '1', 'AC-WCO-013 the third item waits for the copied first item');
select is((select count(*)::int from work_order_closeout_items
            where work_order_id = '31430000-0000-0000-0000-000000000031' and position in (1, 2) and depends_on_id is null),
          2, 'AC-WCO-013 the other items record no dependency');

-- ── the dependency alone decides the order: the second item is done while the first is open ────────────────────────────
select pg_temp.as_user('b2');
select attach_closeout_item_document(pg_temp.item('31430000-0000-0000-0000-000000000031', 1), '31430000-0000-0000-0000-000000000f01');
select attach_closeout_item_document(pg_temp.item('31430000-0000-0000-0000-000000000031', 2), '31430000-0000-0000-0000-000000000f01');
select attach_closeout_item_document(pg_temp.item('31430000-0000-0000-0000-000000000031', 3), '31430000-0000-0000-0000-000000000f01');
select is(pg_temp.detail(format($$select complete_closeout_item(%L, pg_temp.today())$$, pg_temp.item('31430000-0000-0000-0000-000000000031', 2))),
          'ok', 'AC-WCO-013 an item with no recorded dependency is done while the first item is open');
-- The third item records a dependency on the still-open first item: refused, and the refusal names the reason.
select is(pg_temp.detail(format($$select complete_closeout_item(%L, pg_temp.today())$$, pg_temp.item('31430000-0000-0000-0000-000000000031', 3))),
          '55000 item-blocked', 'AC-WCO-013 an item whose recorded dependency is open is refused');

-- ── the owner job role marks the first item done, and then the dependent one ────────────────────────────────────────────
select pg_temp.as_user('b3');
select is(pg_temp.detail(format($$select complete_closeout_item(%L, pg_temp.today())$$, pg_temp.item('31430000-0000-0000-0000-000000000031', 1))),
          'ok', 'AC-WCO-013 the holder of the item''s owner job role completes it');
reset role;
select is((select done_by::text from work_order_closeout_items
            where work_order_id = '31430000-0000-0000-0000-000000000031' and position = 1),
          '31430000-0000-0000-0000-0000000000b3', 'AC-WCO-013 the item names the person who completed it');
select pg_temp.as_user('b2');
select is(pg_temp.detail(format($$select complete_closeout_item(%L, pg_temp.today() - 1)$$, pg_temp.item('31430000-0000-0000-0000-000000000031', 3))),
          '22023 item-date-invalid', 'AC-WCO-013 a dependent item cannot be done before the item it waits for');
select is(pg_temp.detail(format($$select complete_closeout_item(%L, pg_temp.today())$$, pg_temp.item('31430000-0000-0000-0000-000000000031', 3))),
          'ok', 'AC-WCO-013 with its dependency done, the third item is completed last');
select is(pg_temp.detail($$select transition_work_order('31430000-0000-0000-0000-000000000031', 'Closed')$$),
          'ok', 'AC-WCO-013 the work order closes once every required item is done');

-- ── a list with no dependencies is worked in any order; positions hold nothing back ────────────────────────────────────
select pg_temp.as_user('b1');
select set_closeout_checklist('[{"name":"First"},{"name":"Second"}]'::jsonb);
reset role;
update work_orders set status = 'Issued', issued_at = now() where id = '31430000-0000-0000-0000-000000000032';
select is((select count(*)::int from work_order_closeout_items
            where work_order_id = '31430000-0000-0000-0000-000000000032'),
          2, 'AC-WCO-013 the second work order has its two items');
select pg_temp.as_user('b2');
select attach_closeout_item_document(pg_temp.item('31430000-0000-0000-0000-000000000032', 1), '31430000-0000-0000-0000-000000000f01');
select attach_closeout_item_document(pg_temp.item('31430000-0000-0000-0000-000000000032', 2), '31430000-0000-0000-0000-000000000f01');
select is(pg_temp.detail(format($$select complete_closeout_item(%L, pg_temp.today())$$, pg_temp.item('31430000-0000-0000-0000-000000000032', 2))),
          'ok', 'AC-WCO-013 the later item with no dependency is done first');
select is(pg_temp.detail(format($$select complete_closeout_item(%L, pg_temp.today())$$, pg_temp.item('31430000-0000-0000-0000-000000000032', 1))),
          'ok', 'AC-WCO-013 the earlier item is done afterwards');

-- ── an item issued under the earlier rule has no start day; it counts as started ───────────────────────────────────────
reset role;
update work_orders set status = 'Issued' where id = '31430000-0000-0000-0000-000000000032';
update work_order_closeout_items set done_on = null, done_by = null, done_at = null, started_on = null
 where work_order_id = '31430000-0000-0000-0000-000000000032' and position = 2;
select pg_temp.as_user('b2');
select is(pg_temp.detail(format($$select complete_closeout_item(%L, pg_temp.today())$$, pg_temp.item('31430000-0000-0000-0000-000000000032', 2))),
          'ok', 'AC-WCO-013 an open item with no start day can still be done');

select * from finish();
rollback;
