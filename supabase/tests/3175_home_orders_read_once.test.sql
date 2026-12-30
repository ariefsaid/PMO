-- 3175: the figures of a budget line read the open amount of all orders at once. They equal the old order-by-order figures, on the
-- PMO basis and on the ledger basis, and the function no longer asks for one order at a time. The old body lives here for the comparison.
begin;
create extension if not exists pgtap;
select plan(8);

CREATE OR REPLACE FUNCTION pg_temp.old_line_figures(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, category budget_category, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  if p_project_ids = '{}' then return; end if;   -- mut:no_projects_no_work
  return query
  with g as materialized (
    select public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) as ok,
           public.auth_org_id() as org_id,
           public.org_reads_erp_ledger() as erp
  ), v as materialized (
    select bv.project_id, bv.currency from public.budget_versions bv, g
     where g.ok and bv.org_id = g.org_id and bv.project_id = any (p_project_ids) and bv.status = 'Active'
  ), reserved as (
    -- Reserved (ADR-0034). The request being decided is 'Requested', so it is never in its own sum. DD-APR-5: each
    -- request counts at least zero, so a negative row that predates the CHECKs cannot make room on the line.
    select pr.project_id, pr.budget_category as category,
           sum(greatest(0, pr.total_value,
             coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = pr.id), 0))) as amount,
           bool_or(pr.currency is distinct from v.currency) as foreign_amount
      from public.procurements pr join v on v.project_id = pr.project_id, g
     where pr.org_id = g.org_id and pr.budget_category is not null
       and pr.status in ('Approved','Vendor Quoted','Quote Selected')
     group by pr.project_id, pr.budget_category
  ), open_orders as (
    -- Open orders: what the order total holds beyond recorded spending (0560, 0858).
    select pr.project_id, pr.budget_category as category,
           sum(greatest(0, public.procurement_open_commitment(pr))) as amount,
           bool_or(pr.currency is distinct from v.currency) as foreign_amount
      from public.procurements pr join v on v.project_id = pr.project_id, g
     where pr.org_id = g.org_id and pr.budget_category is not null
       and pr.status in ('Ordered','Received','Vendor Invoiced','Paid')
     group by pr.project_id, pr.budget_category
  ), claims as (
    -- 0247 (#775, DD-EXP-2): approved and paid expense CLAIMS on this line are spend too. Advances are not: cash in
    -- custody is not cost, and counting it and the claims that settle it would count twice. The claim being decided
    -- is 'Submitted', so it is never in its own sum. A claim whose approval is posted to the ledger (0270) is in the
    -- ledger actual already.
    select c.project_id, c.budget_category as category,
           coalesce(sum(greatest(0, c.amount)) filter (where g.erp or c.status = 'Approved'), 0) as amount,   -- 3112: a paid claim is in the recorded spending already   -- mut:claims_line_once
           bool_or(c.currency is distinct from v.currency) as foreign_amount
      from public.expense_claims c join v on v.project_id = c.project_id, g
     where c.org_id = g.org_id and c.budget_category is not null
       and c.kind = 'claim' and c.status in ('Approved','Paid')
       and not (g.erp and exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
                and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))
     group by c.project_id, c.budget_category
  ), keys as (
    select k.project_id, k.category from reserved k
    union select k.project_id, k.category from open_orders k
    union select k.project_id, k.category from claims k
  )
  select k.project_id, k.category,
         jsonb_build_object('other_used', coalesce(r.amount, 0) + coalesce(o.amount, 0) + coalesce(c.amount, 0),
                            'foreign', coalesce(r.foreign_amount, false) or coalesce(o.foreign_amount, false)
                                       or coalesce(c.foreign_amount, false))
    from keys k
    left join reserved r on r.project_id = k.project_id and r.category = k.category
    left join open_orders o on o.project_id = k.project_id and o.category = k.category
    left join claims c on c.project_id = k.project_id and c.category = k.category
  ;
end $function$;
grant execute on function pg_temp.old_line_figures(uuid[]) to authenticated;

