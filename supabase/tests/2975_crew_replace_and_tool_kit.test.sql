-- 2975_crew_replace_and_tool_kit.test.sql — #3101: roster_crew_replacing, the standard kit and apply_tool_kit (migration 2975).
-- Rights do not widen: the same crew-manager rule as before, an Engineer is refused, another organisation is not touched.
begin;
create extension if not exists pgtap;
select plan(17);

insert into organizations (id, name, default_currency, default_timezone) values
  ('29750000-0000-0000-0000-00000000000a', 'RP Org', 'IDR', 'UTC'),
  ('29750000-0000-0000-0000-00000000000b', 'RP Other', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('29750000-0000-0000-0000-0000000000a1', 'rp-pm@example.com'),
  ('29750000-0000-0000-0000-0000000000a2', 'rp-eng@example.com'),
  ('29750000-0000-0000-0000-0000000000b1', 'rp-x@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('29750000-0000-0000-0000-0000000000a1', '29750000-0000-0000-0000-00000000000a', 'RP PM', 'rp-pm@example.com', 'Project Manager', 'active'),
  ('29750000-0000-0000-0000-0000000000a2', '29750000-0000-0000-0000-00000000000a', 'RP Eng', 'rp-eng@example.com', 'Engineer', 'active'),
  ('29750000-0000-0000-0000-0000000000b1', '29750000-0000-0000-0000-00000000000b', 'RP X', 'rp-x@example.com', 'Admin', 'active');
insert into projects (id, org_id, name, status, project_manager_id) values
  ('29750000-0000-0000-0000-0000000000d1', '29750000-0000-0000-0000-00000000000a', 'RP Site', 'Ongoing Project', '29750000-0000-0000-0000-0000000000a1');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('29750000-0000-0000-0000-000000000401', '29750000-0000-0000-0000-00000000000a', '29750000-0000-0000-0000-0000000000d1', 'WO one', 'Issued', 1000, 'exclusive', 0),
  ('29750000-0000-0000-0000-000000000402', '29750000-0000-0000-0000-00000000000a', '29750000-0000-0000-0000-0000000000d1', 'WO two', 'Issued', 1000, 'exclusive', 0);
insert into crews (id, org_id, code, name) values
  ('29750000-0000-0000-0000-000000000c01', '29750000-0000-0000-0000-00000000000a', 'RA', 'Crew RA'),
  ('29750000-0000-0000-0000-000000000c02', '29750000-0000-0000-0000-00000000000a', 'RB', 'Crew RB'),
  ('29750000-0000-0000-0000-000000000c0b', '29750000-0000-0000-0000-00000000000b', 'XB', 'Other crew');
-- crew RA is open-ended on work order one since 10 days ago; crew RB has an open-ended placement starting in the future.
insert into work_order_crews (work_order_id, crew_id, org_id, valid_from) values
  ('29750000-0000-0000-0000-000000000401', '29750000-0000-0000-0000-000000000c01', '29750000-0000-0000-0000-00000000000a', current_date - 10),
  ('29750000-0000-0000-0000-000000000401', '29750000-0000-0000-0000-000000000c02', '29750000-0000-0000-0000-00000000000a', current_date + 5);
insert into crew_tool_lines (org_id, crew_id, name, held_qty) values
  ('29750000-0000-0000-0000-00000000000a', '29750000-0000-0000-0000-000000000c02', 'Hammer', 9);
insert into org_tool_kit_items (org_id, name, code, qty) values
  ('29750000-0000-0000-0000-00000000000b', 'Other org kit tool', null, 1);
create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true) $$;
grant execute on all functions in schema pg_temp to public;

set local role authenticated;

-- ── re-placing ────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('29750000-0000-0000-0000-0000000000a2');
select throws_ok($$ select public.roster_crew_replacing('29750000-0000-0000-0000-000000000402', '29750000-0000-0000-0000-000000000c01', current_date, null, true) $$,
  '42501', null, 'an Engineer cannot re-place a crew');
select pg_temp.act_as('29750000-0000-0000-0000-0000000000a1');
select throws_ok($$ select public.roster_crew_replacing('29750000-0000-0000-0000-000000000402', '29750000-0000-0000-0000-000000000c01', current_date, null, false) $$,
  '23P01', null, 'without the offer accepted the open placement still refuses the new one');
select lives_ok($$ select public.roster_crew_replacing('29750000-0000-0000-0000-000000000402', '29750000-0000-0000-0000-000000000c01', current_date, null, true) $$,
  'a Project Manager re-places the crew and ends the old placement in one call');
select is((select valid_to from work_order_crews where work_order_id = '29750000-0000-0000-0000-000000000401' and crew_id = '29750000-0000-0000-0000-000000000c01'),
  current_date - 1, 'the old placement ends the day before the new one starts');
select is((select count(*)::int from work_order_crews where work_order_id = '29750000-0000-0000-0000-000000000402' and crew_id = '29750000-0000-0000-0000-000000000c01' and valid_to is null), 1,
  'the new placement is open-ended here');
select throws_ok($$ select public.roster_crew_replacing('29750000-0000-0000-0000-000000000402', '29750000-0000-0000-0000-000000000c02', current_date, null, true) $$,
  '23P01', null, 'a placement that starts later is not ended: the overlap rule still refuses');
select is((select valid_to from work_order_crews where crew_id = '29750000-0000-0000-0000-000000000c02'), null, 'the later placement is untouched after the refusal');
select throws_ok($$ select public.roster_crew_replacing('29750000-0000-0000-0000-000000000402', '29750000-0000-0000-0000-000000000c0b', current_date, null, true) $$,
  null, null, 'a crew of another organisation is refused');

-- ── the kit ───────────────────────────────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from org_tool_kit_items), 0, 'a PM does not see the other organisation''s kit');
select lives_ok($$ insert into org_tool_kit_items (name, code, qty) values ('Hammer', 'HM', 4), ('Level', null, 2), ('Tape', null, 1) $$, 'a PM writes the kit');
select throws_ok($$ insert into org_tool_kit_items (name, qty) values (' hammer ', 1) $$, '23505', null, 'a live kit name is unique');
select is((select public.apply_tool_kit('29750000-0000-0000-0000-000000000c02')), 2, 'applying adds the tools the crew lacks (it already has a hammer)');
select is((select held_qty from crew_tool_lines where crew_id = '29750000-0000-0000-0000-000000000c02' and name = 'Hammer'), 9, 'the crew''s own hammer line is not changed');
select is((select public.apply_tool_kit('29750000-0000-0000-0000-000000000c02')), 0, 'a second apply adds nothing');
select is((select org_id from crew_tool_lines where name = 'Level'), '29750000-0000-0000-0000-00000000000a'::uuid, 'the new lines carry the caller''s organisation');
select pg_temp.act_as('29750000-0000-0000-0000-0000000000a2');
select throws_ok($$ insert into org_tool_kit_items (name, qty) values ('Saw', 1) $$, '42501', null, 'an Engineer cannot write the kit');
select throws_ok($$ select public.apply_tool_kit('29750000-0000-0000-0000-000000000c01') $$, '42501', null, 'an Engineer cannot apply the kit');

select * from finish();
rollback;
