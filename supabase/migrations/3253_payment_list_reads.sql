-- Payment lists, third story: the picker, the lists and one list. Each amount is what the supplier still receives after withheld tax.
-- The amount of a line is its open amount while the line is on the list, plus what was paid from it on this list. A Not now line keeps the amount of
-- the day of its decision. A removed line is in no read. Currencies are never added together.
-- hold is held (the three-way match holds this bill), sibling_held (it holds another bill of the purchase, which stops every payment) or null.
-- No read asks for the switch: a list stays readable, and paused says why nothing can be changed.
-- New internal parts, closed to every role: payment_list_payable, payment_list_holds, payment_list_line_rows, payment_list_totals.
-- drops: payment_list_candidates(uuid,text,jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_index(jsonb,integer) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_detail(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- What a purchase still owes its supplier is one rule, supplier_open_balances: the open amount of each live bill, also when the purchase reads Paid.
-- Payables (supplier_payables, get_supplier_payables_totals), the supplier risk note and the purchase list read it, so each of them shows the same total.
-- Restated for that: get_supplier_payables_totals (2814), vendor_supply_risk_suggestion (2843), purchase_list_page and its guard (3023), payables_bill_hold
-- (2943), which also names the bill on hold, and the view procurement_invoices_masked (1216), which also gives the back-charge.
-- drops: assert_purchase_list_page_3023() | "select md5(p.prosrc) = 'b4272aba1488c96b4b5979522131a819' and not p.prosecdef and p.provolatile = 's'" | the fingerprint of the restated page
-- drops: get_supplier_payables_totals(date) | "with ready as (" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "select p.id, p.currency from public.procurements p where p.status = 'Vendor Invoiced'" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "), inv as (" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "select i.procurement_id, count(*) as n, bool_or(i.amount is null) as any_null, sum(i.amount) as total," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "min(i.invoice_date) as first_date" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "from public.procurement_invoices_masked i join ready r on r.id = i.procurement_id" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "where i.voided_at is null" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "group by i.procurement_id" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "), pay as (" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "select y.procurement_id, bool_or(y.amount is null) as any_null, sum(y.amount) as total" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "from public.payments_masked y join ready r on r.id = y.procurement_id" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "where y.status = 'Paid'" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "group by y.procurement_id" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "), erp as (" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "select d.procurement_id," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "count(*) filter (where d.erp_doctype = 'Purchase Invoice') as inv_n," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "bool_or(d.grand_total is null) filter (where d.erp_doctype = 'Purchase Invoice') as inv_null," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "sum(d.grand_total) filter (where d.erp_doctype = 'Purchase Invoice') as inv_total," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "bool_or(d.outstanding_amount is null) filter (where d.erp_doctype = 'Purchase Invoice') as out_null," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "sum(d.outstanding_amount) filter (where d.erp_doctype = 'Purchase Invoice') as out_total," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "bool_or(d.grand_total is null) filter (where d.erp_doctype = 'Payment Entry') as pay_null," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "sum(d.grand_total) filter (where d.erp_doctype = 'Payment Entry') as pay_total" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "from public.erp_purchase_documents_linked d join ready r on r.id = d.procurement_id" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "where d.erp_docstatus = 1 and not d.pmo_owned" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "group by d.procurement_id" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "), per as (" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "select r.id, r.currency," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "case" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "when coalesce(inv.n, 0) = 0 and coalesce(erp.inv_n, 0) > 0" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "then case when erp.out_null then null else greatest(erp.out_total, 0) end" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "when coalesce(inv.n, 0) + coalesce(erp.inv_n, 0) = 0 then null" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "when coalesce(inv.any_null, false) or coalesce(erp.inv_null, false)" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "or coalesce(pay.any_null, false) or coalesce(erp.pay_null, false) then null" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "else greatest(coalesce(inv.total, 0) + coalesce(erp.inv_total, 0) - coalesce(pay.total, 0) - coalesce(erp.pay_total, 0), 0)" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "end as unpaid," | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "case when inv.first_date is null then null else greatest(0, p_today - inv.first_date) end as age" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "from ready r" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "left join inv on inv.procurement_id = r.id" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "left join pay on pay.procurement_id = r.id" | supplier_open_balances works this out
-- drops: get_supplier_payables_totals(date) | "left join erp on erp.procurement_id = r.id" | supplier_open_balances works this out
-- drops: payables_bill_hold(uuid[]) | "select p.id, public.purchase_has_held_bill(p.id)" | the row also names the held bill
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "'voided_at', i.voided_at, 'status', i.status) order by jsonb_build_object('id', i.id, 'currency', i.currency, 'amount', i.amount, 'invoice_date', i.invoice_date," | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "'voided_at', i.voided_at, 'status', i.status))" | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "'date', p.date, 'created_at', p.created_at, 'status', p.status) order by jsonb_build_object('invoice_id', p.invoice_id, 'currency', p.currency, 'amount', p.amount," | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "'date', p.date, 'created_at', p.created_at, 'status', p.status))" | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "when n_inv = 0 and n_erp_inv > 0 then erp_outstanding" | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "else greatest(invoice_sum - coalesce(paid_sum, 0), 0) end as unpaid" | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "from sums s" | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "count(*) filter (where (case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end) is null) as pay_unknown_count," | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "sum(case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end) as pay_known_amount," | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "count(*) filter (where (case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end) is null)," | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "sum(case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end)," | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "count(*) filter (where (case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end) is null)," | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "sum(case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end)," | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: purchase_list_page(timestamptz,uuid,jsonb) | "- 'erp_outstanding' - 'n_erp_inv' - 'n_erp_pay' - 'n_paid' - 'most_real' - 'unpaid') ||" | the owed figure comes from supplier_open_balances and the rows carry what it needs
-- drops: vendor_supply_risk_suggestion(uuid) | "select p.id, p.currency, pi.n as n_pmo, pi.d as first_date," | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "case" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "when pi.n = 0 and ei.n > 0 then" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "case when ei.n_out_null > 0 then null else greatest(ei.s_out, 0) end" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "when pi.n + ei.n = 0 then null" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "when pi.n_null + ei.n_gt_null > 0 or pp.n_null + ep.n_gt_null > 0 then null" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "else greatest(pi.s + ei.s_gt - (pp.s + ep.s_gt), 0)" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "end as unpaid" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "from public.procurements p" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "left join lateral (select count(*) as n, count(*) filter (where i.amount is null) as n_null," | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "coalesce(sum(i.amount), 0) as s, min(i.invoice_date) as d" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "from public.procurement_invoices i where i.procurement_id = p.id) pi on true" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "left join lateral (select count(*) as n, count(*) filter (where e.grand_total is null) as n_gt_null," | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "count(*) filter (where e.outstanding_amount is null) as n_out_null," | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "coalesce(sum(e.grand_total), 0) as s_gt, coalesce(sum(e.outstanding_amount), 0) as s_out" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "from public.erp_purchase_documents_linked e" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "where e.procurement_id = p.id and e.erp_docstatus = 1 and e.pmo_owned = false" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "and e.erp_doctype = 'Purchase Invoice') ei on true" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "left join lateral (select count(*) filter (where e.grand_total is null) as n_gt_null," | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "coalesce(sum(e.grand_total), 0) as s_gt" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "from public.erp_purchase_documents_linked e" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "where e.procurement_id = p.id and e.erp_docstatus = 1 and e.pmo_owned = false" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "and e.erp_doctype = 'Payment Entry') ep on true" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "left join lateral (select count(*) filter (where y.amount is null) as n_null," | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "coalesce(sum(y.amount), 0) as s" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "from public.payments y where y.procurement_id = p.id and y.status = 'Paid') pp on true" | supplier_open_balances works this out
-- drops: vendor_supply_risk_suggestion(uuid) | "where p.vendor_id = p_company_id and p.org_id = v_org and p.status = 'Vendor Invoiced')," | supplier_open_balances works this out
-- Test: supabase/tests/3253_payment_list_reads.test.sql. Rollback: rollback/3253_payment_list_reads_down.sql.

-- PayableFacts of contract.ts: the facts of one bill or claim as the picker and a list show them. p_fact is a row of payment_list_item_facts.
create function public.payment_list_payable(p_fact jsonb, p_open numeric, p_hold text, p_project text, p_channels boolean, p_channel text) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object('source_kind', p_fact -> 'source_kind', 'source_id', p_fact -> 'source_id', 'title', p_fact -> 'title', 'payee_name', p_fact -> 'party_name',
    'procurement_id', p_fact -> 'procurement_id', 'procurement_code', p_fact -> 'purchase_code', 'project_id', p_fact -> 'project_id', 'project_name', p_project,
    'payment_channel_id', case when p_channels then p_fact ->> 'payment_channel_id' end, 'payment_channel_name', case when p_channels then p_channel end,   -- mut:read_payable_channel
    'invoice_number', p_fact -> 'number', 'invoice_date', p_fact -> 'document_date', 'request_id', p_fact -> 'request_id', 'request_number', p_fact -> 'request_number',
    'urgent', p_fact -> 'urgent', 'fast_track', p_fact -> 'fast_track', 'tax_open', p_fact -> 'tax_open',                               -- mut:read_handling
    'open_amount', p_open, 'currency', p_fact -> 'currency', 'hold', p_hold)
$$;
revoke all on function public.payment_list_payable(jsonb, numeric, text, text, boolean, text) from public, anon, authenticated, service_role;

create function public.payment_list_holds(p_org uuid, p_bills uuid[]) returns table (invoice_id uuid, hold text)
  language sql stable set search_path = public, pg_temp as $$
  with bill as (select i.id, i.procurement_id from public.procurement_invoices i where i.id = any (p_bills) and i.org_id = p_org),
  held as materialized (
    select h.procurement_id from public.payables_bill_hold(array(select distinct b.procurement_id from bill b)) h where h.has_held_bill)
  select b.id, case when public.bill_match_evaluate(b.id) ->> 'status' = 'held' then 'held' else 'sibling_held' end                   -- mut:read_sibling
    from bill b join held h on h.procurement_id = b.procurement_id
$$;
revoke all on function public.payment_list_holds(uuid, uuid[]) from public, anon, authenticated, service_role;

create function public.payment_list_line_rows(p_org uuid, p_lists uuid[])
 returns table (list_id uuid, line public.payment_list_lines, fact jsonb, procurement_id uuid, project_id uuid, payment_channel_id uuid, currency text,
                amount numeric, paid numeric)
  language sql stable set search_path = public, pg_temp as $$
  with line as materialized (
    select l from public.payment_list_lines l where l.list_id = any (p_lists) and l.org_id = p_org and (l.active or l.decision is not null)),   -- mut:read_removed
  paid as materialized (
    select e.line_id, sum((e.data ->> 'amount')::numeric) as amount from public.payment_list_events e
     where e.list_id = any (p_lists) and e.kind = 'line_paid' group by e.line_id),
  postponed as materialized (
    select distinct on (e.line_id) e.line_id, (e.data ->> 'amount')::numeric as amount from public.payment_list_events e
     where e.list_id = any (p_lists) and e.kind = 'line_decided' order by e.line_id, e.at desc)
  select (x.l).list_id, x.l, to_jsonb(f), f.procurement_id, f.project_id, f.payment_channel_id, f.currency,
         coalesce(p.amount, 0) + case when (x.l).active then f.open_amount when (x.l).decision = 'not_now' then coalesce(n.amount, 0) else 0 end,   -- mut:read_amount
         coalesce(p.amount, 0)
    from line x
    join public.payment_list_item_facts(p_org, array(select (b.l).source_id from line b where (b.l).source_kind = 'bill'),
                                        array(select (c.l).source_id from line c where (c.l).source_kind = 'claim')) f
      on f.source_kind = (x.l).source_kind and f.source_id = (x.l).source_id
    left join paid p on p.line_id = (x.l).id
    left join postponed n on n.line_id = (x.l).id
$$;
revoke all on function public.payment_list_line_rows(uuid, uuid[]) from public, anon, authenticated, service_role;

-- PaymentListTotals: {currencies, projects, channels}. amount is the sum of the lines and paid the part that this list paid. channels is null when the
-- organisation uses no payment channels.
create function public.payment_list_totals(p_org uuid, p_list_id uuid) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  with r as materialized (select x.* from public.payment_list_line_rows(p_org, array[p_list_id]) x),
  g as (
    select grouping(r.project_id) as no_project, grouping(r.payment_channel_id) as no_channel, r.currency, r.project_id, r.payment_channel_id,
           jsonb_build_object('currency', r.currency, 'amount', sum(r.amount)) as sums, sum(r.paid) as paid
      from r group by grouping sets ((r.currency), (r.currency, r.project_id), (r.currency, r.payment_channel_id)))                   -- mut:read_currency
  select jsonb_build_object(
    'currencies', coalesce((select jsonb_agg(g.sums || jsonb_build_object('paid', g.paid) order by g.currency) from g where g.no_project = 1 and g.no_channel = 1), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(g.sums || jsonb_build_object('project_id', g.project_id, 'project_name', p.name)
                                           order by p.code nulls last, g.currency)
                            from g left join public.projects p on p.id = g.project_id where g.no_project = 0), '[]'::jsonb),
    'channels', case when public.payment_request_channels_shown(p_org) then                                                          -- mut:read_channels
       coalesce((select jsonb_agg(g.sums || jsonb_build_object('payment_channel_id', g.payment_channel_id, 'payment_channel_name', c.name)
                                  order by c.sort_order nulls last, c.name, g.currency)
                   from g left join public.org_payment_channels c on c.id = g.payment_channel_id where g.no_channel = 0), '[]'::jsonb) end)
$$;
revoke all on function public.payment_list_totals(uuid, uuid) from public, anon, authenticated, service_role;

-- ── the picker ─────────────────────────────────────────────────────────────────────────────────────
-- 200 rows in a page, the oldest bill first. postponed_by is the title of the list that last marked the bill or claim Not now. on_list_title is the
-- decided list that holds the rest of a bill, which this list may take. The cursor is {invoice_date, id}: a bill without a date comes last.
create or replace function public.payment_list_candidates(p_list_id uuid, p_search text default null, p_cursor jsonb default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_find text := nullif(lower(btrim(p_search)), ''); v_rows jsonb; v_next jsonb;
        v_date date := coalesce((p_cursor ->> 'invoice_date')::date, 'infinity'); v_id uuid := (p_cursor ->> 'id')::uuid; v_channels boolean := public.payment_request_channels_shown(v_org);
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if (select public.auth_role()) is distinct from 'Finance' then raise exception 'only Finance changes a payment list' using errcode = '42501'; end if;   -- mut:read_cand_role
  if not exists (select 1 from public.payment_lists l where l.id = p_list_id and public.payment_list_may_read(l)) then                -- mut:read_cand_list
    raise exception 'payment list not found' using errcode = 'P0002';
  end if;
  with taken as materialized (
    select l.source_id from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
     where l.org_id = v_org and l.active and not (p.status = 'ready' and l.decision = 'pay' and l.payment_id is not null and l.list_id <> p_list_id)),   -- mut:read_cand_taken
  found as materialized (
    select 'bill' as kind, o.invoice_id as id, coalesce(i.invoice_date, 'infinity') as d
      from public.payment_list_open_amounts(v_org, array(select p.id from public.procurements p
                                                          where p.org_id = v_org and p.status not in ('Cancelled', 'Rejected', 'Requested'))) o   -- mut:read_cand_state
      join public.procurement_invoices i on i.id = o.invoice_id
      join public.procurements p on p.id = o.procurement_id
      left join public.companies c on c.id = p.vendor_id
      left join public.payment_requests q on q.id = i.payment_request_id
     where o.open_amount > 0
       and (v_find is null or position(v_find in lower(concat_ws(' ', p.code, p.title, c.name, i.reference_number, i.vi_number, q.number))) > 0)
    union all
    select 'claim', e.id, coalesce((e.submitted_at)::date, 'infinity')
      from public.expense_claims e left join public.profiles f on f.id = e.claimant_id
     where e.org_id = v_org and e.status = 'Approved' and e.imprest_float_id is null
       and (v_find is null or position(v_find in lower(concat_ws(' ', e.claim_number, e.title, f.full_name))) > 0)),
  page as materialized (
    select x.* from found x
     where not exists (select 1 from taken t where t.source_id = x.id)
       and (v_id is null or (x.d, x.id) > (v_date, v_id))
     order by x.d, x.id limit 201),                                                                                                  -- mut:read_cand_page
  shown as materialized (select p.*, row_number() over (order by p.d, p.id) as n from page p order by p.d, p.id limit 200),
  fact as materialized (
    select f.* from public.payment_list_item_facts(v_org, array(select s.id from shown s where s.kind = 'bill'), array(select s.id from shown s where s.kind = 'claim')) f),
  hold as materialized (select h.* from public.payment_list_holds(v_org, array(select s.id from shown s where s.kind = 'bill')) h)
  select coalesce(jsonb_agg(public.payment_list_payable(to_jsonb(f), f.open_amount, h.hold, j.name, v_channels, c.name) || jsonb_build_object(
           'on_list_title', (select p.title from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
                              where l.org_id = v_org and l.source_kind = f.source_kind and l.source_id = f.source_id and l.active),   -- mut:read_on_list
           'postponed_by', (select p.title from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
                             where l.org_id = v_org and l.source_kind = f.source_kind and l.source_id = f.source_id and l.decision = 'not_now'
                             order by p.sent_at desc limit 1)) order by s.n), '[]'::jsonb),                                           -- mut:read_postponed
         case when (select count(*) from page) > 200 then (select jsonb_build_object('invoice_date', nullif(z.d, 'infinity'), 'id', z.id) from shown z order by z.n desc limit 1) end
    into v_rows, v_next
    from shown s join fact f on f.source_kind = s.kind and f.source_id = s.id
    left join public.projects j on j.id = f.project_id
    left join public.org_payment_channels c on c.id = f.payment_channel_id
    left join hold h on h.invoice_id = s.id
   where f.state = 'live';
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next);
end $$;

-- ── the lists ──────────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_index(p_cursor jsonb default null, p_limit integer default 200) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_uid uuid := (select auth.uid()); v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
        v_at timestamptz := (p_cursor ->> 'created_at')::timestamptz; v_id uuid := (p_cursor ->> 'id')::uuid; v_rows jsonb; v_next jsonb; v_every boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  v_every := coalesce((select public.auth_role())::text in ('Finance', 'Executive', 'Admin'), false);                                -- mut:read_index_role
  with page as materialized (
    select l.* from public.payment_lists l
     where l.org_id = v_org and (select public.actor_built_in_role()) is distinct from 'operational_manager'                            -- mut:read_index_opm
       and (select public.actor_may_see_prices_now()) and (v_every or v_uid in (l.decider_id, l.sender_id))             -- mut:read_index_org
       and (v_id is null or (l.created_at, l.id) < (v_at, v_id))
     order by l.created_at desc, l.id desc limit v_limit + 1),
  shown as materialized (select p.* from page p order by p.created_at desc, p.id desc limit v_limit),
  line as materialized (select x.list_id, (x.line).active as active, (x.line).paid_at as paid_at, x.currency, x.amount
                          from public.payment_list_line_rows(v_org, array(select s.id from shown s)) x),
  sums as materialized (
    select g.list_id, jsonb_agg(jsonb_build_object('currency', g.currency, 'amount', g.amount) order by g.currency) as totals
      from (select l.list_id, l.currency, sum(l.amount) as amount from line l group by 1, 2) g group by g.list_id),
  counts as materialized (
    select l.list_id, count(*) as lines, count(*) filter (where l.paid_at is not null) as paid from line l group by 1)                -- mut:read_paid_count
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'status', s.status, 'planned_date', s.planned_date, 'created_at', s.created_at,
           'sent_at', s.sent_at, 'decided_at', s.decided_at, 'created_by_name', m.full_name, 'sender_name', n.full_name, 'decider_name', d.full_name,
           'decider_role', coalesce(d.built_in_role, d.role::text),
           'line_count', coalesce(k.lines, 0), 'paid_count', coalesce(k.paid, 0), 'totals', coalesce(u.totals, '[]'::jsonb)) order by s.created_at desc, s.id desc), '[]'::jsonb),
         case when (select count(*) from page) > v_limit then (select jsonb_build_object('created_at', z.created_at, 'id', z.id) from shown z order by z.created_at, z.id limit 1) end
    into v_rows, v_next
    from shown s
    left join sums u on u.list_id = s.id
    left join counts k on k.list_id = s.id
    left join public.profiles m on m.id = s.created_by
    left join public.profiles n on n.id = s.sender_id
    left join public.profiles d on d.id = s.decider_id;
  return jsonb_build_object('rows', v_rows, 'paused', public.payment_request_off_reason(v_org) is not null, 'next_cursor', v_next);