insert into organizations (id, name, default_currency) values ('31750000-0000-0000-0000-0000000000a0', '3175 A', 'IDR'), ('31750000-0000-0000-0000-0000000000e0', '3175 E', 'IDR');
insert into auth.users (id, email) values ('31750000-0000-0000-0000-0000000000a1', '3175-a@example.test'), ('31750000-0000-0000-0000-0000000000a2', '3175-b@example.test'), ('31750000-0000-0000-0000-0000000000e1', '3175-e@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31750000-0000-0000-0000-0000000000a1', '31750000-0000-0000-0000-0000000000a0', 'A Finance', '3175-a@example.test', 'Finance', 'active'),
  ('31750000-0000-0000-0000-0000000000a2', '31750000-0000-0000-0000-0000000000a0', 'A Engineer', '3175-b@example.test', 'Engineer', 'active'),
  ('31750000-0000-0000-0000-0000000000e1', '31750000-0000-0000-0000-0000000000e0', 'E Finance', '3175-e@example.test', 'Finance', 'active');
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, connected_by, connected_at)
values ('31750000-0000-0000-0000-0000000000e0', 'erpnext', 'https://erp.example.test', 'ref', 'active', '31750000-0000-0000-0000-0000000000e1', now());
insert into projects (id, org_id, name, status, currency) values
  ('31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a0', 'Mixed orders', 'Ongoing Project', 'IDR'), ('31750000-0000-0000-0000-0000000000d2', '31750000-0000-0000-0000-0000000000a0', 'No orders', 'Ongoing Project', 'IDR'),
  ('31750000-0000-0000-0000-0000000000d3', '31750000-0000-0000-0000-0000000000e0', 'Ledger orders', 'Ongoing Project', 'IDR');
insert into budget_versions (id, org_id, project_id, name, version, status, currency) values
  ('31750000-0000-0000-0000-0000000000b1', '31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-0000000000d1', 'v1', 1, 'Draft', 'IDR'), ('31750000-0000-0000-0000-0000000000b2', '31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-0000000000d2', 'v1', 1, 'Draft', 'IDR'),
  ('31750000-0000-0000-0000-0000000000b3', '31750000-0000-0000-0000-0000000000e0', '31750000-0000-0000-0000-0000000000d3', 'v1', 1, 'Draft', 'IDR');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-0000000000b1', 'Materials', 90000), ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-0000000000b2', 'Materials', 1000), ('31750000-0000-0000-0000-0000000000e0', '31750000-0000-0000-0000-0000000000b3', 'Materials', 90000);
