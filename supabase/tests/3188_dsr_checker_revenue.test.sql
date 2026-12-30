-- 3188_dsr_checker_revenue.test.sql. Migration under test: 3188_dsr_checker_revenue.sql (REQ-27).
-- With the setting dsr_checker_sees_revenue on, a person who may check a report reads its revenue while it waits for their check and after they checked it.
-- The answer is compared for every role and every report state with the setting off and with it on: only the pairs listed below change, nobody else.
-- MUTATION NOTES (break the marked line in the migration; the named assertion must go red; restore):
--   mut:dsr_crev_setting ... 'R1 with the setting on, exactly the people who may check these reports read their revenue'
--   mut:dsr_crev_right ..... 'R1 with the setting on, exactly the people who may check these reports read their revenue'  (a Project Manager of another project)
--   mut:dsr_crev_waiting ... 'R1 ...' (the draft)
--   mut:dsr_crev_entered ... 'R1 ...' (the author, and a person who saved the draft)
--   mut:dsr_crev_foreman ... 'R1 ...' (the named foreman with a login)
--   mut:dsr_crev_state ..... 'R1 ...' (returned reports, a stored checked mark on a returned report)
--   mut:dsr_crev_null ...... 'R1 ...' and 'R8 a report that nobody checked shows no revenue to a checker' (the decision is never null)
--   the checked_by part and the checked_by_ids part of the last line of the arm: 'R1 ...' (a stored mark without ids, and a second person who saved a change); each is cut out by name in the box mutation run
--   sub_ent: a former checker who entered the report afterwards reads no revenue, also after the check ('R1 ...')
begin;
create extension if not exists pgtap;
select plan(10);

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values ('31880000-0000-0000-0000-0000000000a0', 'CR Org', 'IDR', 'UTC', true), ('31880000-0000-0000-0000-0000000000b0', 'CR Other', 'IDR', 'UTC', true);
create temp table u (k text primary key, id uuid not null) on commit drop;
grant select on u to authenticated;
insert into u values ('admin', '31880000-0000-0000-0000-000000000011'), ('exec', '31880000-0000-0000-0000-000000000012'), ('fin', '31880000-0000-0000-0000-000000000013'), ('pm', '31880000-0000-0000-0000-000000000014'), ('pm2', '31880000-0000-0000-0000-000000000015'), ('eng', '31880000-0000-0000-0000-000000000016'), ('eng2', '31880000-0000-0000-0000-000000000017'), ('eng3', '31880000-0000-0000-0000-000000000018'), ('eng4', '31880000-0000-0000-0000-000000000019'), ('qs', '31880000-0000-0000-0000-00000000001a'), ('light', '31880000-0000-0000-0000-00000000001b'), ('boadmin', '31880000-0000-0000-0000-000000000021'), ('beng', '31880000-0000-0000-0000-000000000022');
insert into auth.users (id, email) select id, 'cr-' || k || '@example.com' from u;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('31880000-0000-0000-0000-000000000011', '31880000-0000-0000-0000-0000000000a0', 'CR admin', 'cr-admin@example.com', 'Admin', 'active', null),
  ('31880000-0000-0000-0000-000000000012', '31880000-0000-0000-0000-0000000000a0', 'CR exec', 'cr-exec@example.com', 'Executive', 'active', null),
  ('31880000-0000-0000-0000-000000000013', '31880000-0000-0000-0000-0000000000a0', 'CR fin', 'cr-fin@example.com', 'Finance', 'active', null),
  ('31880000-0000-0000-0000-000000000014', '31880000-0000-0000-0000-0000000000a0', 'CR pm', 'cr-pm@example.com', 'Project Manager', 'active', null),
  ('31880000-0000-0000-0000-000000000015', '31880000-0000-0000-0000-0000000000a0', 'CR pm2', 'cr-pm2@example.com', 'Project Manager', 'active', null),
  ('31880000-0000-0000-0000-000000000016', '31880000-0000-0000-0000-0000000000a0', 'CR eng', 'cr-eng@example.com', 'Engineer', 'active', null),
  ('31880000-0000-0000-0000-000000000017', '31880000-0000-0000-0000-0000000000a0', 'CR eng2', 'cr-eng2@example.com', 'Engineer', 'active', null),
  ('31880000-0000-0000-0000-000000000018', '31880000-0000-0000-0000-0000000000a0', 'CR eng3', 'cr-eng3@example.com', 'Engineer', 'active', null),
  ('31880000-0000-0000-0000-000000000019', '31880000-0000-0000-0000-0000000000a0', 'CR eng4', 'cr-eng4@example.com', 'Engineer', 'active', null),
  ('31880000-0000-0000-0000-00000000001a', '31880000-0000-0000-0000-0000000000a0', 'CR qs', 'cr-qs@example.com', 'Engineer', 'active', 'quantity_surveyor'),
  ('31880000-0000-0000-0000-00000000001b', '31880000-0000-0000-0000-0000000000a0', 'CR light', 'cr-light@example.com', 'Engineer', 'active', 'foreman'),
  ('31880000-0000-0000-0000-000000000021', '31880000-0000-0000-0000-0000000000b0', 'CR boadmin', 'cr-boadmin@example.com', 'Admin', 'active', null),
  ('31880000-0000-0000-0000-000000000022', '31880000-0000-0000-0000-0000000000b0', 'CR beng', 'cr-beng@example.com', 'Engineer', 'active', null);