end $$;

-- ── one list ───────────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_detail(p_list_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_uid uuid := (select auth.uid()); v_role text := (select public.auth_role())::text;
        v_list public.payment_lists; v_paused text; v_edit boolean; v_pay boolean; v_lines jsonb; v_choices jsonb := '[]'::jsonb; v_requesters uuid[]; v_channels boolean := public.payment_request_channels_shown(v_org);
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  select * into v_list from public.payment_lists l where l.id = p_list_id and public.payment_list_may_read(l);                        -- mut:read_detail_reader
  if v_list.id is null then raise exception 'payment list not found' using errcode = 'P0002'; end if;
  v_paused := public.payment_request_off_reason(v_org);
  v_edit := v_paused is null and coalesce(v_role = 'Finance', false) and v_list.status in ('draft', 'recalled');
  v_pay := v_paused is null and coalesce(v_role in ('Finance', 'Admin'), false) and v_list.status = 'ready';
  with r as materialized (select x.* from public.payment_list_line_rows(v_org, array[v_list.id]) x),
  hold as materialized (select h.* from public.payment_list_holds(v_org, array(select (r.line).source_id from r where (r.line).active and (r.line).source_kind = 'bill')) h)
  select coalesce(jsonb_agg(public.payment_list_payable(r.fact, r.amount - r.paid, h.hold, j.name, v_channels, c.name) || jsonb_build_object(   -- mut:read_line_open
           'id', (r.line).id, 'position', (r.line).position, 'planned_date', (r.line).planned_date, 'decision', (r.line).decision, 'comment', (r.line).comment,
           'active', (r.line).active, 'paid_at', (r.line).paid_at, 'reference', (r.line).reference, 'paid_amount', r.paid,
           'pay_refusal', case when v_pay and (r.line).active then nullif(split_part(case (r.line).source_kind                        -- mut:read_detail_refusal
                            when 'bill' then public.payment_list_pay_refusal(v_org, r.procurement_id, (r.line).source_id, v_uid)
                            else public.payment_list_claim_refusal((r.line).source_id, v_uid) end, ':', 1), '') end)                  -- mut:read_detail_claim
           order by (r.line).position, (r.line).created_at, (r.line).id), '[]'::jsonb),                                               -- mut:read_detail_order
         array_agg(distinct (r.fact ->> 'requester_id')::uuid)
    into v_lines, v_requesters
    from r
    left join hold h on h.invoice_id = (r.line).source_id
    left join public.projects j on j.id = r.project_id
    left join public.org_payment_channels c on c.id = r.payment_channel_id;
  if v_edit then
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name, p.id), '[]'::jsonb) into v_choices
      from public.profiles p
     where p.org_id = v_org and p.role in ('Executive', 'Admin') and p.id <> v_uid and not public.is_light_role_key(p.built_in_role)
       and public.is_active_member(p.id) and not coalesce(p.id = any (v_requesters), false);                                          -- mut:read_detail_choices
  end if;
  return jsonb_build_object(
    'list', to_jsonb(v_list) || jsonb_build_object(
      'created_by_name', (select p.full_name from public.profiles p where p.id = v_list.created_by), 'sender_name', (select p.full_name from public.profiles p where p.id = v_list.sender_id),
      'decider_name', (select p.full_name from public.profiles p where p.id = v_list.decider_id),
      'decider_role', (select coalesce(p.built_in_role, p.role::text) from public.profiles p where p.id = v_list.decider_id)),
    'lines', v_lines,
    'totals', public.payment_list_totals(v_org, v_list.id),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.at, e.id)
                          from (select v.*, p.full_name as actor_name from public.payment_list_events v left join public.profiles p on p.id = v.actor_id
                                 where v.list_id = v_list.id order by v.at desc, v.id desc limit 1000) e), '[]'::jsonb),              -- the newest 1000
    'decider_choices', v_choices, 'paused', v_paused is not null,
    'may', jsonb_build_object('edit', v_edit, 'send', v_edit and exists (select 1 from public.payment_list_lines l where l.list_id = v_list.id and l.active),
      'recall', v_paused is null and coalesce(v_role = 'Finance', false) and v_list.status = 'sent',
      'decide', v_paused is null and v_list.status = 'sent' and v_list.decider_id = v_uid
                and public.payment_list_decider_refusal(v_org, v_list.id, v_list.sender_id, v_uid) is null,
      'pay', v_pay));
