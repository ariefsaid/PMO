-- 3111_contract_drawdown.test.sql (#3800). Migration under test: 3111_contract_drawdown.sql.
-- Only Contract billing uses up a contract (DD-BKIND-1), in every reader. A recovered down payment cannot be cancelled.
-- The over-quantity block also covers a claim without a work order.
begin;
create extension if not exists pgtap;
select plan(31);
-- #2745: the figures of a refusal travel in its DETAIL, so the app never reads them out of the sentence.
create or replace function pg_temp.refusal_figures(p_sql text) returns jsonb language plpgsql as $f$
declare d text;
begin
  execute p_sql; return '"not refused"';
exception when others then get stacked diagnostics d = pg_exception_detail; return nullif(d, '')::jsonb;
end $f$;
grant execute on function pg_temp.refusal_figures(text) to authenticated;
create function pg_temp.err(q text) returns text language plpgsql as $f$ begin execute q; return null; exception when others then return sqlerrm; end $f$;
create function pg_temp.act_as(p text) returns void language sql as $f$ select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $f$;

insert into organizations (id, name, default_currency, default_timezone) values ('31110000-0000-0000-0000-000000000001', 'Drawdown Org', 'USD', 'UTC');
insert into auth.users (id, email) values ('31110000-0000-0000-0000-0000000000a1', 'dd-fin@example.invalid'), ('31110000-0000-0000-0000-0000000000a2', 'dd-fin2@example.invalid'), ('31110000-0000-0000-0000-0000000000a3', 'dd-admin@example.invalid');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31110000-0000-0000-0000-0000000000a1', '31110000-0000-0000-0000-000000000001', 'DD Fin', 'dd-fin@example.invalid', 'Finance', 'active'),
  ('31110000-0000-0000-0000-0000000000a2', '31110000-0000-0000-0000-000000000001', 'DD Fin2', 'dd-fin2@example.invalid', 'Finance', 'active'),
  ('31110000-0000-0000-0000-0000000000a3', '31110000-0000-0000-0000-000000000001', 'DD Admin', 'dd-admin@example.invalid', 'Admin', 'active');
insert into companies (id, org_id, name, type) values ('31110000-0000-0000-0000-000000000051', '31110000-0000-0000-0000-000000000001', 'DD Client', 'Client');
-- P1 has contract lines and a claim path, P2 has a progress percentage, P3 is billed only.
insert into projects (id, org_id, name, status, contract_value, tax_treatment, tax_amount, currency, tax_rate, tax_base_numerator, tax_base_denominator, subject_to_vat, client_id) values
  ('31110000-0000-0000-0000-0000000000c1', '31110000-0000-0000-0000-000000000001', 'DD P1', 'Ongoing Project', 1000, 'exclusive', 0, 'USD', null, 1, 1, false, '31110000-0000-0000-0000-000000000051'),
  ('31110000-0000-0000-0000-0000000000c2', '31110000-0000-0000-0000-000000000001', 'DD P2', 'Ongoing Project', 1000, 'exclusive', 0, 'USD', null, 1, 1, false, '31110000-0000-0000-0000-000000000051'),
  ('31110000-0000-0000-0000-0000000000c3', '31110000-0000-0000-0000-000000000001', 'DD P3', 'Ongoing Project', 1000, 'exclusive', 0, 'USD', null, 1, 1, false, '31110000-0000-0000-0000-000000000051');
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('31110000-0000-0000-0000-0000000000e1', '31110000-0000-0000-0000-000000000001', '31110000-0000-0000-0000-0000000000c1', 'L1', 'Line 1', 'm3', 100, 10);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, earning_basis) values
  ('31110000-0000-0000-0000-0000000000e2', '31110000-0000-0000-0000-000000000001', '31110000-0000-0000-0000-0000000000c1', 'L2', 'Line 2', 'ls', 1, 500, 'lump_sum');
insert into project_progress_entries (org_id, project_id, month, pct_complete) values
  ('31110000-0000-0000-0000-000000000001', '31110000-0000-0000-0000-0000000000c2', date_trunc('month', now())::date, 50);
insert into sales_invoices (id, org_id, project_id, si_number, invoice_date, amount, erp_outstanding_amount, tax_treatment, tax_amount, currency, status, erp_docstatus, billing_kind)
select ('31110000-0000-0000-0000-000000000f' || p || k)::uuid, '31110000-0000-0000-0000-000000000001', ('31110000-0000-0000-0000-0000000000c' || p)::uuid,
       'SI-DD-' || p || k, (date_trunc('month', now()) - (case k when 3 then interval '30 months' else interval '0' end))::date, case k when 1 then 300 when 2 then 120 else 40 end, 0, 'exclusive', 0,
       'USD', 'Paid', 1, case k when 1 then 'contract' else 'other' end
  from generate_series(2, 3) p, generate_series(1, 3) k;   -- k=3: Other billing before the pack window
