-- 3343: the management pack reads the billed work once and hands its groups to the next steps as lists. Figures are counted by hand.
-- Rows that a list can lose: work without a project, work of a project that the pack does not list, and a month with unknown work of two projects.
begin;
create extension if not exists pgtap;
select plan(11);

insert into organizations (id, name, default_currency, default_timezone) values
  ('33430000-0000-0000-0000-00000000000a', '3343 A', 'IDR', 'UTC'), ('33430000-0000-0000-0000-00000000000b', '3343 B', 'IDR', 'UTC');
insert into auth.users (id, email) select ('33430000-0000-0000-0000-0000000000a' || n)::uuid, '3343-' || n || '@example.test' from generate_series(1, 3) n;
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, built_in_role, status) values
  ('33430000-0000-0000-0000-0000000000a1', '33430000-0000-0000-0000-00000000000a', 'Exec', '3343-1@example.test', 'Executive', null, 'active'),
  ('33430000-0000-0000-0000-0000000000a2', '33430000-0000-0000-0000-00000000000b', 'Other', '3343-2@example.test', 'Executive', null, 'active'),
  ('33430000-0000-0000-0000-0000000000a3', '33430000-0000-0000-0000-00000000000a', 'Operations', '3343-3@example.test', 'Executive', 'operational_manager', 'active');
-- d1 is on hand. d2 is a sale and has work in the window, so the pack lists it. d3 is a sale and has older work only, so the pack does not list it.
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, pmo_project_number)
  select ('33430000-0000-0000-0000-0000000000d' || n)::uuid, '33430000-0000-0000-0000-00000000000a', 'P' || n, s::project_status, 'IDR', 1000, 'exclusive', 0, '3343-' || n
    from (values (1, 'Ongoing Project'), (2, 'Leads'), (3, 'Leads')) p(n, s);
insert into sales_invoices (org_id, project_id, si_number, invoice_date, amount, status, currency, tax_treatment, tax_amount, billing_kind)
  select '33430000-0000-0000-0000-00000000000a', case when p is not null then ('33430000-0000-0000-0000-0000000000' || p)::uuid end, '3343-' || n, d::date, a, s, c, 'exclusive', 0, k
    from (values (1, 'd1', '2026-10-05', 100, 'Unpaid', 'IDR', 'contract'), (2, 'd1', '2026-10-20', 30, 'Paid', 'IDR', 'other'), (3, 'd2', '2026-11-01', 50, 'Submitted', 'USD', 'contract'),
                 (4, 'd1', '2026-03-01', 7, 'Paid', 'IDR', 'contract'), (5, 'd3', '2026-02-01', 9, 'Paid', 'IDR', 'contract'), (6, 'd3', '2026-03-01', 4, 'Paid', 'IDR', 'contract'),
                 (7, null, '2026-10-09', 3, 'Paid', 'IDR', 'contract'), (8, 'd1', '2026-10-01', null, 'Unpaid', 'IDR', 'contract'), (9, 'd2', '2026-10-01', null, 'Unpaid', 'IDR', 'contract'),
                 (10, 'd1', null, 11, 'Unpaid', 'IDR', 'contract'), (11, 'd1', '2026-10-05', 500, 'Draft', 'IDR', 'contract'), (12, 'd1', '2026-12-05', 600, 'Paid', 'IDR', 'contract')) i(n, p, d, a, s, c, k);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('33430000-0000-0000-0000-0000000000b1', '33430000-0000-0000-0000-00000000000a', '33430000-0000-0000-0000-0000000000d1', 'A', 'Line', 'm', 100, 2);
insert into project_progress_entries (id, org_id, project_id, month, pct_complete, entered_by)
  select ('33430000-0000-0000-0000-0000000000e' || n)::uuid, '33430000-0000-0000-0000-00000000000a', ('33430000-0000-0000-0000-0000000000d' || p)::uuid, m::date, n * 10, '33430000-0000-0000-0000-0000000000a1'
    from (values (1, 1, '2026-07-01'), (2, 1, '2026-08-01'), (3, 1, '2026-11-01'), (4, 3, '2026-10-01')) e(n, p, m);
insert into progress_assessment_quantities (org_id, entry_id, boq_item_id, quantity_to_date) values
  ('33430000-0000-0000-0000-00000000000a', '33430000-0000-0000-0000-0000000000e2', '33430000-0000-0000-0000-0000000000b1', 20), ('33430000-0000-0000-0000-00000000000a', '33430000-0000-0000-0000-0000000000e3', '33430000-0000-0000-0000-0000000000b1', 30);
set local session_replication_role = origin;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33430000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
create temp table k on commit drop as select get_management_pack('2026-10-01', '2026-11-01') as j;
-- a short form of the rows: the last two characters of the project, then the named values
create function pg_temp.rows(p text, variadic f text[]) returns text language sql stable as $$
  select string_agg(coalesce(right(x->>'project_id', 2), '-') || (select string_agg(' ' || coalesce(x->>n, 'null'), '' order by o) from unnest(f) with ordinality c(n, o)), ', ' order by i) from k, jsonb_array_elements(j->p) with ordinality e(x, i) $$;
select is((select jsonb_path_query_array(j, '$.projects[*].name') from k), '["P1", "P2"]', 'the pack lists the project on hand and the sale with work in the window');
select is(pg_temp.rows('invoiced', 'month', 'currency', 'net', 'invoice_count', 'other_net', 'other_count'), 'd1 2026-10-01 IDR 130.00 2 30.00 1, - 2026-10-01 IDR 3.00 1 0 0, d2 2026-11-01 USD 50.00 1 0 0', 'billed work in the window for each month, with the other billing inside');
select is(pg_temp.rows('invoiced_before', 'currency', 'net', 'invoice_count'), 'd1 IDR 7.00 1', 'billed work before the window of a listed project');
select is((select j->'invoiced_history' from k), '[{"net": 13.00, "currency": "IDR", "invoice_count": 2}]', 'older work of a project that is not listed stays in the history');
select is((select j->'unpriced' from k), '[{"month": "2026-10-01", "currency": "IDR", "invoice_count": 2}]', 'unknown work of two projects is one row for the month');
select is(pg_temp.rows('unpriced_by_project', 'month', 'invoice_count'), 'd1 2026-10-01 1, d2 2026-10-01 1', 'and one row for each project');
select is((select j->>'undated_invoice_count' from k), '1', 'an invoice without a date is counted apart');
select is(pg_temp.rows('progress', 'month', 'pct_complete'), 'd1 2026-08-01 20.00, d1 2026-11-01 30.00', 'progress of listed projects, with the last month before the window');
select is(pg_temp.rows('earned', 'month', 'earned_value'), 'd1 2026-09-01 40.00, d1 2026-10-01 40.00, d1 2026-11-01 60.00', 'earned value from the month before the window on');
select set_config('request.jwt.claims', '{"sub":"33430000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select throws_ok($$select get_management_pack()$$, '42501', 'not authorized', 'the Operational Manager is refused as before');
select set_config('request.jwt.claims', '{"sub":"33430000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select j - 'from' - 'to' - 'timezone' - 'org_currency' from (select get_management_pack() j) x),
  '{"earned": [], "invoiced": [], "progress": [], "projects": [], "unpriced": [], "invoice_counts": [], "invoiced_before": [], "invoiced_history": [], "unpriced_by_project": [], "undated_invoice_count": 0}',
  'another organisation without projects gets empty lists');
select * from finish();
rollback;