insert into people (id, org_id, kind, name, profile_id) values ('31880000-0000-0000-0000-0000000000f5', '31880000-0000-0000-0000-0000000000a0', 'own', 'CR Foreman no login', null), ('31880000-0000-0000-0000-0000000000f4', '31880000-0000-0000-0000-0000000000a0', 'own', 'CR Foreman', '31880000-0000-0000-0000-000000000019');
insert into projects (id, org_id, name, status, currency, project_manager_id) values
  ('31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-0000000000a0', 'CR site one', 'Ongoing Project', 'IDR', '31880000-0000-0000-0000-000000000014'),
  ('31880000-0000-0000-0000-0000000000c2', '31880000-0000-0000-0000-0000000000a0', 'CR site two', 'Ongoing Project', 'IDR', '31880000-0000-0000-0000-000000000015');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31880000-0000-0000-0000-000000000401', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', 'WO-1', 'One', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-05-01', '2026-05-31'),
  ('31880000-0000-0000-0000-000000000402', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c2', 'WO-2', 'Two', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-05-01', '2026-05-31');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31880000-0000-0000-0000-000000000501', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', 'R1', 'Pipe', 'm', 1000, 10), ('31880000-0000-0000-0000-000000000502', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c2', 'R2', 'Pipe', 'm', 1000, 10);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values
  ('31880000-0000-0000-0000-000000000601', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000401', '31880000-0000-0000-0000-000000000501', 500), ('31880000-0000-0000-0000-000000000602', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000402', '31880000-0000-0000-0000-000000000502', 500);
set local session_replication_role = replica;
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at, checked_by, checked_at, entered_by_ids, checked_by_ids, foreman_person_id, validated_by, validated_at) values
  ('31880000-0000-0000-0000-000000000701', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-01', 'waiting_check', '31880000-0000-0000-0000-000000000016', now(), null, null, array['31880000-0000-0000-0000-000000000016']::uuid[], '{}'::uuid[], '31880000-0000-0000-0000-0000000000f4', null, null),
  ('31880000-0000-0000-0000-000000000702', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-02', 'waiting_check', '31880000-0000-0000-0000-000000000016', now(), null, null, array['31880000-0000-0000-0000-000000000016', '31880000-0000-0000-0000-000000000017']::uuid[], '{}'::uuid[], null, null, null),
  ('31880000-0000-0000-0000-000000000703', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-03', 'draft', '31880000-0000-0000-0000-000000000016', null, null, null, array['31880000-0000-0000-0000-000000000016']::uuid[], '{}'::uuid[], null, null, null),
  ('31880000-0000-0000-0000-000000000704', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-04', 'submitted', '31880000-0000-0000-0000-000000000016', now(), '31880000-0000-0000-0000-000000000017', now(), array['31880000-0000-0000-0000-000000000016']::uuid[], array['31880000-0000-0000-0000-000000000017']::uuid[], null, null, null),
  ('31880000-0000-0000-0000-000000000705', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-05', 'submitted', '31880000-0000-0000-0000-000000000016', now(), '31880000-0000-0000-0000-000000000017', now(), array['31880000-0000-0000-0000-000000000016']::uuid[], array['31880000-0000-0000-0000-000000000017', '31880000-0000-0000-0000-000000000018']::uuid[], null, null, null),
  ('31880000-0000-0000-0000-000000000706', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-06', 'returned', '31880000-0000-0000-0000-000000000016', now(), null, null, array['31880000-0000-0000-0000-000000000016']::uuid[], array['31880000-0000-0000-0000-000000000017']::uuid[], null, null, null),
  ('31880000-0000-0000-0000-000000000707', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-07', 'returned', '31880000-0000-0000-0000-000000000016', now(), '31880000-0000-0000-0000-000000000017', now(), array['31880000-0000-0000-0000-000000000016']::uuid[], array['31880000-0000-0000-0000-000000000017']::uuid[], null, null, null),
  ('31880000-0000-0000-0000-000000000708', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-08', 'validated', '31880000-0000-0000-0000-000000000016', now(), '31880000-0000-0000-0000-000000000017', now(), array['31880000-0000-0000-0000-000000000016']::uuid[], array['31880000-0000-0000-0000-000000000017']::uuid[], null, '31880000-0000-0000-0000-000000000011', now()),
  ('31880000-0000-0000-0000-000000000709', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c2', '31880000-0000-0000-0000-000000000402', '2026-05-09', 'waiting_check', '31880000-0000-0000-0000-000000000016', now(), null, null, array['31880000-0000-0000-0000-000000000016']::uuid[], '{}'::uuid[], null, null, null),
  ('31880000-0000-0000-0000-00000000070a', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-10', 'submitted', '31880000-0000-0000-0000-000000000016', now(), '31880000-0000-0000-0000-000000000018', now(), array['31880000-0000-0000-0000-000000000016']::uuid[], '{}'::uuid[], null, null, null),
  ('31880000-0000-0000-0000-00000000070b', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-11', 'submitted', '31880000-0000-0000-0000-000000000016', now(), null, null, array['31880000-0000-0000-0000-000000000016']::uuid[], '{}'::uuid[], null, null, null),
  ('31880000-0000-0000-0000-00000000070c', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-12', 'validated', '31880000-0000-0000-0000-000000000016', now(), null, null, array['31880000-0000-0000-0000-000000000016']::uuid[], '{}'::uuid[], null, '31880000-0000-0000-0000-000000000011', now()),
  ('31880000-0000-0000-0000-00000000070d', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-13', 'waiting_check', '31880000-0000-0000-0000-000000000016', now(), null, null, array['31880000-0000-0000-0000-000000000016']::uuid[], '{}'::uuid[], '31880000-0000-0000-0000-0000000000f5', null, null),
  ('31880000-0000-0000-0000-00000000070e', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-0000000000c1', '31880000-0000-0000-0000-000000000401', '2026-05-14', 'submitted', '31880000-0000-0000-0000-000000000016', now(), '31880000-0000-0000-0000-000000000018', now(), array['31880000-0000-0000-0000-000000000016', '31880000-0000-0000-0000-000000000017']::uuid[], array['31880000-0000-0000-0000-000000000017', '31880000-0000-0000-0000-000000000018']::uuid[], null, null, null);
insert into dsr_progress_lines (id, org_id, report_id, work_order_id, position, work_order_line_id, quantity, unit, frozen_rate, frozen_rate_source, frozen_amount, frozen_at) values
  ('31880000-0000-0000-0000-000000000801', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000701', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-000000000802', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000702', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-000000000803', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000703', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-000000000804', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000704', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-000000000805', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000705', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-000000000806', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000706', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-000000000807', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000707', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-000000000808', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000708', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', 27.75, 'contract', 999, now()),
  ('31880000-0000-0000-0000-000000000809', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-000000000709', '31880000-0000-0000-0000-000000000402', 1, '31880000-0000-0000-0000-000000000602', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-00000000080a', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-00000000070a', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-00000000080b', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-00000000070b', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-00000000080c', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-00000000070c', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', 27.75, 'contract', 999, now()),
  ('31880000-0000-0000-0000-00000000080d', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-00000000070d', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null),
  ('31880000-0000-0000-0000-00000000080e', '31880000-0000-0000-0000-0000000000a0', '31880000-0000-0000-0000-00000000070e', '31880000-0000-0000-0000-000000000401', 1, '31880000-0000-0000-0000-000000000601', 36, 'm', null, null, null, null);
set local session_replication_role = origin;
create temp table rid (k text primary key, id uuid not null) on commit drop;
grant select on rid to authenticated;
insert into rid values ('wait', '31880000-0000-0000-0000-000000000701'), ('wait_e2', '31880000-0000-0000-0000-000000000702'), ('draft', '31880000-0000-0000-0000-000000000703'), ('sub2', '31880000-0000-0000-0000-000000000704'), ('sub23', '31880000-0000-0000-0000-000000000705'), ('ret', '31880000-0000-0000-0000-000000000706'), ('ret2', '31880000-0000-0000-0000-000000000707'), ('val', '31880000-0000-0000-0000-000000000708'), ('wait_p2', '31880000-0000-0000-0000-000000000709'), ('sub_cb', '31880000-0000-0000-0000-00000000070a'), ('sub0', '31880000-0000-0000-0000-00000000070b'), ('val0', '31880000-0000-0000-0000-00000000070c'), ('wait_nl', '31880000-0000-0000-0000-00000000070d'), ('sub_ent', '31880000-0000-0000-0000-00000000070e');
create temp table ans (phase text, k text, rep text, a text, primary key (phase, k, rep)) on commit drop;
grant all on ans to authenticated;
-- the answer of the revenue read for one person and one report: the sum of the amounts, or the refusal
create function pg_temp.read_as(p_k text, p_rep text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from u where k = p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select coalesce(sum(amount)::text, '<none>') into v from public.dsr_report_revenue((select id from rid where k = p_rep));
  reset role;
  return v;
exception when others then
  reset role;
  return case when sqlerrm like 'you cannot see revenue%' then 'REFUSED' else sqlerrm end;
end $$;
create function pg_temp.fill(p_phase text) returns void language plpgsql as $$
declare a text; b text;
begin
  for a in select k from u order by k loop
    for b in select k from rid order by k loop
      insert into ans values (p_phase, a, b, pg_temp.read_as(a, b));
    end loop;
  end loop;
end $$;
-- the pairs whose answer is different between two phases
create function pg_temp.changed(p_from text, p_to text) returns text language sql as $$
  select coalesce(string_agg(x.k || ':' || x.rep || '=' || y.a, ', ' order by x.k collate "C", x.rep collate "C"), '')
    from ans x join ans y on y.k = x.k and y.rep = x.rep and y.phase = p_to where x.phase = p_from and x.a is distinct from y.a
$$;
update organizations set dsr_checker_sees_revenue = false;
select pg_temp.fill('off');
update organizations set dsr_checker_sees_revenue = true where id = '31880000-0000-0000-0000-0000000000b0';
select pg_temp.fill('other');
update organizations set dsr_checker_sees_revenue = true where id = '31880000-0000-0000-0000-0000000000a0';
select pg_temp.fill('on');

select is(pg_temp.changed('off', 'other'), '', 'R0 the setting of another organisation grants nothing');
select is((select string_agg(distinct a, ',') from ans where phase = 'off' and k in ('eng', 'eng2', 'eng3', 'eng4', 'qs') and rep in ('wait', 'sub2', 'val', 'wait_p2') and not (k = 'qs' and rep = 'val')), 'REFUSED', 'R0 with the setting off, a checker and every other Engineer read no revenue');
select alike((select a from ans where phase = 'on' and k = 'light' and rep = 'wait'), 'LIGHT_ACCOUNT%', 'R2 a field account stays refused with the setting on');
select is(pg_temp.changed('off', 'on'), 'eng2:sub2=360.00, eng2:sub23=360.00, eng2:val=999.00, eng2:wait=360.00, eng2:wait_nl=360.00, eng2:wait_p2=360.00, eng3:sub23=360.00, eng3:sub_cb=360.00, eng3:sub_ent=360.00, eng3:wait=360.00, eng3:wait_e2=360.00, eng3:wait_nl=360.00, eng3:wait_p2=360.00, eng4:wait_e2=360.00, eng4:wait_nl=360.00, eng4:wait_p2=360.00, qs:wait=360.00, qs:wait_e2=360.00, qs:wait_nl=360.00, qs:wait_p2=360.00', 'R1 with the setting on, exactly the people who may check these reports read their revenue');
select is((select count(*)::int from ans x join ans y on y.k = x.k and y.rep = x.rep and y.phase = 'on' where x.phase = 'off' and x.a <> 'REFUSED' and x.a is distinct from y.a), 0, 'R3 nobody who read revenue before reads a different figure');
select is((select a from ans where phase = 'on' and k = 'eng2' and rep = 'val'), '999.00', 'R4 a validated report gives its frozen amounts');
select is((select string_agg(distinct a, ',') from ans where phase = 'on' and k in ('boadmin', 'beng') and rep <> 'x'), 'report not found', 'R5 a person of another organisation reads nothing');
select is((select string_agg(k || ':' || rep, ',' order by k, rep) from ans where phase = 'on' and k = 'pm2' and rep not in ('wait_p2') and a <> 'REFUSED'), null, 'R6 a Project Manager of another project reads nothing of this one');
select is((select a from ans where phase = 'on' and k = 'eng2' and rep = 'ret2'), 'REFUSED', 'R7 a returned report gives nothing, even with a stored checked mark');
select is((select count(*)::int from ans where phase = 'on' and rep in ('sub0', 'val0') and k in ('eng', 'eng2', 'eng3', 'eng4', 'pm2') and a <> 'REFUSED'), 0, 'R8 a report that nobody checked shows no revenue to a checker, whatever its state');
select * from finish();
rollback;