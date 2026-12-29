-- LOCAL ONLY (#2480). Never run by seed.sql; never against a cloud database. The speed checks load it on their own stack.
-- Adds 500 projects (default org, mixed stages, ~10% archived), 5,000 purchases, 5,000 sales invoices and 20,000
-- timesheet lines to the seeded local stack, so reads can be timed at the size of a large organisation. Invented data only.
-- Run inside scripts/with-db-lock.sh after `supabase db reset`:
--   psql "$LOCAL_DB_URL" -f scripts/perf/large-org-seed.sql
-- Re-runnable: it removes this script's own rows first (code/title prefix 'LG-'), then re-inserts them.
-- UNDO: `supabase db reset` (the deletes above also clear this script's rows before a re-run).
-- Each count is a parameter. Use 30 projects or more: the invoices and timesheet lines are spread over the live ones.
--   psql "$LOCAL_DB_URL" -v projects=800 -v purchases=8000 -v invoices=10000 -v timesheet_lines=40000 -f scripts/perf/large-org-seed.sql
\set ON_ERROR_STOP on
\if :{?projects}
\else
  \set projects 500
\endif
\if :{?purchases}
\else
  \set purchases 5000
\endif
\if :{?invoices}
\else
  \set invoices 5000
\endif
\if :{?timesheet_lines}
\else
  \set timesheet_lines 20000
\endif
begin;

-- Idempotence: the rows that point to projects go first. A timesheet takes its lines with it.
delete from public.sales_invoices where si_number like 'LG-SI-%';
delete from public.timesheets where id in (select timesheet_id from public.timesheet_entries where notes like 'Large Org Timesheet Line %');
delete from public.procurements where title like 'Large Org Purchase %';
delete from public.projects     where code  like 'LG-%';

insert into public.projects (code, name, status, project_manager_id, contract_value, currency, tax_treatment, tax_amount,
                            budget, start_date, end_date, archived_at)
select 'LG-' || lpad(n::text, greatest(4, length(n::text)), '0'),
       'Large Org Project ' || n,
       (array['Ongoing Project','Ongoing Project','Close Out','Internal Project','Leads','Negotiation'])[1 + n % 6]::project_status,
       '00000000-0000-0000-0000-0000000000a2',
       1000000 + n * 1000, 'IDR', 'exclusive', 0,
       800000 + n * 800,
       date '2025-01-01' + (n % 300), date '2026-01-01' + (n % 300),
       case when n % 10 = 0 then now() else null end
  from generate_series(1, :projects) n;

insert into public.procurements (title, project_id, requested_by_id, status, total_value, currency)
select 'Large Org Purchase ' || n,
       (select id from public.projects where code = 'LG-' || lpad((1 + n % :projects)::text, greatest(4, length((1 + n % :projects)::text)), '0')),
       '00000000-0000-0000-0000-0000000000a2', 'Draft', n, 'IDR'
  from generate_series(1, :purchases) n;

-- The live delivery projects carry the invoices and the hours.
create temp table lg_live on commit drop as
select row_number() over (order by code)::int - 1 as i, count(*) over ()::int as total, id, contract_value
  from public.projects
 where code like 'LG-%' and status in ('Ongoing Project', 'Close Out') and archived_at is null;

-- One approved week per person and 20 lines (4 projects, 2 hours each, Monday to Friday), from two weeks ago backwards.
-- A week that already has a sheet is left alone.
create temp table lg_sheets on commit drop as
select row_number() over (order by w, p.id)::int as s, p.id as user_id, date_trunc('week', current_date)::date - 7 * w as week
  from public.profiles p
 cross join generate_series(2, 2 + :timesheet_lines / 20 + (select count(*)::int from public.timesheets)) w
 where p.org_id = '00000000-0000-0000-0000-000000000001' and p.status = 'active'
   and p.role in ('Executive', 'Project Manager', 'Engineer')
   and not exists (select 1 from public.timesheets t
                    where t.user_id = p.id and t.week_start_date = date_trunc('week', current_date)::date - 7 * w)
 order by 1 limit (:timesheet_lines + 19) / 20;

-- Settled history, triggers off as in large-org-field-seed.sql: the guards refuse an insert that is already approved or billed.
set local session_replication_role = replica;

-- Per 10 invoices of a project: 6 paid, 2 unpaid, 1 half paid, 1 draft. All invoices of a project add up to at most 90% of its contract.
insert into public.sales_invoices (id, org_id, project_id, customer_id, si_number, invoice_date, erp_due_date, amount, tax_amount,
                                   tax_treatment, currency, status, erp_docstatus, erp_outstanding_amount, pmo_native)
select md5('lg-invoice-' || n)::uuid, '00000000-0000-0000-0000-000000000001', p.id, c.id,
       'LG-SI-' || lpad(n::text, greatest(5, length(n::text)), '0'), d.day, d.day + 30, a.amount, 0, 'exclusive', 'IDR',
       case when a.step < 6 then 'Paid' when a.step < 9 then 'Unpaid' else 'Draft' end,
       case when a.step < 9 then 1 else 0 end,
       case when a.step < 6 then 0 when a.step = 8 then round(a.amount / 2, 2) when a.step < 8 then a.amount end, false
  from generate_series(1, :invoices) n
  join lg_live p on p.i = n % p.total
  left join (select row_number() over (order by id)::int - 1 as i, count(*) over ()::int as total, id
               from public.companies
              where org_id = '00000000-0000-0000-0000-000000000001' and type = 'Client') c on c.i = p.i % c.total
 cross join lateral (select current_date - 1 - (n * 7) % 730 as day) d
 cross join lateral (select trunc(p.contract_value * 0.9 / ceil(:invoices::numeric / p.total), 2) as amount,
                             (n / p.total + p.i) % 10 as step) a;

insert into public.timesheets (id, org_id, user_id, week_start_date, status, submitted_at, approved_by, approved_at)
select md5('lg-timesheet-' || s)::uuid, '00000000-0000-0000-0000-000000000001', user_id, week, 'Approved',
       week + interval '4 days 17 hours',
       case when user_id = '00000000-0000-0000-0000-0000000000a2' then '00000000-0000-0000-0000-0000000000a1'::uuid
            else '00000000-0000-0000-0000-0000000000a2'::uuid end,
       week + interval '7 days 9 hours'
  from lg_sheets;

insert into public.timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours, notes)
select '00000000-0000-0000-0000-000000000001', md5('lg-timesheet-' || s.s)::uuid, p.id, s.week + (n - 1) % 5, 2,
       'Large Org Timesheet Line ' || n
  from generate_series(1, :timesheet_lines) n
  join lg_sheets s on s.s = 1 + (n - 1) / 20
  join lg_live p on p.i = (4 * s.s + ((n - 1) % 20) / 5) % p.total;

set local session_replication_role = origin;

analyze public.projects; analyze public.procurements; analyze public.sales_invoices;
analyze public.timesheets; analyze public.timesheet_entries;
commit;
