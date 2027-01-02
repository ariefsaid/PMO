-- 3369_project_actuals_add_invoices_once.test.sql — the cost by category adds up the invoices of a project one time. Migrations under test: 3369, and 3390, which moved the step to project_purchases_paid.
-- The figures and refusals are tested in 3326. This file looks at the step itself, because the same answer comes back when it is slow.
-- MUTATION NOTES: drop "materialized" at mut:invoices_once ... 'PAI-001 ...'
begin;
create extension if not exists pgtap;
select plan(2);
select matches(pg_get_functiondef('public.project_purchases_paid(uuid)'::regprocedure), 'invoiced as materialized \(', 'PAI-001 the sums of the invoices are stored once');
select is((select p.prosecdef from pg_proc p where p.oid = 'public.project_finance_actuals(uuid)'::regprocedure), false, 'PAI-002 the read still runs with the rights of the reader');
select * from finish();
rollback;
