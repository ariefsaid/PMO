-- 3083: the daily report list reads its first page through an index and returns the same page as a full sort.
-- Migration under test: 3083_daily_report_list_index.sql.
begin;
create extension if not exists pgtap;
select plan(4);

insert into organizations (id, name, default_currency, built_in_roles_enabled) values ('30830000-0000-0000-0000-000000000001', '3083 org', 'IDR', true);
insert into auth.users (id, email) values ('30830000-0000-0000-0000-0000000000a1', '3083-admin@example.test');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('30830000-0000-0000-0000-0000000000a1', '30830000-0000-0000-0000-000000000001', 'Admin', '3083-admin@example.test', 'Admin', 'active', null);
insert into projects (id, org_id, name, status) values ('30830000-0000-0000-0000-0000000000e1', '30830000-0000-0000-0000-000000000001', 'Alpha', 'Ongoing Project');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount)
select ('30830000-0000-0000-0000-00000000f' || lpad(n::text, 3, '0'))::uuid, '30830000-0000-0000-0000-000000000001', '30830000-0000-0000-0000-0000000000e1', 'WO ' || n, 'Issued', 100, 'exclusive', 0
  from generate_series(1, 4) n;
set local session_replication_role = replica;
insert into daily_site_reports (org_id, project_id, work_order_id, work_date, status, author_id, archived_at)
select '30830000-0000-0000-0000-000000000001', '30830000-0000-0000-0000-0000000000e1', ('30830000-0000-0000-0000-00000000f' || lpad((1 + n % 4)::text, 3, '0'))::uuid,
       current_date - (n / 4), 'draft', '30830000-0000-0000-0000-0000000000a1', case when n % 9 = 0 then now() end
  from generate_series(1, 120) n;
set local session_replication_role = origin;

select ok(exists (select 1 from pg_indexes where indexname = 'daily_site_reports_org_date_idx' and indexdef like '%(org_id, work_date DESC, id DESC) WHERE (archived_at IS NULL)%'),
  'the index is by organisation, newest date first, live reports only');

select set_config('request.jwt.claims', '{"sub":"30830000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
set local enable_indexscan = off; set local enable_indexonlyscan = off; set local enable_bitmapscan = off;
create temp table sorted_page as
select array_agg(id order by work_date desc, id desc) ids from (
  select id, work_date from daily_site_reports where archived_at is null order by work_date desc, id desc limit 51 offset 10) s;
grant all on sorted_page to authenticated;
set local enable_indexscan = on; set local enable_indexonlyscan = on; set local enable_seqscan = off;
select is((select array_agg(id order by work_date desc, id desc) from (
  select id, work_date from daily_site_reports where archived_at is null order by work_date desc, id desc limit 51 offset 10) s),
  (select ids from sorted_page), 'the page read through the index is the page the sort gave');
select is((select cardinality(ids) from sorted_page), 51, 'the page holds 51 reports');
select ok(not exists (select 1 from daily_site_reports r where r.archived_at is not null and r.id in (select unnest(ids) from sorted_page)), 'archived reports are not in the page');
select * from finish();
rollback;