end $$;

-- ── what is owed to suppliers ──────────────────────────────────────────────────────────────────────
-- The price view of bills also gives the back-charge, so a screen that adds up bills takes off the same parts as payment_list_open_amounts.
create or replace view public.procurement_invoices_masked with (security_invoker = true) as
select
  case when (select public.actor_may_see_prices_now()) then x.amount end as amount,
  x.created_at,
  x.currency,
  x.discipline_id,
  x.efaktur_date,
  x.efaktur_number,
  x.erp_amended_from,
  x.erp_cancelled_at,
  x.erp_docstatus,
  x.erp_modified,
  x.erp_attention,
  x.erp_census_seen_at,
  x.erp_read_at,
  x.erp_state,
  case when (select public.actor_may_see_prices_now()) then x.erp_outstanding_amount end as erp_outstanding_amount,
  x.external_ref,
  x.id,
  x.import_batch_id,
  x.import_identity_facts,
  x.import_identity_version,
  x.import_key,
  x.imported_at,
  x.invoice_date,
  x.org_id,
  x.po_id,
  x.procurement_id,
  x.reference_number,
  x.status,
  case when (select public.actor_may_see_prices_now()) then x.tax_amount end as tax_amount,
  x.tax_base_denominator,
  x.tax_base_numerator,
  x.tax_rate,
  x.tax_template,
  x.tax_treatment,
  x.vi_number,
  x.void_reason,
  x.voided_at,
  x.voided_by,
  case when (select public.actor_may_see_prices_now()) then x.withheld_amount end as withheld_amount,
  x.withheld_pph_type,
  x.work_order_id,
  case when (select public.actor_may_see_prices_now()) then x.deduction_amount end as deduction_amount
