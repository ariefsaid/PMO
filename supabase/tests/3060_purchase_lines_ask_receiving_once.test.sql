-- 3060_purchase_lines_ask_receiving_once.test.sql: a storekeeper under blind receiving still sees no line of an issued order, through
-- the table and the view, and everyone else still does.
begin;
create extension if not exists pgtap;
select plan(9);
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('30600000-0000-0000-0000-00000000000a', 'PLR Org', 'IDR', 'UTC', true);
insert into auth.users (id, email) select ('30600000-0000-0000-0000-0000000000' || k)::uuid, 'plr-' || k || '@example.com' from unnest(array['a1','a2']) k;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30600000-0000-0000-0000-0000000000a1', '30600000-0000-0000-0000-00000000000a', 'Finance', 'plr-a1@example.com', 'Finance', 'active', null),
  ('30600000-0000-0000-0000-0000000000a2', '30600000-0000-0000-0000-00000000000a', 'Store',   'plr-a2@example.com', 'Engineer', 'active', 'storekeeper');
insert into procurements (id, org_id, title, status, currency, requested_by_id) values
  ('30600000-0000-0000-0000-000000000011', '30600000-0000-0000-0000-00000000000a', 'Issued order', 'Draft', 'IDR', '30600000-0000-0000-0000-0000000000a2'),
  ('30600000-0000-0000-0000-000000000012', '30600000-0000-0000-0000-00000000000a', 'No order yet', 'Draft', 'IDR', '30600000-0000-0000-0000-0000000000a2');
insert into procurement_items (org_id, procurement_id, name, quantity, rate) values
  ('30600000-0000-0000-0000-00000000000a', '30600000-0000-0000-0000-000000000011', 'Bolt', 10, 1),
  ('30600000-0000-0000-0000-00000000000a', '30600000-0000-0000-0000-000000000012', 'Nut', 10, 1);
insert into purchase_orders (org_id, procurement_id, status, currency) values
  ('30600000-0000-0000-0000-00000000000a', '30600000-0000-0000-0000-000000000011', 'Issued', 'IDR');
create function pg_temp.lines(p_user text, p_from text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"sub":"30600000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true);
  execute 'set local role authenticated';
  execute format('select coalesce(string_agg(name, '','' order by name), '''') from public.%I', p_from) into v;
  execute 'reset role';
  return v;
end $$;
select is(pg_temp.lines('a2', 'procurement_items'), 'Bolt,Nut', 'PLR-01 blind receiving off: the storekeeper reads the lines of their own requests');
select is(pg_temp.lines('a2', 'procurement_items_masked'), 'Bolt,Nut', 'PLR-01 and through the view');
insert into order_receiving_settings (org_id, enabled) values ('30600000-0000-0000-0000-00000000000a', true)
  on conflict (org_id) do update set enabled = true;
select is(pg_temp.lines('a2', 'procurement_items'), 'Nut', 'PLR-02 blind receiving on: the issued order''s line is hidden');
select is(pg_temp.lines('a2', 'procurement_items_masked'), 'Nut', 'PLR-02 and through the view');
select is(pg_temp.lines('a1', 'procurement_items'), 'Bolt,Nut', 'PLR-03 Finance still reads every line');
select is(pg_temp.lines('a1', 'procurement_items_masked'), 'Bolt,Nut', 'PLR-03 and through the view');
select matches((select qual from pg_policies where policyname = 'receiving_blind_lines'), 'SELECT order_receiving_blind\(\)', 'PLR-04 the table asks once per request');
select matches(pg_get_viewdef('public.procurement_items_masked'::regclass), 'SELECT order_receiving_blind\(\)', 'PLR-04 so does the view');
select ok((select reloptions @> array['security_barrier=true', 'security_invoker=false'] from pg_class where oid = 'public.procurement_items_masked'::regclass), 'PLR-05 the view is still a barrier view');
select * from finish();
rollback;
