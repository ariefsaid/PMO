-- 2891_work_order_board_progress.test.sql
-- work_order_board_progress() returns, for each role, exactly the rows and columns of the three table reads it replaces
-- (allocation lines; contract lines some visible allocation names; confirmed acceptances with their lines), under the
-- caller's own row rules. A second organisation sees none of the first organisation's rows.
begin;
select plan(17);

-- The three table reads the list made before, as the caller sees them.
create or replace function pg_temp.plain() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'work_order_id', l.work_order_id, 'boq_item_id', l.boq_item_id, 'quantity', l.quantity) order by l.id)
                         from public.work_order_lines l), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'rate', b.rate, 'item_code', b.item_code, 'unit', b.unit,
                                'earning_basis', b.earning_basis, 'description', b.description, 'discipline_id', b.discipline_id) order by b.id)
                         from public.boq_items b where exists (select 1 from public.work_order_lines l where l.boq_item_id = b.id)), '[]'::jsonb),
    'acceptances', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'work_order_id', a.work_order_id, 'status', a.status,
                                'lines', coalesce((select jsonb_agg(jsonb_build_object('boq_item_id', al.boq_item_id, 'quantity', al.quantity))
                                                     from public.work_order_acceptance_lines al where al.acceptance_id = a.id), '[]'::jsonb)) order by a.id)
                               from public.work_order_acceptances a where a.status = 'Confirmed'), '[]'::jsonb));
$$;
grant execute on function pg_temp.plain() to authenticated;