from public.procurement_invoices x;

-- What the organisation owes for each purchase: one rule for Payables, the purchase list, the home totals and the balance of one supplier (p_vendor).
-- It has the rights of the caller, so each person gets the sum of the rows that they read.
-- The balance is the open amount of each live bill. The status Paid of a purchase changes nothing. A purchase is in the answer while it owes something,
-- and also while its status is Vendor Invoiced. A cancelled or rejected purchase is never in it.
-- A purchase with only linked bills of the accounting system owes their outstanding amounts. Beside bills of PMO a linked bill counts in full, less
-- all payments. unpaid is null when no bill is readable or when an amount is missing: unknown, never zero.
create function public.supplier_open_balances(p_vendor uuid default null)
 returns table (procurement_id uuid, currency text, bill_count int, first_bill_date date, unpaid numeric)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with purchase as materialized (
    select p.id, p.currency, p.status from public.procurements p
     where p.org_id = (select public.auth_org_id()) and p.status not in ('Cancelled', 'Rejected')                                     -- mut:owed_state
       and (p_vendor is null or p.vendor_id = p_vendor)),
  own as materialized (
    select i.procurement_id as id, count(*)::int as n, bool_or(i.amount is null) as missing, min(i.invoice_date) as first_date
      from public.procurement_invoices_masked i join purchase p on p.id = i.procurement_id
     where i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id),
  opened as (
    select o.procurement_id as id, sum(o.open_amount) as open_amount, sum(o.net_amount) as net_amount
      from public.payment_list_open_amounts((select public.auth_org_id()), array(select b.id from own b)) o group by o.procurement_id),
  paid as (
    select y.procurement_id as id, bool_or(y.amount is null) as missing, sum(y.amount) as amount
      from public.payments_masked y join own b on b.id = y.procurement_id
     where y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null
     group by y.procurement_id),
  linked as (
    select d.procurement_id as id,
           count(*) filter (where d.erp_doctype = 'Purchase Invoice') as n,
           bool_or(d.grand_total is null) filter (where d.erp_doctype in ('Purchase Invoice', 'Payment Entry')) as missing,
           sum(d.grand_total) filter (where d.erp_doctype = 'Purchase Invoice') as billed,
           bool_or(d.outstanding_amount is null) filter (where d.erp_doctype = 'Purchase Invoice') as rest_missing,
           sum(d.outstanding_amount) filter (where d.erp_doctype = 'Purchase Invoice') as rest,
           sum(d.grand_total) filter (where d.erp_doctype = 'Payment Entry') as paid
      from public.erp_purchase_documents_linked d join purchase p on p.id = d.procurement_id
     where d.erp_docstatus = 1 and not d.pmo_owned
     group by d.procurement_id),
  balance as (
    select p.id, p.currency, p.status, coalesce(b.n, 0) as n, b.first_date,
           case when b.n is null then case when l.n > 0 and not l.rest_missing then greatest(l.rest, 0) end                            -- mut:owed_linked
                when b.missing or coalesce(y.missing, false) or coalesce(l.missing, false) then null
                when l.n > 0 then greatest(o.net_amount + l.billed - coalesce(y.amount, 0) - coalesce(l.paid, 0), 0)                   -- mut:owed_mixed
                else o.open_amount end as unpaid
      from purchase p
      left join own b on b.id = p.id
      left join opened o on o.id = p.id
      left join paid y on y.id = p.id
      left join linked l on l.id = p.id)
  select x.id, x.currency, x.n, x.first_date, x.unpaid from balance x
   where x.status = 'Vendor Invoiced' or x.unpaid > 0                                                                                 -- mut:owed_open
