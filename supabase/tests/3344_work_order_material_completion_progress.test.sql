-- 3344_work_order_material_completion_progress.test.sql — #3344. Migration under test: 2965.
-- The material completion read now carries the issued-against-progress comparison as 'progress', so the page's banner needs no second read.
-- AC: the completion's progress answers exactly what get_work_order_material_vs_progress answers; the threshold-off shape is unchanged;
-- the report's own figures are unchanged; another organisation is refused; the read writes nothing.
-- Fixture: WO one has line L1 (rate 10, qty 100), a Confirmed acceptance of 40, allowance 100 for ROD and 60 issued to it.
-- Progress = 40x10 / 100x10 = 40.0; issued share 60.0; gap 20.0 points.
begin;
create extension if not exists pgtap;
select * from no_plan();

insert into organizations (id, name, default_currency, default_timezone) values
  ('33441000-0000-0000-0000-00000000010a', 'MCP Org', 'IDR', 'UTC'),
  ('33441000-0000-0000-0000-00000000010b', 'MCP Other', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('33441000-0000-0000-0000-0000000001a1', 'mcp-admin@example.com'),
  ('33441000-0000-0000-0000-0000000001a2', 'mcp-eng@example.com'),
  ('33441000-0000-0000-0000-0000000001b1', 'mcp-xadmin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('33441000-0000-0000-0000-0000000001a1', '33441000-0000-0000-0000-00000000010a', 'MCP Admin', 'mcp-admin@example.com', 'Admin', 'active'),
  ('33441000-0000-0000-0000-0000000001a2', '33441000-0000-0000-0000-00000000010a', 'MCP Eng', 'mcp-eng@example.com', 'Engineer', 'active'),
  ('33441000-0000-0000-0000-0000000001b1', '33441000-0000-0000-0000-00000000010b', 'MCP XAdmin', 'mcp-xadmin@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status) values
  ('33441000-0000-0000-0000-0000000001d1', '33441000-0000-0000-0000-00000000010a', 'MCP P1', 'Ongoing Project'),
  ('33441000-0000-0000-0000-0000000001d2', '33441000-0000-0000-0000-00000000010b', 'MCP Other P', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('33441000-0000-0000-0000-000000001401', '33441000-0000-0000-0000-00000000010a', '33441000-0000-0000-0000-0000000001d1', 'MCP WO one', 'Issued', 10000, 'exclusive', 0),
  ('33441000-0000-0000-0000-000000001403', '33441000-0000-0000-0000-00000000010b', '33441000-0000-0000-0000-0000000001d2', 'MCP WO other org', 'Issued', 10000, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('33441000-0000-0000-0000-000000001201', '33441000-0000-0000-0000-00000000010a', '33441000-0000-0000-0000-0000000001d1', 'L1', 'Line one', 'm3', 100, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('33441000-0000-0000-0000-000000001211', '33441000-0000-0000-0000-00000000010a', '33441000-0000-0000-0000-000000001401', '33441000-0000-0000-0000-000000001201', 100);
insert into stock_units (id, org_id, code, name, whole_only) values
  ('33441000-0000-0000-0000-000000001301', '33441000-0000-0000-0000-00000000010a', 'KG', 'Kilogram', false);
insert into stock_items (id, org_id, code, name, unit_id) values
  ('33441000-0000-0000-0000-000000001311', '33441000-0000-0000-0000-00000000010a', 'ROD', 'Welding rod', '33441000-0000-0000-0000-000000001301');
insert into boq_material_allowances (org_id, boq_item_id, item_id, planned_quantity) values
  ('33441000-0000-0000-0000-00000000010a', '33441000-0000-0000-0000-000000001201', '33441000-0000-0000-0000-000000001311', 100);
insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
  ('33441000-0000-0000-0000-000000001801', '33441000-0000-0000-0000-00000000010a', 'CEN', 'Central', 'central', null);
-- Confirmed acceptance of 40 on L1 (written directly: the fixture, not the path under test).
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, is_final, status, prepared_by, confirmed_by, confirmed_at, confirm_basis) values
  ('33441000-0000-0000-0000-000000001501', '33441000-0000-0000-0000-00000000010a', '33441000-0000-0000-0000-0000000001d1', '33441000-0000-0000-0000-000000001401', current_date, false, 'Confirmed',
   '33441000-0000-0000-0000-0000000001a1', '33441000-0000-0000-0000-0000000001a1', now(), 'sole_operator');
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity) values
  ('33441000-0000-0000-0000-000000001501', '33441000-0000-0000-0000-000000001201', 40);

create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp._as(uuid) to authenticated;
-- The completion's banner figures, by item code.
create or replace function pg_temp._cp(p_item text, p_key text) returns text language sql as $$
  select e->>p_key from jsonb_array_elements(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'progress'->'items') e
   where e->>'item_code' = p_item $$;
grant execute on function pg_temp._cp(text, text) to authenticated;
create or replace function pg_temp._footprint() returns text language sql security definer as $$
  select (select count(*) from public.stock_ledger)::text || '/' || (select count(*) from public.stock_documents)::text || '/' ||
         (select count(*) from public.work_order_acceptances)::text $$;
grant execute on function pg_temp._footprint() to authenticated;

set local role authenticated;
select pg_temp._as('33441000-0000-0000-0000-0000000001a1');
select lives_ok($$ select public.create_stock_document('{"kind":"receive","warehouse_id":"33441000-0000-0000-0000-000000001801"}'::jsonb,
  '[{"item_id":"33441000-0000-0000-0000-000000001311","quantity":200,"unit_cost":3}]'::jsonb, true) $$, 'stock is received centrally');
select set_config('mcp.iss1', public.create_stock_document('{"kind":"issue","warehouse_id":"33441000-0000-0000-0000-000000001801","project_id":"33441000-0000-0000-0000-0000000001d1"}'::jsonb,
  '[{"item_id":"33441000-0000-0000-0000-000000001311","quantity":60,"boq_item_id":"33441000-0000-0000-0000-000000001201"}]'::jsonb, true)::text, true);
select public.set_cost_attribution('stock_document', array[current_setting('mcp.iss1')::uuid], '33441000-0000-0000-0000-000000001401', null);

-- ── the report itself is unchanged by the added key ──────────────────────────────────────────────────────────────
select is(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'rows'->0->>'issued', '60',
  'the completion row still reads issued 60');
select is(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'rows'->0->>'used', '60',
  'the completion row still reads used 60');
select is(jsonb_typeof(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'progress'), 'object',
  'the completion read carries the comparison beside the report');

-- ── threshold off: the comparison is empty, as the comparison read says ─────────────────────────────────────────
select is(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'progress',
  '{"threshold_pct":null,"progress_pct":null,"items":[]}'::jsonb, 'with no threshold the completion carries no comparison');
select is(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'progress',
  public.get_work_order_material_vs_progress('33441000-0000-0000-0000-000000001401'),
  'the completion and the comparison read give the same off answer');

-- ── threshold on: the same figures the banner read returns ──────────────────────────────────────────────────────
select public.set_work_order_issue_threshold(30);
select is(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'progress',
  public.get_work_order_material_vs_progress('33441000-0000-0000-0000-000000001401'),
  'the completion and the comparison read give the same answer');
select is((public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'progress'->>'threshold_pct')::numeric, 30::numeric,
  'the completion carries the threshold');
select is(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'progress'->>'progress_pct', '40.0',
  'the completion carries the progress share (accepted 40 of 100 at rate 10)');
select is(pg_temp._cp('ROD', 'issued_qty'), '60', 'the completion carries the issued quantity');
select is(pg_temp._cp('ROD', 'issued_pct'), '60.0', 'the completion carries the issued share');
select is(pg_temp._cp('ROD', 'gap_pp'), '20.0', 'the completion carries the gap in points');
select is(pg_temp._cp('ROD', 'warn'), 'false', 'a gap under the threshold does not warn through the completion');
select public.set_work_order_issue_threshold(19);
select is(pg_temp._cp('ROD', 'warn'), 'true', 'a gap over the threshold warns through the completion');

-- ── an Engineer reads the same figures through the completion ──────────────────────────────────────────────────
select pg_temp._as('33441000-0000-0000-0000-0000000001a2');
select is(pg_temp._cp('ROD', 'gap_pp'), '20.0', 'an Engineer reads the same gap through the completion');
select is(public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401')->'progress',
  public.get_work_order_material_vs_progress('33441000-0000-0000-0000-000000001401'),
  'an Engineer gets the same comparison from both reads');

-- ── the read writes nothing ────────────────────────────────────────────────────────────────────────────────────
select pg_temp._as('33441000-0000-0000-0000-0000000001a1');
select set_config('mcp.fp', pg_temp._footprint(), true);
select public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401');
select is(pg_temp._footprint(), current_setting('mcp.fp'), 'the read changed no ledger, document or acceptance row');

-- ── tenancy still refused by both reads ────────────────────────────────────────────────────────────────────────
select throws_ok($$ select public.get_work_order_material_completion('33441000-0000-0000-0000-000000001403') $$, 'P0001',
  'STK_NOT_FOUND: the work order is not in your organisation', 'the completion read refuses another organisation');
select throws_ok($$ select public.get_work_order_material_vs_progress('33441000-0000-0000-0000-000000001403') $$, 'P0001',
  'STK_NOT_FOUND: the work order is not in your organisation', 'the comparison read refuses another organisation');
select pg_temp._as('33441000-0000-0000-0000-0000000001b1');
select throws_ok($$ select public.get_work_order_material_completion('33441000-0000-0000-0000-000000001401') $$, 'P0001',
  'STK_NOT_FOUND: the work order is not in your organisation', 'the other organisation cannot read this work order');

select * from finish();
rollback;