insert into sales_invoices (id, org_id, project_id, si_number, invoice_date, amount, erp_outstanding_amount, tax_treatment, tax_amount, currency, status, erp_docstatus, billing_kind) values
  ('31110000-0000-0000-0000-000000000f41', '31110000-0000-0000-0000-000000000001', '31110000-0000-0000-0000-0000000000c3', 'SI-DD-EUR', date_trunc('month', now())::date, 70, 0, 'exclusive', 0, 'EUR', 'Paid', 1, 'other');

select ok(coalesce((select 'security_invoker=true' = any (reloptions) from pg_class where oid = 'public.sales_invoice_work_billed'::regclass), false), 'the billed-work view still reads under the caller''s own rules');
select ok(not has_table_privilege('anon', 'public.sales_invoice_work_billed', 'select'), 'an anonymous caller still cannot read the view');
select ok(not has_function_privilege('authenticated', 'public.project_line_claimed_quantity(uuid,uuid)', 'execute'), 'the claimed-quantity helper is not callable from the app');
-- The guard for this kind of fault: a function that reads the billed-work view either separates the kinds or is known to need both.
select is((select coalesce(string_agg(p.proname, ', ' order by p.proname), '') from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prosrc like '%sales_invoice_work_billed%' and p.prosrc not like '%billing_kind%'
              and p.proname not in ('get_executive_dashboard', 'get_pm_dashboard_projects', 'my_home_needs',   -- revenue and margin: both kinds count
                                    'work_order_billed_months_core', 'work_order_cost_amounts_unrounded',        -- billed on a work order: both kinds count
                                    'assert_sales_invoice_within_work_order',
                                    'project_discipline_revenue')),   -- profit by discipline: both kinds are revenue
          '', 'every reader of billed work separates Contract from Other billing, or is listed here as needing both');
select is((select coalesce(string_agg(viewname, ', ' order by viewname), '') from pg_views
            where schemaname = 'public' and definition like '%sales_invoice_work_billed%' and definition not like '%billing_kind%'
              and viewname not in ('work_order_billing_lines', 'work_order_uninvoiced_acceptance')),   -- billed on a work order: both kinds count
          '', 'every view over billed work separates the kinds, or is listed here as needing both');

set local role authenticated;
select pg_temp.act_as('31110000-0000-0000-0000-0000000000a1');
select is((get_project_billing('31110000-0000-0000-0000-0000000000c2') ->> 'work_billed')::numeric, 300::numeric, 'project billing: Other billing does not use up the contract');
select is((get_project_finances('31110000-0000-0000-0000-0000000000c2') ->> 'remaining_to_invoice')::numeric, 700::numeric, 'project finances already left Other billing out');
select is((select (c ->> 'billed_to_date')::numeric from jsonb_array_elements(get_work_in_hand() -> 'contracts') c where c ->> 'project_id' = '31110000-0000-0000-0000-0000000000c2'), 300::numeric, 'work in hand: Other billing does not use up the contract');
select is((select (c ->> 'incomplete')::boolean from jsonb_array_elements(get_work_in_hand() -> 'contracts') c where c ->> 'project_id' = '31110000-0000-0000-0000-0000000000c3'), false, 'work in hand: an Other invoice in another currency does not make the contract incomplete');
select is((select (c ->> 'billed_to_date')::numeric from jsonb_array_elements(get_work_in_hand() -> 'contracts') c where c ->> 'project_id' = '31110000-0000-0000-0000-0000000000c3'), 300::numeric, 'work in hand: the contract figure is known');
select is((select jsonb_build_array(i ->> 'net', i ->> 'other_net', i ->> 'invoice_count', i ->> 'other_count') from jsonb_array_elements(get_management_pack() -> 'invoiced') i where i ->> 'project_id' = '31110000-0000-0000-0000-0000000000c2')::text, '["420.00", "120.00", "2", "1"]', 'management pack: total billed is unchanged and names its Other part');
select is((select jsonb_build_array(i ->> 'net', i ->> 'other_net', i ->> 'other_count') from jsonb_array_elements(get_management_pack() -> 'invoiced_before') i where i ->> 'project_id' = '31110000-0000-0000-0000-0000000000c2')::text, '["40.00", "40.00", "1"]', 'management pack: the same before the window');
-- P1 nothing earned or billed · P2 earned 500, contract billing 300 · P3 billing basis
select is((select (u ->> 'cents')::bigint from jsonb_array_elements(get_finance_hub_figures() -> 'pack' -> 'unbilled') u where u ->> 'currency' = 'USD'), 20000::bigint, 'finance hub: done, not yet billed is earned 500 less contract billing 300');

-- the down payment
reset role;
insert into project_documents (id, org_id, project_id, category, title, status, author_id, file_path) values
  ('31110000-0000-0000-0000-0000000000d1', '31110000-0000-0000-0000-000000000001', '31110000-0000-0000-0000-0000000000c1', 'Contract', 'DD evidence', 'Approved', '31110000-0000-0000-0000-0000000000a1',
   '31110000-0000-0000-0000-000000000001/31110000-0000-0000-0000-0000000000c1/31110000-0000-0000-0000-0000000000d1/dd.pdf');