$$;
revoke all on function public.supplier_open_balances(uuid) from public, anon, authenticated, service_role;
grant execute on function public.supplier_open_balances(uuid) to authenticated, service_role;

-- The purchases behind those balances, for the screens that list them. Amounts follow the price setting, as in every read of a purchase.
create function public.supplier_payables() returns setof public.procurements_masked
  language sql stable security invoker set search_path = public, pg_temp as $$
  select p.* from public.procurements_masked p where p.id in (select b.procurement_id from public.supplier_open_balances() b)
$$;
revoke all on function public.supplier_payables() from public, anon, authenticated, service_role;
grant execute on function public.supplier_payables() to authenticated;

create or replace function public.get_supplier_payables_totals(p_today date)
  returns table (
    currency text,
    invoice_count int,          -- purchases waiting for payment
    unknown_count int,          -- of which the unpaid balance is unknown
    known_count int,
    known_total numeric,
    not_due_count int,          -- known balances 90 days old or younger, or with no invoice date
    not_due_total numeric,
    overdue_known_count int,    -- known balances older than 90 days
    overdue_total numeric,
    overdue_count int,          -- every purchase older than 90 days, known or not
    oldest_days int
  )
  language sql stable security invoker set search_path = public
as $$
  with per as (
    select b.procurement_id as id, b.currency, b.unpaid,
           -- GREATEST skips NULL: a purchase with no invoice date has no age (the browser's calendarAgeDays gives null).
           case when b.first_bill_date is null then null else greatest(0, p_today - b.first_bill_date) end as age
      from public.supplier_open_balances() b
  )
  select per.currency,
         count(*)::int,
         count(*) filter (where per.unpaid is null)::int,
         count(per.unpaid)::int,
         coalesce(sum(per.unpaid), 0),
         count(per.unpaid) filter (where per.age is null or per.age <= 90)::int,
         coalesce(sum(per.unpaid) filter (where per.age is null or per.age <= 90), 0),
         count(per.unpaid) filter (where per.age > 90)::int,
         coalesce(sum(per.unpaid) filter (where per.age > 90), 0),
         count(*) filter (where per.age > 90)::int,
         max(per.age)::int
    from per
   group by per.currency
   -- The browser lists currencies in the order it first meets them, reading purchases by id.
   order by min(per.id::text collate "C")
$$;
revoke all on function public.get_supplier_payables_totals(date) from public;
revoke execute on function public.get_supplier_payables_totals(date) from anon;
grant execute on function public.get_supplier_payables_totals(date) to authenticated, service_role;

create or replace function public.vendor_supply_risk_suggestion(p_company_id uuid) returns jsonb
  language plpgsql stable security invoker set search_path = public as $$
declare
  v_org        uuid := (select public.auth_org_id());
  v_co         public.companies%rowtype;
  v_today      date;
  v_rows       jsonb;
  v_unknown    int := 0;
  v_oldest     int;
  v_over60     boolean;
begin
  select * into v_co from public.companies
   where id = p_company_id and org_id = v_org and type = 'Vendor';
  if not found then
    return null;
  end if;

  -- ERP basis: the accounting system is the truth; PMO invoice rows are never re-aged.
  if public.domain_externally_owned(v_org, 'procurement') then
    select coalesce(jsonb_agg(jsonb_build_object(
             'currency', t.currency, 'unpaid_amount', t.unpaid_amount, 'over60_amount', t.over60_amount,
             'invoice_count', null, 'oldest_age_days', null) order by t.currency), '[]'::jsonb)
      into v_rows
      from public.vendor_ap_aging_totals(p_company_id) t;
    if jsonb_array_length(v_rows) = 0 then
      return jsonb_build_object('basis', 'erp', 'suggested_status', null, 'no_aging_data', true,
                                'unknown_count', 0, 'oldest_age_days', null, 'currencies', '[]'::jsonb);
    end if;
    select bool_or((c ->> 'over60_amount')::numeric > 0) into v_over60 from jsonb_array_elements(v_rows) c;
    return jsonb_build_object('basis', 'erp',
                              'suggested_status', case when v_over60 then 'at_risk' else 'active' end,
                              'no_aging_data', false, 'unknown_count', 0, 'oldest_age_days', null,
                              'currencies', v_rows);
  end if;

  -- PMO basis.
  select (now() at time zone coalesce(o.default_timezone, 'UTC'))::date into v_today
    from public.organizations o where o.id = v_org;

  with cases as (
    select b.procurement_id as id, b.currency, b.bill_count as n_pmo, b.first_bill_date as first_date, b.unpaid
      from public.supplier_open_balances(p_company_id) b),
  aged as (
    select c.*, case when c.first_date is null then null else greatest(0, v_today - c.first_date) end as age
      from cases c),
  per_cur as (
    select a.currency as cur,
           sum(a.unpaid) filter (where a.unpaid > 0) as tot,
           sum(a.unpaid) filter (where a.unpaid > 0 and a.age > 60) as o60,
           sum(a.n_pmo) filter (where a.unpaid > 0 and a.age > 60) as cnt,
           max(a.age) filter (where a.unpaid > 0) as oldest
      from aged a
     group by a.currency)
  select coalesce(jsonb_agg(jsonb_build_object(
           'currency', cur, 'unpaid_amount', coalesce(tot, 0), 'over60_amount', coalesce(o60, 0),
           'invoice_count', coalesce(cnt, 0), 'oldest_age_days', oldest) order by cur)
           filter (where coalesce(tot, 0) > 0), '[]'::jsonb),
         (select count(*) from aged where unpaid is null),
         (select max(age) from aged where unpaid > 0)
    into v_rows, v_unknown, v_oldest
    from per_cur;

  select coalesce(bool_or((c ->> 'over60_amount')::numeric > 0), false) into v_over60 from jsonb_array_elements(v_rows) c;
  return jsonb_build_object('basis', 'pmo',
                            'suggested_status', case when v_over60 then 'at_risk' else 'active' end,
                            'no_aging_data', false, 'unknown_count', v_unknown, 'oldest_age_days', v_oldest,
                            'currencies', v_rows);
end; $$;
revoke all on function public.vendor_supply_risk_suggestion(uuid) from public, anon;
grant execute on function public.vendor_supply_risk_suggestion(uuid) to authenticated;

-- The purchase list shows the same balances, and its rows carry what a screen needs to add up a bill. Its rollback guard (3023) knows this body.
create or replace function public.purchase_list_page(p_after_created_at timestamptz default null, p_after_id uuid default null, p_filters jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role := public.auth_role();
  v_order boolean := coalesce(public.actor_may_order_purchases(), false);
  v_case boolean := coalesce(public.actor_may_read_purchase_cases(), false);
  v_restricted boolean;
  v_result jsonb;
  v_routes jsonb := '[]'::jsonb;
  v_revision text;
  v_requested uuid[];
begin
  -- Use the signed-in caller's predicates, as the underlying read policies do.
  if public.actor_is_light() then
    raise exception 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this' using errcode = '42501';
  end if;
  if public.is_active_member() is not true then
    raise exception 'an active account is required to read purchases' using errcode = '42501';
  end if;
  if p_filters is null or jsonb_typeof(p_filters) <> 'object' then
    raise exception 'filters must be an object' using errcode = '22023';
  end if;
  if (p_after_created_at is null) <> (p_after_id is null) then
    raise exception 'both cursor fields are required' using errcode = '22023';
  end if;
  v_restricted := not (v_order or v_case) and
    (v_role = 'Engineer' or (v_role = 'Project Manager' and public.actor_built_in_role() is distinct from 'operational_manager'));

  with scoped as materialized (
    select p.id, p.title, p.code, p.pr_number, p.status, p.currency, p.total_value,
           p.created_at, p.updated_at, p.project_id, p.vendor_id, p.requested_by_id, p.budget_category,
           pr.name as project_name, pr.short_name as project_short_name, pr.code as project_code,
           pr.project_manager_id, co.name as vendor_name, pf.full_name as requester_name
    from public.procurements_masked p
    left join public.projects pr on pr.id = p.project_id
    left join public.companies co on co.id = p.vendor_id
    left join public.profiles pf on pf.id = p.requested_by_id
    where not v_restricted or p.requested_by_id = v_uid
       or (v_role = 'Project Manager' and pr.project_manager_id = v_uid)
  ), docs as materialized (
    select s.*,
      coalesce((select jsonb_agg(jsonb_build_object('amount', r.amount, 'date', r.date, 'created_at', r.created_at, 'external_ref', r.external_ref) order by jsonb_build_object('amount', r.amount, 'date', r.date, 'created_at', r.created_at, 'external_ref', r.external_ref))
                from public.purchase_requests_masked r where r.procurement_id = s.id), '[]'::jsonb) as purchase_requests,
      coalesce((select jsonb_agg(jsonb_build_object('amount', o.amount, 'date', o.date, 'created_at', o.created_at, 'external_ref', o.external_ref) order by jsonb_build_object('amount', o.amount, 'date', o.date, 'created_at', o.created_at, 'external_ref', o.external_ref))
                from public.purchase_orders_masked o where o.procurement_id = s.id), '[]'::jsonb) as purchase_orders,
      coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'currency', i.currency, 'amount', i.amount, 'invoice_date', i.invoice_date,
                       'created_at', i.created_at, 'erp_outstanding_amount', i.erp_outstanding_amount, 'external_ref', i.external_ref,
                       'voided_at', i.voided_at, 'status', i.status,
                       'tax_treatment', i.tax_treatment, 'tax_amount', i.tax_amount, 'withheld_amount', i.withheld_amount, 'deduction_amount', i.deduction_amount,
                       'erp_docstatus', i.erp_docstatus, 'erp_cancelled_at', i.erp_cancelled_at) order by jsonb_build_object('id', i.id, 'currency', i.currency, 'amount', i.amount, 'invoice_date', i.invoice_date,
                       'created_at', i.created_at, 'erp_outstanding_amount', i.erp_outstanding_amount, 'external_ref', i.external_ref,
                       'voided_at', i.voided_at, 'status', i.status,
                       'tax_treatment', i.tax_treatment, 'tax_amount', i.tax_amount, 'withheld_amount', i.withheld_amount, 'deduction_amount', i.deduction_amount,
                       'erp_docstatus', i.erp_docstatus, 'erp_cancelled_at', i.erp_cancelled_at))
                from public.procurement_invoices_masked i where i.procurement_id = s.id), '[]'::jsonb) as procurement_invoices,
      coalesce((select jsonb_agg(jsonb_build_object('invoice_id', p.invoice_id, 'currency', p.currency, 'amount', p.amount,
                       'date', p.date, 'created_at', p.created_at, 'status', p.status, 'erp_docstatus', p.erp_docstatus, 'erp_cancelled_at', p.erp_cancelled_at) order by jsonb_build_object('invoice_id', p.invoice_id, 'currency', p.currency, 'amount', p.amount,
                       'date', p.date, 'created_at', p.created_at, 'status', p.status, 'erp_docstatus', p.erp_docstatus, 'erp_cancelled_at', p.erp_cancelled_at))
                from public.payments_masked p where p.procurement_id = s.id), '[]'::jsonb) as payments,
      coalesce((select jsonb_agg(jsonb_build_object('doctype', e.erp_doctype, 'doc_date', e.doc_date, 'grand_total', e.grand_total, 'outstanding_amount', e.outstanding_amount) order by jsonb_build_object('doctype', e.erp_doctype, 'doc_date', e.doc_date, 'grand_total', e.grand_total, 'outstanding_amount', e.outstanding_amount))
                from public.erp_purchase_documents_linked e
                where e.procurement_id = s.id and e.erp_docstatus = 1 and not e.pmo_owned), '[]'::jsonb) as erp_documents
    from scoped s
  ), sums as materialized (
    select d.*,
      (select count(*) from jsonb_array_elements(d.purchase_requests)) as n_req,
      (select count(*) from jsonb_array_elements(d.purchase_orders)) as n_order,
      (select count(*) from jsonb_array_elements(d.procurement_invoices) i where i->>'voided_at' is null) as n_inv,
      (select count(*) from jsonb_array_elements(d.payments)) as n_pay,
      (select count(*) from jsonb_array_elements(d.erp_documents)) as n_erp,
      (select case when count(*) = 0 or count(*) filter (where x->>'amount' is null) > 0 then null
                   else sum((x->>'amount')::numeric) end from jsonb_array_elements(d.purchase_requests) x) as req_sum,
      (select case when count(*) = 0 or count(*) filter (where x.amount is null) > 0 then null else sum(x.amount) end from (
        select (x->>'amount')::numeric as amount from jsonb_array_elements(d.purchase_orders) x
        union all select (x->>'grand_total')::numeric from jsonb_array_elements(d.erp_documents) x where x->>'doctype' = 'Purchase Order') x) as order_sum,
      (select case when count(*) = 0 or count(*) filter (where x.amount is null) > 0 then null else sum(x.amount) end from (
        select (x->>'amount')::numeric as amount from jsonb_array_elements(d.procurement_invoices) x where x->>'voided_at' is null
        union all select (x->>'grand_total')::numeric from jsonb_array_elements(d.erp_documents) x where x->>'doctype' = 'Purchase Invoice') x) as invoice_sum,
      (select case when count(*) = 0 or count(*) filter (where x.amount is null) > 0 then null else sum(x.amount) end from (
        select (x->>'amount')::numeric as amount from jsonb_array_elements(d.payments) x where x->>'status' = 'Paid'
        union all select (x->>'grand_total')::numeric from jsonb_array_elements(d.erp_documents) x where x->>'doctype' = 'Payment Entry') x) as paid_sum,
      (select case when count(*) = 0 or count(*) filter (where x->>'outstanding_amount' is null) > 0 then null
                   else greatest(sum((x->>'outstanding_amount')::numeric), 0) end
         from jsonb_array_elements(d.erp_documents) x where x->>'doctype' = 'Purchase Invoice') as erp_outstanding,
      (select count(*) from jsonb_array_elements(d.erp_documents) x where x->>'doctype' = 'Purchase Invoice') as n_erp_inv,
      (select count(*) from jsonb_array_elements(d.erp_documents) x where x->>'doctype' = 'Payment Entry') as n_erp_pay,
      (select count(*) from jsonb_array_elements(d.payments) x where x->>'status' = 'Paid') as n_paid
    from docs d
  ), figures as materialized (
    select s.*,
      case when v_role = 'Engineer' then s.total_value else
        coalesce(case when n_paid + n_erp_pay > 0 then paid_sum end, invoice_sum, order_sum,
          case when n_req > 0 then coalesce(req_sum, total_value)
               when n_order + n_inv + n_pay + n_erp = 0 then total_value end) end as most_real,
      case when v_role = 'Engineer' then 0
           when b.procurement_id is not null then b.unpaid                                                                            -- mut:owed_list
           when invoice_sum is null or ((n_paid + n_erp_pay > 0) and paid_sum is null) then null
           else 0 end as unpaid,
      b.procurement_id is not null as owes
    from sums s left join public.supplier_open_balances() b on b.procurement_id = s.id
  ), activity as materialized (
    -- Mirror needsYou.ts: a queue hint, not an authorization decision.
    select f.*, case
      when f.status = 'Requested' and f.requested_by_id is distinct from v_uid
        and v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
        and (v_role <> 'Project Manager' or f.project_manager_id = v_uid)
      then 'approve'
      when f.status = 'Vendor Invoiced' and v_role in ('Finance', 'Admin')
        and exists (
          select 1 from jsonb_array_elements(f.procurement_invoices) i
          where i->>'voided_at' is null and coalesce(i->>'invoice_date', i->>'created_at') is not null
            and case when i->>'erp_outstanding_amount' is not null then (i->>'erp_outstanding_amount')::numeric > 0
                     when i->>'amount' is null then true
                     else (i->>'amount')::numeric > coalesce((
                       select sum(coalesce((p->>'amount')::numeric, 0)) from jsonb_array_elements(f.payments) p
                       where p->>'status' = 'Paid' and i->>'id' is not null and i->>'currency' is not null
                         and p->>'invoice_id' = i->>'id' and p->>'currency' = i->>'currency'), 0)
                end)
      then 'pay'
      when f.status = 'Ordered' and (v_role = 'Admin' or f.requested_by_id = v_uid
        or (v_role = 'Project Manager' and f.project_manager_id = v_uid))
        and (jsonb_array_length(f.purchase_orders) = 0 or exists (
          select 1 from jsonb_array_elements(f.purchase_orders) o where coalesce(o->>'date', o->>'created_at') is not null))
      then 'receive'
    end as needs_reason
    from figures f
  ), filtered as materialized (
    select a.* from activity a
    where (coalesce(p_filters->>'tab', '') <> 'needs-you' or a.needs_reason is not null)
      and (coalesce(p_filters->>'statusMode', 'group') <> 'exact' or a.status::text = p_filters->>'status')
      and (coalesce(p_filters->>'statusMode', 'group') = 'exact' or case p_filters->>'status'
        when 'Needs approval' then a.status = 'Requested'
        when 'Open' then a.status::text in ('Draft', 'Requested', 'Approved', 'Vendor Quoted', 'Quote Selected')
        when 'Ordered' then a.status::text in ('Ordered', 'Received', 'Vendor Invoiced')
        when 'Vendor Invoiced' then a.status = 'Vendor Invoiced'
        when 'Paid' then a.status = 'Paid' else true end)
      and (coalesce(p_filters->>'project', '') = '' or a.project_id::text = p_filters->>'project')
      and (coalesce(p_filters->>'supplier', '') = '' or a.vendor_id::text = p_filters->>'supplier')
      and (coalesce(p_filters->>'raisedBy', '') = '' or a.requested_by_id::text = p_filters->>'raisedBy')
      and (coalesce(p_filters->>'category', '') = '' or case when p_filters->>'category' = 'none'
        then coalesce(a.budget_category::text, '') = '' else a.budget_category::text = p_filters->>'category' end)
      and (coalesce(p_filters->>'stage', '') not in ('request', 'order', 'receive', 'pay') or
        (case when a.status = 'Ordered' then 'order' when a.status = 'Received' then 'receive'
              when a.status in ('Vendor Invoiced', 'Paid') then 'pay' else 'request' end) = p_filters->>'stage')
      and (coalesce(p_filters->>'next', '') = '' or
        (case when a.status = 'Requested' then 'needs-approval' when a.status = 'Vendor Invoiced' then 'invoiced'
              when a.status in ('Paid', 'Rejected', 'Cancelled') then 'done' else 'in-progress' end) = p_filters->>'next')
      and (coalesce(btrim(p_filters->>'q'), '') = '' or exists (
        select 1 from (select a.title as text union all select a.code union all select a.vendor_name
          union all select a.requester_name union all select a.status::text
          union all select r->>'external_ref' from jsonb_array_elements(a.purchase_requests) r
          union all select o->>'external_ref' from jsonb_array_elements(a.purchase_orders) o
          union all select i->>'external_ref' from jsonb_array_elements(a.procurement_invoices) i) x
        where strpos(lower(x.text), lower(btrim(p_filters->>'q'))) > 0))
  ), totals as (
    select 'all' as scope, currency, status, count(*) as count,
           count(*) filter (where most_real is null) as unknown_count, sum(most_real) as known_amount,
           count(*) filter (where unpaid is null) as unpaid_unknown_count, sum(unpaid) as unpaid_known_amount,
           count(*) filter (where (case when owes then unpaid when status = 'Paid' then 0 else most_real end) is null) as pay_unknown_count,
           sum(case when owes then unpaid when status = 'Paid' then 0 else most_real end) as pay_known_amount,
           count(*) filter (where (case when needs_reason = 'pay' then unpaid else most_real end) is null) as needs_unknown_count,
           sum(case when needs_reason = 'pay' then unpaid else most_real end) as needs_known_amount
    from activity group by currency, status
    union all
    select 'needs_you', currency, status, count(*), count(*) filter (where most_real is null), sum(most_real),
           count(*) filter (where unpaid is null), sum(unpaid),
           count(*) filter (where (case when owes then unpaid when status = 'Paid' then 0 else most_real end) is null),
           sum(case when owes then unpaid when status = 'Paid' then 0 else most_real end),
           count(*) filter (where (case when needs_reason = 'pay' then unpaid else most_real end) is null),
           sum(case when needs_reason = 'pay' then unpaid else most_real end)
    from activity where needs_reason is not null group by currency, status
    union all
    select 'filtered', currency, status, count(*), count(*) filter (where most_real is null), sum(most_real),
           count(*) filter (where unpaid is null), sum(unpaid),
           count(*) filter (where (case when owes then unpaid when status = 'Paid' then 0 else most_real end) is null),
           sum(case when owes then unpaid when status = 'Paid' then 0 else most_real end),
           count(*) filter (where (case when needs_reason = 'pay' then unpaid else most_real end) is null),
           sum(case when needs_reason = 'pay' then unpaid else most_real end)
    from filtered group by currency, status
  ), enriched as materialized (
    select p.created_at, p.id, p.status,
      (to_jsonb(p) - 'project_name' - 'project_short_name' - 'project_code' - 'project_manager_id' - 'vendor_name' - 'requester_name'
         - 'n_req' - 'n_order' - 'n_inv' - 'n_pay' - 'n_erp' - 'req_sum' - 'order_sum' - 'invoice_sum' - 'paid_sum'
         - 'erp_outstanding' - 'n_erp_inv' - 'n_erp_pay' - 'n_paid' - 'most_real' - 'unpaid' - 'owes') ||
      jsonb_build_object('project', case when p.project_name is null then null else jsonb_build_object('name', p.project_name,
        'short_name', p.project_short_name, 'code', p.project_code, 'project_manager_id', p.project_manager_id) end,
        'vendor', case when p.vendor_name is null then null else jsonb_build_object('name', p.vendor_name) end,
        'requested_by', case when p.requester_name is null then null else jsonb_build_object('full_name', p.requester_name) end,
        'status_events', coalesce((select jsonb_agg(jsonb_build_object('to_status', e.to_status, 'created_at', e.created_at) order by jsonb_build_object('to_status', e.to_status, 'created_at', e.created_at))
          from public.procurement_status_events e where e.procurement_id = p.id), '[]'::jsonb),
        'receipts', coalesce((select jsonb_agg(jsonb_build_object('receipt_date', r.receipt_date, 'created_at', r.created_at) order by jsonb_build_object('receipt_date', r.receipt_date, 'created_at', r.created_at))
          from public.procurement_receipts r where r.procurement_id = p.id), '[]'::jsonb)) as row_data
    from filtered p
  ), page as materialized (
    select * from enriched
    where p_after_created_at is null or created_at < p_after_created_at
       or (created_at = p_after_created_at and id > p_after_id)
    order by created_at desc, id asc
    -- The default cursor advances one page. Whole-set views reuse the visible prefix.
    limit case when p_after_id is not null and p_filters->'remainder' = 'true'::jsonb then 1000 else 50 end
  )
  select jsonb_build_object(
    'may_order', v_order, 'may_read_all_cases', v_case,
    'total', (select count(*) from scoped),
    'needs_you_total', (select count(*) from activity where needs_reason is not null),
    'filtered_total', (select count(*) from filtered),
    'totals', (select coalesce(jsonb_agg(to_jsonb(t) - 'scope' order by t.currency, t.status), '[]'::jsonb) from totals t where scope = 'all'),
    'needs_you_totals', (select coalesce(jsonb_agg(to_jsonb(t) - 'scope' order by t.currency, t.status), '[]'::jsonb) from totals t where scope = 'needs_you'),
    'filtered_totals', (select coalesce(jsonb_agg(to_jsonb(t) - 'scope' order by t.currency, t.status), '[]'::jsonb) from totals t where scope = 'filtered'),
    -- Keep only fixed-width row fingerprints in the revision input, including off-page changes.
    '_row_revision', (select md5(string_agg(md5(row_data::text), '' order by created_at desc, id asc)) from enriched),
    'rows', (select coalesce(jsonb_agg(row_data order by created_at desc, id asc), '[]'::jsonb) from page)
  ), array(select id from filtered where status = 'Requested' order by id)
  into v_result, v_requested;
  -- As on the existing list, an unavailable route hint leaves the row unrouted.
  begin
    select coalesce(jsonb_agg(route_data order by route_data), '[]'::jsonb) into v_routes
    from (select jsonb_set(to_jsonb(r), '{approvers}',
             coalesce((select jsonb_agg(a order by a) from jsonb_array_elements(r.approvers) a), '[]'::jsonb)) as route_data
      from public.get_procurement_approval_routes(v_requested) r) routes;
  exception when others then
    v_routes := '[]'::jsonb;
  end;
  -- Hash only the visible, projected set and its visible route hints, never underlying rows.
  v_revision := md5(((v_result - 'rows') || jsonb_build_object('approval_routes', v_routes))::text);
  return (v_result - '_row_revision') || jsonb_build_object(
    'set_revision', v_revision,
    'approval_routes', coalesce((select jsonb_agg(r order by r)
      from jsonb_array_elements(v_routes) r
      join jsonb_array_elements(v_result->'rows') x on x->>'id' = r->>'procurement_id'), '[]'::jsonb));