update budget_versions set status = 'Active', activated_at = now() - interval '2 days' where id in ('31750000-0000-0000-0000-0000000000b1', '31750000-0000-0000-0000-0000000000b2', '31750000-0000-0000-0000-0000000000b3');
insert into procurements (id, org_id, title, project_id, requested_by_id, status, total_value, budget_category, currency, origin) values
  ('31750000-0000-0000-0000-000000000001', '31750000-0000-0000-0000-0000000000a0', 'not paid', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Ordered', 1000, 'Materials', 'IDR', null),
  ('31750000-0000-0000-0000-000000000002', '31750000-0000-0000-0000-0000000000a0', 'part paid, tax on top', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Vendor Invoiced', 2000, 'Materials', 'IDR', null),
  ('31750000-0000-0000-0000-000000000003', '31750000-0000-0000-0000-0000000000a0', 'two payments', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Paid', 5000, 'Materials', 'IDR', null),
  ('31750000-0000-0000-0000-000000000004', '31750000-0000-0000-0000-0000000000a0', 'paid in another currency', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Paid', 700, 'Materials', 'IDR', null),
  ('31750000-0000-0000-0000-000000000005', '31750000-0000-0000-0000-0000000000a0', 'linked', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Paid', 900, 'Materials', 'IDR', 'erp_link'),
  ('31750000-0000-0000-0000-000000000006', '31750000-0000-0000-0000-0000000000a0', 'foreign order', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Received', 40, 'Labor', 'USD', null),
  ('31750000-0000-0000-0000-000000000007', '31750000-0000-0000-0000-0000000000a0', 'reserved only', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Approved', 333, 'Materials', 'IDR', null),
  ('31750000-0000-0000-0000-000000000008', '31750000-0000-0000-0000-0000000000a0', 'waiting', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a2', 'Requested', 77777, 'Materials', 'IDR', null),
  ('31750000-0000-0000-0000-000000000009', '31750000-0000-0000-0000-0000000000a0', 'no line', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Ordered', 55555, null, 'IDR', null),
  ('31750000-0000-0000-0000-00000000000a', '31750000-0000-0000-0000-0000000000a0', 'cancelled', '31750000-0000-0000-0000-0000000000d1', '31750000-0000-0000-0000-0000000000a1', 'Cancelled', 66666, 'Materials', 'IDR', null),
  ('31750000-0000-0000-0000-00000000000b', '31750000-0000-0000-0000-0000000000e0', 'ledger order', '31750000-0000-0000-0000-0000000000d3', '31750000-0000-0000-0000-0000000000e1', 'Ordered', 1200, 'Materials', 'IDR', null),
  ('31750000-0000-0000-0000-00000000000c', '31750000-0000-0000-0000-0000000000e0', 'ledger order, invoiced', '31750000-0000-0000-0000-0000000000d3', '31750000-0000-0000-0000-0000000000e1', 'Vendor Invoiced', 3000, 'Materials', 'IDR', null);
insert into procurement_invoices (org_id, procurement_id, vi_number, status, invoice_date, amount, currency, tax_treatment, tax_amount, erp_docstatus) values
  ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-000000000002', '3175-I1', 'Received', current_date, 2000, 'IDR', 'exclusive', 220, null),
  ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-000000000003', '3175-I2', 'Received', current_date, 1500, 'IDR', 'inclusive', 100, null),
  ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-000000000003', '3175-I3', 'Received', current_date, 1500, 'IDR', 'exclusive', 100, null),
  ('31750000-0000-0000-0000-0000000000e0', '31750000-0000-0000-0000-00000000000c', '3175-I4', 'Received', current_date, 1800, 'IDR', 'exclusive', 0, 1);
insert into payments (org_id, procurement_id, amount, currency, status, date) values
  ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-000000000002', 1110, 'IDR', 'Paid', current_date),
  ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-000000000003', 1000, 'IDR', 'Paid', current_date), ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-000000000003', 600, 'IDR', 'Paid', current_date),
  ('31750000-0000-0000-0000-0000000000a0', '31750000-0000-0000-0000-000000000004', 50, 'USD', 'Paid', current_date);

set local request.jwt.claims = '{"sub":"31750000-0000-0000-0000-0000000000a1","role":"authenticated"}';
set local role authenticated;
select results_eq(
  $$select * from spend_approval_line_figures(array['31750000-0000-0000-0000-0000000000d1','31750000-0000-0000-0000-0000000000d2']::uuid[]) order by 1, 2$$,
  $$select * from pg_temp.old_line_figures(array['31750000-0000-0000-0000-0000000000d1','31750000-0000-0000-0000-0000000000d2']::uuid[]) order by 1, 2$$,
  'PMO basis: every line keeps the figures of the order-by-order read');
select is((select (figures->>'other_used')::numeric from spend_approval_line_figures(array['31750000-0000-0000-0000-0000000000d1']::uuid[]) where category = 'Materials'),
  (select 333 + sum(greatest(0, procurement_open_commitment(p))) from procurements p where p.project_id = '31750000-0000-0000-0000-0000000000d1' and p.budget_category = 'Materials'
      and p.status in ('Ordered','Received','Vendor Invoiced','Paid')),
  'the Materials line holds its reserved request and each open order once');
select cmp_ok((select (figures->>'other_used')::numeric from spend_approval_line_figures(array['31750000-0000-0000-0000-0000000000d1']::uuid[]) where category = 'Materials'), '>', 2933::numeric,
  'the paid and part-paid orders add their open rest');
select is((select (figures->>'foreign')::boolean from spend_approval_line_figures(array['31750000-0000-0000-0000-0000000000d1']::uuid[]) where category = 'Labor'), true,
  'an order in another currency still marks its line');
select is_empty($$select * from spend_approval_line_figures(array['31750000-0000-0000-0000-0000000000d3']::uuid[])$$, 'another organisation''s project gives nothing');

reset role;
set local request.jwt.claims = '{"sub":"31750000-0000-0000-0000-0000000000e1","role":"authenticated"}';
set local role authenticated;
select results_eq(
  $$select * from spend_approval_line_figures(array['31750000-0000-0000-0000-0000000000d3']::uuid[]) order by 1, 2$$,
  $$select * from pg_temp.old_line_figures(array['31750000-0000-0000-0000-0000000000d3']::uuid[]) order by 1, 2$$,
  'ledger basis: every line keeps the figures of the order-by-order read');
select is((select (figures->>'other_used')::numeric from spend_approval_line_figures(array['31750000-0000-0000-0000-0000000000d3']::uuid[])), 2400::numeric,
  'ledger basis: 1,200 not invoiced plus 1,200 left of 3,000');

reset role;
create or replace function procurement_open_commitment(p procurements) returns numeric language plpgsql stable as $$ begin raise exception 'one order was asked for'; end $$;
set local role authenticated;
select lives_ok($$select * from spend_approval_line_figures(array['31750000-0000-0000-0000-0000000000d3']::uuid[])$$, 'no order is read one at a time');   -- mut:orders_read_once
select * from finish();
rollback;