set local role authenticated;
create temp table ids (k text primary key, v uuid);
insert into ids select 'dp', create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'down_payment', p_down_payment_amount => 100, p_recovery_pct => 20);
select attach_claim_evidence((select v from ids where k = 'dp'), '31110000-0000-0000-0000-0000000000d1');
select pg_temp.act_as('31110000-0000-0000-0000-0000000000a2');
select lives_ok($q$select create_native_progress_claim_invoice((select v from ids where k = 'dp'))$q$, 'the down payment is invoiced');
select pg_temp.act_as('31110000-0000-0000-0000-0000000000a3');
select lives_ok($q$select transition_native_sales_invoice((select v from ids where k = 'dp'), 'Unpaid')$q$, 'the down payment invoice is approved');
select pg_temp.act_as('31110000-0000-0000-0000-0000000000a1');
insert into ids select 'c1', create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'progress', p_lines => '[{"boq_item_id":"31110000-0000-0000-0000-0000000000e1","quantity":10}]'::jsonb);
select is((select dp_recovery_amount from progress_claims where id = (select v from ids where k = 'c1')), 20::numeric, 'the claim deducts 20 of the down payment');
select throws_ok($q$select transition_native_sales_invoice((select v from ids where k = 'dp'), 'Cancelled')$q$, 'P0001', 'progress claims already deduct this down payment: withdraw them or cancel their invoices first', 'the recovered down payment cannot be cancelled');
select is((select status from sales_invoices where id = (select v from ids where k = 'dp')), 'Unpaid', 'the refused cancel changed nothing');
select lives_ok($q$select withdraw_progress_claim((select v from ids where k = 'c1'))$q$, 'the claim is withdrawn');
select lives_ok($q$select transition_native_sales_invoice((select v from ids where k = 'dp'), 'Cancelled')$q$, 'with no live claim the down payment can be cancelled');

-- the over-quantity block without a work order
select lives_ok($q$select create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'progress', p_lines => '[{"boq_item_id":"31110000-0000-0000-0000-0000000000e1","quantity":60}]'::jsonb)$q$, 'a claim within the contract is created');
select lives_ok($q$select withdraw_progress_claim(create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'progress', p_lines => '[{"boq_item_id":"31110000-0000-0000-0000-0000000000e1","quantity":50}]'::jsonb))$q$, 'on warn, a claim over the contract is still created');
select pg_temp.act_as('31110000-0000-0000-0000-0000000000a3');
update organizations set claim_quantity_over_cap = 'block' where id = '31110000-0000-0000-0000-000000000001';
select pg_temp.act_as('31110000-0000-0000-0000-0000000000a1');
select is(pg_temp.err($q$select create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'progress', p_lines => '[{"boq_item_id":"31110000-0000-0000-0000-0000000000e1","quantity":40.001}]'::jsonb)$q$),
          'CLM_OVER_CONTRACT: only 40 m3 still claimable on this contract line (contract 100, already claimed 60); lower the quantity', 'on block, a claim over the contract quantity is refused');
select is(pg_temp.refusal_figures($q$select create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'progress', p_lines => '[{"boq_item_id":"31110000-0000-0000-0000-0000000000e1","quantity":40.001}]'::jsonb)$q$), '{"headroom": "40"}'::jsonb, '#2745 the figures of this refusal are in its details');
select is((select count(*)::int from progress_claims where withdrawn_at is null and kind = 'progress'), 1, 'the refused claim left no claim');
select lives_ok($q$select create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'progress', p_lines => '[{"boq_item_id":"31110000-0000-0000-0000-0000000000e1","quantity":40}]'::jsonb)$q$, 'on block, exactly the rest of the contract is allowed');
select alike(pg_temp.err($q$select create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'progress', p_lines => '[{"boq_item_id":"31110000-0000-0000-0000-0000000000e1","quantity":0.001}]'::jsonb)$q$), 'CLM\_OVER\_CONTRACT: only 0 m3%', 'and then nothing more');
select lives_ok($q$select create_progress_claim('31110000-0000-0000-0000-0000000000c1', 'progress', p_lines => '[{"boq_item_id":"31110000-0000-0000-0000-0000000000e2","quantity":0.5}]'::jsonb)$q$, 'a lump-sum line keeps its own rule');
select is((get_project_billing('31110000-0000-0000-0000-0000000000c1') ->> 'dp_billed')::numeric, 0::numeric, 'the cancelled down payment is not billed');
reset role;
select ok(position('for update' in prosrc) > 0 and position('project_line_claimed_quantity' in prosrc) > position('public.projects p where p.id = v_project for update' in prosrc), 'the cap takes the project lock before it reads the claimed total') from pg_proc where proname = 'enforce_claim_line_cap';
select ok(position('from public.projects p' in prosrc) < position('from public.sales_invoices where id = p_id for update' in prosrc), 'the cancel takes the project lock first, as claim creation does') from pg_proc where proname = 'transition_native_sales_invoice';
select * from finish();
rollback;