end $$;
create or replace function public.assert_purchase_list_page_3023() returns void
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_ok boolean;
begin
  select md5(p.prosrc) = 'bea45e92d53d63e23ce01c909bf8a0e0' and not p.prosecdef and p.provolatile = 's'
         and not p.proretset and not p.proisstrict and p.pronargdefaults = 3
         and p.proconfig = array['search_path=public, pg_temp']::text[]
         and l.lanname = 'plpgsql' and p.prorettype = 'jsonb'::regtype
    into v_ok from pg_proc p join pg_language l on l.oid = p.prolang
    where p.oid = to_regprocedure('public.purchase_list_page(timestamp with time zone,uuid,jsonb)');
  if v_ok is distinct from true then
    raise exception '3023 rollback: purchase_list_page is absent or has changed';
  end if;
end $$;

-- Whether the three-way match stops the payments of a purchase, and the number of each bill that it holds.
drop function public.payables_bill_hold(uuid[]);
create function public.payables_bill_hold(p_procurement_ids uuid[])
returns table (procurement_id uuid, has_held_bill boolean, held_bill text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  return query
    select p.id, h.held,
           case when h.held then
             (select string_agg(coalesce(nullif(btrim(i.reference_number), ''), i.vi_number), ', ' order by i.invoice_date, i.id)
                from public.procurement_invoices i
               where i.procurement_id = p.id and public.bill_match_evaluate(i.id) ->> 'status' = 'held') end                          -- mut:hold_named
      from unnest(p_procurement_ids) as u (id)
      join public.procurements p on p.id = u.id
     cross join lateral (select public.purchase_has_held_bill(p.id) as held) h
     where p.org_id = (select public.auth_org_id())
       and (select public.is_active_member())
       and (select public.actor_shown_prices());
end;
$$;
revoke all on function public.payables_bill_hold(uuid[]) from public, anon, authenticated;
grant execute on function public.payables_bill_hold(uuid[]) to authenticated;
