-- 3191_dsr_assistant_payload.test.sql: the payload the assistant action save_site_report_draft builds for a returned report saves it and keeps the reported quantity.
-- The payload text below is the output of buildSitePayload (supabase/functions/agent-chat/catalog/sitePayload.ts) for a report id, its revision, one line
-- with its id and a new quantity, and one line of words only. If the builder changes its keys, this test must change with it (A1 and A2 go red).
-- A1 the save is accepted · A2 the sent quantity is kept as the reported quantity and the checked quantity is the new one · A3 the activity line is added with no quantity
-- A4 a payload with another revision is refused (DS002) and nothing changes.
begin;
create extension if not exists pgtap;
select plan(4);
insert into organizations (id, name, default_currency, default_timezone) values ('31920000-0000-0000-0000-0000000000a0', 'AP Org', 'IDR', 'UTC');
insert into auth.users (id, email) values ('31920000-0000-0000-0000-000000000010', 'ap-author@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values ('31920000-0000-0000-0000-000000000010', '31920000-0000-0000-0000-0000000000a0', 'AP author', 'ap-author@example.com', 'Engineer', 'active');
insert into projects (id, org_id, name, status, currency) values ('31920000-0000-0000-0000-0000000000c1', '31920000-0000-0000-0000-0000000000a0', 'AP site', 'Ongoing Project', 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date) values
  ('31920000-0000-0000-0000-000000000401', '31920000-0000-0000-0000-0000000000a0', '31920000-0000-0000-0000-0000000000c1', 'WO-1', 'One', 'Issued', 10000, 'exclusive', 0, 'IDR', '2026-01-01', '2026-12-31');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values ('31920000-0000-0000-0000-000000000501', '31920000-0000-0000-0000-0000000000a0', '31920000-0000-0000-0000-0000000000c1', 'L1', 'Pipe', 'm', 100, 5);
insert into work_order_lines (id, org_id, work_order_id, boq_item_id, quantity) values ('31920000-0000-0000-0000-000000000601', '31920000-0000-0000-0000-0000000000a0', '31920000-0000-0000-0000-000000000401', '31920000-0000-0000-0000-000000000501', 100);
set local session_replication_role = replica;
insert into daily_site_reports (id, org_id, project_id, work_order_id, work_date, status, author_id, submitted_at, entered_by_ids, returned_reason) values
  ('31920000-0000-0000-0000-000000000701', '31920000-0000-0000-0000-0000000000a0', '31920000-0000-0000-0000-0000000000c1', '31920000-0000-0000-0000-000000000401', '2026-05-01', 'returned', '31920000-0000-0000-0000-000000000010', now(), array['31920000-0000-0000-0000-000000000010']::uuid[], 'Check the quantity');
insert into dsr_progress_lines (id, org_id, report_id, work_order_id, position, work_order_line_id, quantity, unit, reported_quantity, reported_unit, reported_at) values
  ('31920000-0000-0000-0000-000000000801', '31920000-0000-0000-0000-0000000000a0', '31920000-0000-0000-0000-000000000701', '31920000-0000-0000-0000-000000000401', 1, '31920000-0000-0000-0000-000000000601', 36, 'm', 36, 'm', now());
set local session_replication_role = origin;
create temp table seen (k text primary key, v text) on commit drop;
grant all on seen to authenticated;
insert into seen select 'rev', updated_at::text from daily_site_reports where id = '31920000-0000-0000-0000-000000000701';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"31920000-0000-0000-0000-000000000010","role":"authenticated"}', true);
-- A4 first: another revision is refused and changes nothing
select throws_like(format($j$select public.dsr_save_draft(%L::jsonb)$j$, '{"id":"31920000-0000-0000-0000-000000000701","expected_revision":"2020-01-01T00:00:00Z","client_request_id":"31920000-0000-0000-0000-0000000009a1","work_order_id":"31920000-0000-0000-0000-000000000401","work_date":"2026-05-01","variant_id":null,"start_time":null,"end_time":null,"weather_id":null,"weather_note":null,"note":null,"progress":[{"id":"31920000-0000-0000-0000-000000000801","work_order_line_id":"31920000-0000-0000-0000-000000000601","sub_stage":null,"quantity":"35"}],"idle":[],"consumables":[]}'), '%DSR_STALE%', 'A4 a payload with another revision is refused');
select lives_ok(format($j$select public.dsr_save_draft(%L::jsonb)$j$, '{"id":"31920000-0000-0000-0000-000000000701","expected_revision":"' || (select v from seen where k = 'rev') || '","client_request_id":"31920000-0000-0000-0000-0000000009a1","work_order_id":"31920000-0000-0000-0000-000000000401","work_date":"2026-05-01","variant_id":null,"start_time":null,"end_time":null,"weather_id":null,"weather_note":null,"note":null,"progress":[{"id":"31920000-0000-0000-0000-000000000801","work_order_line_id":"31920000-0000-0000-0000-000000000601","sub_stage":null,"quantity":"35"},{"work_order_line_id":null,"sub_stage":null,"quantity":null,"description":"Help unload material"}],"idle":[],"consumables":[]}'), 'A1 the payload of the assistant action saves a returned report');
reset role;
select is((select quantity = 35 and reported_quantity = 36 from dsr_progress_lines where id = '31920000-0000-0000-0000-000000000801'), true, 'A2 the new quantity stands and the reported quantity stays 36');
select is((select count(*)::int from dsr_progress_lines where report_id = '31920000-0000-0000-0000-000000000701' and description = 'Help unload material' and quantity is null), 1, 'A3 the activity line is added with no quantity');
select * from finish();
rollback;