-- Fixtures: the seed organisation (Admin a5, Executive a1, PM a2, Finance a3, Engineer a4) and a second organisation.
insert into organizations (id, name) values ('28910000-0000-0000-0000-000000000002', 'WB Org B');
insert into auth.users (id, email) values ('28910000-0000-0000-0000-0000000000b1', 'wb-b-admin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28910000-0000-0000-0000-0000000000b1', '28910000-0000-0000-0000-000000000002', 'B Admin', 'wb-b-admin@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('28910000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000001', 'WB Project A', 'Ongoing Project', 'USD', '00000000-0000-0000-0000-0000000000a2'),
  ('28910000-0000-0000-0000-0000000000c2', '28910000-0000-0000-0000-000000000002', 'WB Project B', 'Ongoing Project', 'USD', '28910000-0000-0000-0000-0000000000b1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('28910000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000001', '28910000-0000-0000-0000-0000000000c1', 'WB WO A', 'Issued', 1000, 'exclusive', 0),
  ('28910000-0000-0000-0000-0000000000e2', '28910000-0000-0000-0000-000000000002', '28910000-0000-0000-0000-0000000000c2', 'WB WO B', 'Issued', 1000, 'exclusive', 0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis) values
  ('28910000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000001', '28910000-0000-0000-0000-0000000000c1', 'WB-1', 'Allocated', 'm', 100, 50, 'unit_rate'),
  ('28910000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000001', '28910000-0000-0000-0000-0000000000c1', 'WB-2', 'Not allocated', 'm', 100, 70, 'unit_rate'),
  ('28910000-0000-0000-0000-0000000000f3', '28910000-0000-0000-0000-000000000002', '28910000-0000-0000-0000-0000000000c2', 'WB-B', 'Other org', 'm', 100, 90, 'unit_rate');
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('28910000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', '28910000-0000-0000-0000-0000000000e1', '28910000-0000-0000-0000-0000000000f1', 60),
  ('28910000-0000-0000-0000-000000000012', '28910000-0000-0000-0000-000000000002', '28910000-0000-0000-0000-0000000000e2', '28910000-0000-0000-0000-0000000000f3', 10);
-- Acceptances are stated as already confirmed (the confirm workflow is not under test here): triggers off for these rows only.
set local session_replication_role = replica;
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, status, prepared_by, confirmed_by, confirmed_at, confirm_basis) values
  ('28910000-0000-0000-0000-000000000a01', '00000000-0000-0000-0000-000000000001', '28910000-0000-0000-0000-0000000000c1', '28910000-0000-0000-0000-0000000000e1', '2026-01-10', 'Confirmed', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a5', now(), 'standard'),
  ('28910000-0000-0000-0000-000000000a02', '00000000-0000-0000-0000-000000000001', '28910000-0000-0000-0000-0000000000c1', '28910000-0000-0000-0000-0000000000e1', '2026-01-11', 'Draft', '00000000-0000-0000-0000-0000000000a2', null, null, null),
  ('28910000-0000-0000-0000-000000000a03', '28910000-0000-0000-0000-000000000002', '28910000-0000-0000-0000-0000000000c2', '28910000-0000-0000-0000-0000000000e2', '2026-01-10', 'Confirmed', '28910000-0000-0000-0000-0000000000b1', '28910000-0000-0000-0000-0000000000b1', now(), 'standard');
insert into work_order_acceptance_lines (acceptance_id, boq_item_id, quantity) values
  ('28910000-0000-0000-0000-000000000a01', '28910000-0000-0000-0000-0000000000f1', 40),
  ('28910000-0000-0000-0000-000000000a02', '28910000-0000-0000-0000-0000000000f1', 50),
  ('28910000-0000-0000-0000-000000000a03', '28910000-0000-0000-0000-0000000000f3', 5);
set local session_replication_role = origin;

set local role authenticated;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.work_order_board_progress(), pg_temp.plain(), 'Admin: equals the three table reads');
select ok(public.work_order_board_progress()->'lines' @> '[{"id":"28910000-0000-0000-0000-000000000011"}]', 'Admin: sees the allocation line');
select ok(public.work_order_board_progress()->'items' @> '[{"id":"28910000-0000-0000-0000-0000000000f1","rate":50}]', 'Admin: sees the allocated contract line with its rate');
select ok(not (public.work_order_board_progress()->'items' @> '[{"id":"28910000-0000-0000-0000-0000000000f2"}]'), 'a contract line no work order allocates is left out');
select ok(public.work_order_board_progress()->'acceptances' @> '[{"id":"28910000-0000-0000-0000-000000000a01","lines":[{"quantity":40}]}]', 'Admin: sees the confirmed acceptance with its lines');
select ok(not (public.work_order_board_progress()->'acceptances' @> '[{"id":"28910000-0000-0000-0000-000000000a02"}]'), 'a draft acceptance is left out');
select ok(not (public.work_order_board_progress()::text like '%28910000-0000-0000-0000-0000000000f3%'), 'Admin: none of the second organisation''s rows');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.work_order_board_progress(), pg_temp.plain(), 'Executive: equals the three table reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.work_order_board_progress(), pg_temp.plain(), 'Project Manager: equals the three table reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.work_order_board_progress(), pg_temp.plain(), 'Finance: equals the three table reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.work_order_board_progress(), pg_temp.plain(), 'Engineer: equals the three table reads');

set local request.jwt.claims = '{"sub":"28910000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.work_order_board_progress(), pg_temp.plain(), 'second organisation: equals its own table reads');
select ok(not (public.work_order_board_progress()::text like '%28910000-0000-0000-0000-0000000000f1%'), 'second organisation: none of the first organisation''s rows');
select ok(public.work_order_board_progress()->'lines' @> '[{"id":"28910000-0000-0000-0000-000000000012"}]', 'second organisation: sees its own line');

-- Hidden prices on: the Engineer still sees exactly what the table reads show them.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select set_hide_prices_enabled(true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.work_order_board_progress(), pg_temp.plain(), 'Engineer with prices hidden: equals the three table reads');

reset role;
set local role anon;
select throws_ok($$ select public.work_order_board_progress() $$, '42501', null, 'signed out: refused');
reset role;
select is((select prosecdef from pg_proc where oid = 'public.work_order_board_progress()'::regprocedure), false, 'security invoker');

select * from finish();
rollback;
