-- LOCAL ONLY. Run only by scripts/perf/limited-server.sh check and scripts/perf/daily-sales-explain.sh on the test box; never by seed.sql or CI, never against a cloud database.
-- Contract items and progress lines for the daily site reports that scripts/perf/large-org-field-seed.sql wrote, so that the daily sales
-- reads (3189) can be timed on a large organisation: 5 contract items on each of the 30 field projects, each on every work order of its
-- project, and 5 lines on each of the 18,000 reports (90,000 lines). The reports of the last five days are sent and not validated, so that
-- the rate in force is looked up for them. Invented data only. Run after both large-org seeds, inside the stack's DB lock:
--   psql "$LOCAL_DB_URL" -f scripts/perf/daily-sales-seed.sql
-- Not re-runnable: UNDO is `supabase db reset`.
\set ON_ERROR_STOP on
begin;
set local session_replication_role = replica;

insert into public.boq_items (org_id, project_id, item_code, description, unit, quantity, rate)
select '00000000-0000-0000-0000-000000000001', p.project_id, 'DS-' || k, 'Perf item ' || k, 'm', 1000000, 1000 * k
  from (select distinct project_id from public.work_orders where wo_number like 'LF-WO-%') p cross join generate_series(1, 5) k;
insert into public.work_order_lines (org_id, work_order_id, boq_item_id, quantity)
select wo.org_id, wo.id, bi.id, 100000
  from public.work_orders wo join public.boq_items bi on bi.project_id = wo.project_id and bi.item_code like 'DS-%'
 where wo.wo_number like 'LF-WO-%';

insert into public.dsr_progress_lines (org_id, report_id, work_order_id, position, work_order_line_id, quantity, unit, reported_quantity, reported_unit,
                                       reported_at, frozen_rate, frozen_rate_source, frozen_amount, frozen_at)
select d.org_id, d.id, d.work_order_id, k, wl.id, q.n, 'm', q.n, 'm', d.submitted_at, bi.rate, 'contract', q.n * bi.rate, d.validated_at
  from public.daily_site_reports d
  join public.work_orders wo on wo.id = d.work_order_id and wo.wo_number like 'LF-WO-%'
  cross join generate_series(1, 5) k
  join public.boq_items bi on bi.project_id = d.project_id and bi.item_code = 'DS-' || k
  join public.work_order_lines wl on wl.work_order_id = d.work_order_id and wl.boq_item_id = bi.id
  cross join lateral (select 1 + abs(hashtext(d.id::text || k)) % 20 as n) q;

update public.daily_site_reports d set status = 'submitted', validated_by = null, validated_at = null
 where d.work_date >= current_date - 5 and d.work_order_id in (select id from public.work_orders where wo_number like 'LF-WO-%');
update public.dsr_progress_lines l set frozen_rate = null, frozen_rate_source = null, frozen_amount = null, frozen_at = null
  from public.daily_site_reports d where d.id = l.report_id and d.status = 'submitted';
commit;
analyze public.dsr_progress_lines; analyze public.daily_site_reports; analyze public.boq_items; analyze public.work_order_lines;
