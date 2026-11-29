-- LOCAL ONLY (#3014, OD-PERF-2). Before/after plan of the work-order billing list (the pm-work-orders screen read) on the large-org seed
-- (scripts/perf/large-org-seed.sql + large-org-field-seed.sql), run on a database that has migration 2844 applied:
--   psql "$LOCAL_DB_URL" -f scripts/perf/wob-scope-explain.sql      (inside scripts/with-db-lock.sh; everything rolls back)
-- wob_2769 is the view as 2769 had it (one project_money_in_scope() call per work order); work_order_billing is 2844's.
-- Also prints, per role, how many rows each view returns and that they are the same rows (extra/missing must be 0).
\set ON_ERROR_STOP on
\timing on
begin;
create view public.wob_2769 with (security_invoker = true) as
  select wo.id as work_order_id, wo.org_id, wo.project_id, wo.status, wo.wo_number, wo.title, wo.closed_at, wo.currency,
         coalesce(wo.closing_value,case when wo.tax_treatment='inclusive' then wo.order_value-wo.tax_amount else wo.order_value end) as order_net,
         coalesce(sum(l.billed) filter(where l.submitted),0) as invoiced,
         coalesce(sum(l.billed) filter(where not l.submitted),0) as pending,
         coalesce(sum(l.billed) filter(where l.paid),0) as paid,
         coalesce(wo.closing_value,case when wo.tax_treatment='inclusive' then wo.order_value-wo.tax_amount else wo.order_value end)-coalesce(sum(l.billed),0) as remaining,
         coalesce(bool_and(l.billed is not null and l.currency=wo.currency) filter(where l.record_id is not null),true) as figures_complete,
         count(l.record_id)::int as line_count,(count(l.record_id) filter(where l.submitted and not l.paid))::int as unpaid_count
    from public.work_orders wo left join public.work_order_billing_lines l on l.work_order_id=wo.id and l.org_id=wo.org_id
   where (select public.money_read_is_internal()) or public.project_money_in_scope(wo.project_id)
   group by wo.id;
grant select on public.wob_2769 to authenticated;
create temp table who (k text, uid uuid); grant all on who to authenticated;
insert into who select k, md5('lf-user-' || k)::uuid from (values ('project_manager-1'),('project_manager-25'),('finance_officer-1'),('executive-1'),('administrator-1'),('site_supervisor-1')) v(k);
create function pg_temp.as_user(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select uid from who where k = p_k), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.compare(p_k text) returns text language plpgsql as $$
declare e int; m int; n int;
begin
  perform pg_temp.as_user(p_k);
  select count(*) into e from (select * from public.work_order_billing except all select * from public.wob_2769) x;
  select count(*) into m from (select * from public.wob_2769 except all select * from public.work_order_billing) x;
  select count(*) into n from public.work_order_billing;
  return p_k || ': ' || n || ' rows, ' || e || ' extra, ' || m || ' missing';
end $$;
grant execute on function pg_temp.as_user(text), pg_temp.compare(text) to authenticated;
set local role authenticated;
\echo '## row identity per role (extra and missing must be 0)'
select pg_temp.compare('project_manager-1');
select pg_temp.compare('project_manager-25');
select pg_temp.compare('finance_officer-1');
select pg_temp.compare('executive-1');
select pg_temp.compare('administrator-1');
select pg_temp.compare('site_supervisor-1');
select pg_temp.as_user('project_manager-1');
\echo '## BEFORE (2769 view), project manager'
explain (analyze, buffers) select work_order_id, project_id, status, currency, order_net, invoiced, pending, paid, remaining, figures_complete, line_count, unpaid_count from public.wob_2769 order by work_order_id limit 1000 offset 0;
\echo '## AFTER (2844 view), project manager'
explain (analyze, buffers) select work_order_id, project_id, status, currency, order_net, invoiced, pending, paid, remaining, figures_complete, line_count, unpaid_count from public.work_order_billing order by work_order_id limit 1000 offset 0;
select pg_temp.as_user('administrator-1');
\echo '## BEFORE (2769 view), administrator'
explain (analyze, buffers) select work_order_id, project_id, status, currency, order_net, invoiced, pending, paid, remaining, figures_complete, line_count, unpaid_count from public.wob_2769 order by work_order_id limit 1000 offset 0;
\echo '## AFTER (2844 view), administrator'
explain (analyze, buffers) select work_order_id, project_id, status, currency, order_net, invoiced, pending, paid, remaining, figures_complete, line_count, unpaid_count from public.work_order_billing order by work_order_id limit 1000 offset 0;
rollback;
