-- 2877: the company procurement list is computed on the server. The screen used to read every purchase (with its
-- requests, orders, supplier bills, payments, receipts and stage events) plus every linked accounting document, and
-- derive its figures in the browser; a 5,000-purchase organisation sent ~2 MB to the phone on every open. Now it reads
-- one page of rows (procurement_list_page) and the figures (procurement_list_figures).
--
-- The rules are the browser's own, ported line by line, and the browser formulas stay the oracle
-- (pmo-portal/src/lib/procurement/__tests__/serverListOracle.ts; pinned by serverListOracle.test.ts and
-- supabase/tests/2877_procurement_list_server.test.sql, and held row for row on a real database by
-- procurementServerList.differential.test.ts). Mutation markers below (`mut:`) name the pgTAP assertion each breaks.
--   money        procurementMoney.ts procurementMoney / supplierUnpaid, listModel.ts moneyForListRow / figureForListRow /
--                totalsByCurrency (an Engineer's figures are the request amount only)
--   needs you    pages/procurement/blocks/needsYou.ts
--   stage, age   stage.ts stageForStatus / stageDates, rowDerivations.ts ageInStage
--   ERP linking  withLinkedDocuments / groupErpDocumentsByProcurement over erp_purchase_documents_linked
--                (submitted, not PMO-pushed), read only by a caller who may see prices, as the screen does
--   scope        pages/Procurement.tsx `all` (orderers and case readers: every readable purchase; Engineer: own;
--                Project Manager: own plus managed projects) and ProcurementBlock.tsx `ownScoped`
--   filters      Procurement.tsx rowFilter / matchesWorkingSetStatus / matchesCategory, listModel.matchesStage,
--                procurementSearch.matchesSearch
--
-- Security invoker, reading the very sources the screen reads: the tables while the organisation does not hide prices,
-- the price-masked views while it does (priceReadPath.ts priceSource / maskSelection). RLS and the masked views decide
-- every row and every amount exactly as they do for the screen's own reads; nothing here widens a read. Money in the
-- figures is withheld (null) from a caller who may not see prices, as the screen withholds it.
-- New functions only; no table, policy or grant on data changes.
-- Rollback: supabase/migrations/rollback/2877_procurement_list_server_down.sql

create or replace function public.procurement_list_rows(p_filters jsonb default '{}'::jsonb)
  returns table (
    id uuid, title text, code text, pr_number text, status text, currency text, total_value numeric,
    created_at timestamptz, updated_at timestamptz, project_id uuid, vendor_id uuid, requested_by_id uuid,
    budget_category text,
    project_visible boolean, project_name text, project_short_name text, project_code text, project_manager_id uuid,
    vendor_visible boolean, vendor_name text, requester_visible boolean, requester_name text,
    table_scope boolean,          -- ProcurementBlock ownScoped (the table and stage band read only these)
    matches boolean,              -- every page filter, the tab included
    needs_reason text, needs_since timestamptz,
    stage text, age int, lifecycle_rank int,
    most_real numeric,            -- the row's own derivation (cells, stage band, value sort); null = none
    list_most_real numeric,       -- figureForListRow most-real basis for the viewer's role; null = unknown
    list_unpaid numeric,          -- figureForListRow unpaid() for the viewer's role; null = unknown
    first_invoice_date date       -- supplierInvoiceDate
  )
  language sql stable security invoker set search_path = public, pg_temp
as $$
  with f as materialized (
    select coalesce((select public.get_hide_prices_enabled()), true) as hide,
           auth.uid() as uid,
           (select public.auth_role()) as role,
           coalesce((select public.actor_may_order_purchases()), false) as may_order,
           coalesce((select public.actor_may_read_purchase_cases()), false) as may_read_all,
           lower(btrim(coalesce(p_filters->>'q', ''))) as q
  ), fs as materialized (
    select f.*, (not f.hide or coalesce((select public.get_may_see_prices()), false)) as see from f  -- mut:M7 see
  ), p as (
    select x.id, x.title, x.code, x.pr_number, x.status::text as status, x.currency, x.total_value, x.created_at, x.updated_at,
           x.project_id, x.vendor_id, x.requested_by_id, x.budget_category::text as budget_category
      from public.procurements x where not (select hide from fs)
    union all
    select x.id, x.title, x.code, x.pr_number, x.status::text, x.currency, x.total_value, x.created_at, x.updated_at,
           x.project_id, x.vendor_id, x.requested_by_id, x.budget_category::text
      from public.procurements_masked x where (select hide from fs)
  ), s as materialized (
    -- Procurement.tsx `all`.
    select p.*, pj.id is not null as project_visible, pj.name as project_name, pj.short_name as project_short_name,
           pj.code as project_code, pj.project_manager_id, v.id is not null as vendor_visible, v.name as vendor_name,
           u.id is not null as requester_visible, u.full_name as requester_name,
           -- ProcurementBlock ownScoped: an Engineer who does not order by role reads only their own requests.
           (fs.role is distinct from 'Engineer' or fs.may_order or p.requested_by_id = fs.uid) as table_scope
      from p
      cross join fs
      left join public.projects pj on pj.id = p.project_id
      left join public.companies v on v.id = p.vendor_id
      left join public.profiles u on u.id = p.requested_by_id
     where fs.may_order or fs.may_read_all
        or (fs.role is distinct from 'Engineer' and fs.role is distinct from 'Project Manager')
        or (fs.role = 'Engineer' and p.requested_by_id = fs.uid)
        or (fs.role = 'Project Manager' and (p.requested_by_id = fs.uid or pj.project_manager_id = fs.uid))  -- mut:M1 pm_scope
  ), pr_src as (
    select r.procurement_id, r.amount, r.date, r.created_at, r.external_ref from public.purchase_requests r where not (select hide from fs)
    union all
    select r.procurement_id, r.amount, r.date, r.created_at, r.external_ref from public.purchase_requests_masked r where (select hide from fs)
  ), rq as (
    select r.procurement_id, count(*) as n, bool_or(r.amount is null) as any_null, sum(r.amount) as total,
           min(coalesce(r.date::timestamp at time zone 'UTC', r.created_at)) as first_at,
           bool_or((select q from fs) <> '' and position((select q from fs) in lower(r.external_ref)) > 0) as ref_hit
      from pr_src r where r.procurement_id in (select s.id from s) group by r.procurement_id
  ), po_src as (
    select o.procurement_id, o.amount, o.date, o.created_at, o.external_ref from public.purchase_orders o where not (select hide from fs)
    union all
    select o.procurement_id, o.amount, o.date, o.created_at, o.external_ref from public.purchase_orders_masked o where (select hide from fs)
  ), po as (
    select o.procurement_id, count(*) as n, bool_or(o.amount is null) as any_null, sum(o.amount) as total,
           min(coalesce(o.date::timestamp at time zone 'UTC', o.created_at)) as first_at,
           bool_or((select q from fs) <> '' and position((select q from fs) in lower(o.external_ref)) > 0) as ref_hit
      from po_src o where o.procurement_id in (select s.id from s) group by o.procurement_id
  ), inv_src as (
    select i.id, i.procurement_id, i.currency, i.amount, i.invoice_date, i.created_at, i.erp_outstanding_amount, i.external_ref, i.voided_at
      from public.procurement_invoices i where not (select hide from fs)
    union all
    select i.id, i.procurement_id, i.currency, i.amount, i.invoice_date, i.created_at, i.erp_outstanding_amount, i.external_ref, i.voided_at
      from public.procurement_invoices_masked i where (select hide from fs)
  ), pay_src as (
    select y.procurement_id, y.invoice_id, y.currency, y.amount, y.date, y.created_at, y.status::text as status
      from public.payments y where not (select hide from fs)
    union all
    select y.procurement_id, y.invoice_id, y.currency, y.amount, y.date, y.created_at, y.status::text
      from public.payments_masked y where (select hide from fs)
  ), paid_by_bill as (
    select y.invoice_id, y.currency, sum(coalesce(y.amount, 0)) as paid
      from pay_src y where y.status = 'Paid' and y.invoice_id is not null group by y.invoice_id, y.currency
  ), inv_bal as (
    -- needsYou.ts invoiceHasBalance, one row per non-voided bill.
    select i.procurement_id, i.invoice_date, i.created_at,
           case
             when i.erp_outstanding_amount is not null then i.erp_outstanding_amount > 0
             when i.amount is null then true
             else i.amount - coalesce(b.paid, 0) > 0
           end as has_balance
      from inv_src i
      left join paid_by_bill b on b.invoice_id = i.id and coalesce(i.currency, '') <> '' and b.currency = i.currency
     where i.voided_at is null and i.procurement_id in (select s.id from s)
  ), inv as (
    select i.procurement_id,
           count(*) filter (where i.voided_at is null) as n,  -- mut:M6 voided
           coalesce(bool_or(i.amount is null) filter (where i.voided_at is null), false) as any_null,
           sum(i.amount) filter (where i.voided_at is null) as total,
           min(i.invoice_date) filter (where i.voided_at is null) as first_invoice_date,
           -- stageDates reads every bill, voided ones included.
           min(coalesce(i.invoice_date::timestamp at time zone 'UTC', i.created_at)) as first_at,
           bool_or((select q from fs) <> '' and position((select q from fs) in lower(i.external_ref)) > 0) as ref_hit
      from inv_src i where i.procurement_id in (select s.id from s) group by i.procurement_id
  ), due as (
    select b.procurement_id, min(coalesce(b.invoice_date::timestamp at time zone 'UTC', b.created_at)) as since
      from inv_bal b where b.has_balance group by b.procurement_id
  ), pay as (
    select y.procurement_id, count(*) as n_all,
           count(*) filter (where y.status = 'Paid') as n_paid,
           coalesce(bool_or(y.amount is null) filter (where y.status = 'Paid'), false) as paid_null,
           sum(y.amount) filter (where y.status = 'Paid') as paid_total,
           min(coalesce(y.date::timestamp at time zone 'UTC', y.created_at)) filter (where y.status = 'Paid') as paid_first_at
      from pay_src y where y.procurement_id in (select s.id from s) group by y.procurement_id
  ), rc as (
    select c.procurement_id, min(coalesce(c.receipt_date::timestamp at time zone 'UTC', c.created_at)) as first_at
      from public.procurement_receipts c where c.procurement_id in (select s.id from s) group by c.procurement_id
  ), ev as (
    -- ageInStage: the latest event into the current stage (Request: the current status itself, none for a Draft).
    select e.procurement_id,
           max(e.created_at) filter (where s.status <> 'Draft' and e.to_status::text = s.status) as request_at,
           max(e.created_at) filter (where e.to_status::text = 'Ordered') as order_at,
           max(e.created_at) filter (where e.to_status::text = 'Received') as receive_at,
           max(e.created_at) filter (where e.to_status::text in ('Vendor Invoiced', 'Paid')) as pay_at
      from public.procurement_status_events e join s on s.id = e.procurement_id
     group by e.procurement_id
  ), erp as (
    select d.procurement_id, count(*) as n,
           count(*) filter (where d.erp_doctype = 'Purchase Order') as po_n,
           coalesce(bool_or(d.grand_total is null) filter (where d.erp_doctype = 'Purchase Order'), false) as po_null,
           sum(d.grand_total) filter (where d.erp_doctype = 'Purchase Order') as po_total,
           count(*) filter (where d.erp_doctype = 'Purchase Invoice') as pi_n,
           coalesce(bool_or(d.grand_total is null) filter (where d.erp_doctype = 'Purchase Invoice'), false) as pi_null,
           sum(d.grand_total) filter (where d.erp_doctype = 'Purchase Invoice') as pi_total,
           coalesce(bool_or(d.outstanding_amount is null) filter (where d.erp_doctype = 'Purchase Invoice'), false) as pi_out_null,
           sum(d.outstanding_amount) filter (where d.erp_doctype = 'Purchase Invoice') as pi_out_total,
           count(*) filter (where d.erp_doctype = 'Payment Entry') as pe_n,
           coalesce(bool_or(d.grand_total is null) filter (where d.erp_doctype = 'Payment Entry'), false) as pe_null,
           sum(d.grand_total) filter (where d.erp_doctype = 'Payment Entry') as pe_total,
           min(d.doc_date::timestamp at time zone 'UTC') filter (where d.erp_doctype = 'Purchase Order') as po_first_at,
           min(d.doc_date::timestamp at time zone 'UTC') filter (where d.erp_doctype = 'Purchase Receipt') as rc_first_at,
           min(d.doc_date::timestamp at time zone 'UTC') filter (where d.erp_doctype in ('Purchase Invoice', 'Payment Entry')) as pay_first_at
      from public.erp_purchase_documents_linked d
     where (select see from fs) and d.erp_docstatus = 1 and not d.pmo_owned
       and d.procurement_id in (select s.id from s)
     group by d.procurement_id
  ), c as (
    -- Counts and sums with no row read as zero / none, so each rule below reads like the browser's.
    select s.*,
           coalesce(rq.n, 0) as pr_n, coalesce(rq.any_null, false) as pr_null, rq.total as pr_total, rq.first_at as pr_first_at,
           coalesce(po.n, 0) as po_n, coalesce(po.any_null, false) as po_null, po.total as po_total, po.first_at as po_first_at,
           coalesce(inv.n, 0) as inv_n, inv.any_null as inv_null, inv.total as inv_total, inv.first_at as inv_first_at,
           inv.first_invoice_date,
           coalesce(pay.n_all, 0) as pay_all_n, coalesce(pay.n_paid, 0) as paid_n, coalesce(pay.paid_null, false) as paid_null,
           pay.paid_total, pay.paid_first_at, rc.first_at as rc_first_at,
           ev.request_at, ev.order_at, ev.receive_at, ev.pay_at,
           coalesce(erp.n, 0) as erp_n,
           coalesce(erp.po_n, 0) as erp_po_n, coalesce(erp.po_null, false) as erp_po_null, erp.po_total as erp_po_total,
           coalesce(erp.pi_n, 0) as erp_pi_n, coalesce(erp.pi_null, false) as erp_pi_null, erp.pi_total as erp_pi_total,
           coalesce(erp.pi_out_null, false) as erp_pi_out_null, erp.pi_out_total as erp_pi_out_total,
           coalesce(erp.pe_n, 0) as erp_pe_n, coalesce(erp.pe_null, false) as erp_pe_null, erp.pe_total as erp_pe_total,
           erp.po_first_at as erp_po_first_at, erp.rc_first_at as erp_rc_first_at, erp.pay_first_at as erp_pay_first_at,
           due.since as due_since,
           coalesce(rq.ref_hit, false) or coalesce(po.ref_hit, false) or coalesce(inv.ref_hit, false) as ref_hit
      from s
      left join rq on rq.procurement_id = s.id
      left join po on po.procurement_id = s.id
      left join inv on inv.procurement_id = s.id
      left join pay on pay.procurement_id = s.id
      left join rc on rc.procurement_id = s.id
      left join ev on ev.procurement_id = s.id
      left join erp on erp.procurement_id = s.id
      left join due on due.procurement_id = s.id
  ), m as (
    -- procurementMoney: a figure is (amount, unknown); "none recorded" is a null amount that is not unknown.
    select c.*,
           case
             when c.pr_n > 0 then case when not c.pr_null then c.pr_total else c.total_value end
             when c.po_n + c.inv_n + c.pay_all_n + c.erp_n > 0 then null
             else c.total_value
           end as requested,
           (c.po_n + c.erp_po_n > 0) as ord_has,
           (c.po_n + c.erp_po_n > 0 and (c.po_null or c.erp_po_null)) as ord_unknown,
           coalesce(c.po_total, 0) + coalesce(c.erp_po_total, 0) as ord_sum,
           (c.inv_n + c.erp_pi_n > 0) as inv_has,
           (c.inv_n + c.erp_pi_n > 0 and (coalesce(c.inv_null, false) or c.erp_pi_null)) as inv_unknown,
           coalesce(c.inv_total, 0) + coalesce(c.erp_pi_total, 0) as inv_sum,
           (c.paid_n + c.erp_pe_n > 0) as paid_has,
           (c.paid_n + c.erp_pe_n > 0 and (c.paid_null or c.erp_pe_null)) as paid_unknown,
           coalesce(c.paid_total, 0) + coalesce(c.erp_pe_total, 0) as paid_sum
      from c
  ), u as (
    select m.*,
           case
             when m.inv_n = 0 and m.erp_pi_n > 0 then case when m.erp_pi_out_null then null else greatest(coalesce(m.erp_pi_out_total, 0), 0) end  -- mut:M5 erp_outstanding
             when m.inv_unknown or m.paid_unknown then null
             else greatest((case when m.inv_has then m.inv_sum else 0 end) - (case when m.paid_has then m.paid_sum else 0 end), 0)
           end as unpaid,
           case
             when m.paid_has and not m.paid_unknown then m.paid_sum
             when m.inv_has and not m.inv_unknown then m.inv_sum
             when m.ord_has and not m.ord_unknown then m.ord_sum
             else m.requested
           end as full_most_real,
           case m.status when 'Ordered' then 'Order' when 'Received' then 'Receive'
                         when 'Vendor Invoiced' then 'Pay' when 'Paid' then 'Pay' else 'Request' end as stage_name
      from m
  ), d as (
    select u.*,
           case
             when u.status = 'Requested' and fs.uid is distinct from u.requested_by_id
                  and fs.role in ('Admin', 'Executive', 'Project Manager', 'Finance')
                  and (fs.role <> 'Project Manager' or u.project_manager_id = fs.uid) then 'approve'  -- mut:M2 pm_manages
             when u.status = 'Vendor Invoiced' and fs.role in ('Finance', 'Admin') then case when u.due_since is not null then 'pay' end
             when u.status = 'Ordered' and (fs.role = 'Admin' or fs.uid = u.requested_by_id
                                            or (fs.role = 'Project Manager' and u.project_manager_id = fs.uid)) then 'receive'
           end as reason,
           coalesce(
             case u.stage_name when 'Request' then u.request_at when 'Order' then u.order_at
                               when 'Receive' then u.receive_at else u.pay_at end,
             case u.stage_name when 'Request' then u.pr_first_at
                               when 'Order' then least(u.po_first_at, u.erp_po_first_at)
                               when 'Receive' then least(u.rc_first_at, u.erp_rc_first_at)
                               else least(u.inv_first_at, u.paid_first_at, u.erp_pay_first_at) end,
             u.created_at) as entered,
           -- supplierUnpaid: with no supplier invoice amount on record the balance is unknown, never zero.
           case when not u.inv_has then null else u.unpaid end as supplier_unpaid,
           fs.role = 'Engineer' as request_only,
           fs.q
      from u cross join fs
  )
  select d.id, d.title, d.code, d.pr_number, d.status, d.currency, d.total_value, d.created_at, d.updated_at,
         d.project_id, d.vendor_id, d.requested_by_id, d.budget_category,
         d.project_visible, d.project_name, d.project_short_name, d.project_code, d.project_manager_id,
         d.vendor_visible, d.vendor_name, d.requester_visible, d.requester_name,
         d.table_scope,
         (nullif(p_filters->>'tab', '') is distinct from 'needs-you' or d.reason is not null)
           and case
                 when coalesce(p_filters->>'statusMode', 'group') = 'exact' then d.status = coalesce(p_filters->>'status', '')
                 else case coalesce(nullif(p_filters->>'status', ''), 'All')
                        when 'Needs approval' then d.status = 'Requested'
                        when 'Open' then d.status in ('Draft', 'Requested', 'Approved', 'Vendor Quoted', 'Quote Selected')
                        when 'Ordered' then d.status in ('Ordered', 'Received', 'Vendor Invoiced')
                        when 'Vendor Invoiced' then d.status = 'Vendor Invoiced'
                        when 'Paid' then d.status = 'Paid'
                        else true end
               end
           and (d.q = '' or d.ref_hit
                or position(d.q in lower(d.title)) > 0 or position(d.q in lower(coalesce(d.code, ''))) > 0
                or position(d.q in lower(coalesce(d.vendor_name, ''))) > 0 or position(d.q in lower(coalesce(d.requester_name, ''))) > 0
                or position(d.q in lower(d.status)) > 0)
           and (nullif(p_filters->>'project', '') is null or d.project_id::text = p_filters->>'project')
           and (nullif(p_filters->>'supplier', '') is null or d.vendor_id::text = p_filters->>'supplier')
           and (nullif(p_filters->>'raisedBy', '') is null or d.requested_by_id::text = p_filters->>'raisedBy')
           and case coalesce(p_filters->>'category', '')
                 when '' then true when 'none' then d.budget_category is null
                 else d.budget_category is not distinct from p_filters->>'category' end
           and (nullif(p_filters->>'stage', '') is null or lower(d.stage_name) = p_filters->>'stage')
           as matches,
         d.reason,
         case d.reason
           when 'approve' then least(d.pr_first_at, d.created_at)
           when 'pay' then d.due_since
           when 'receive' then case when d.po_n > 0 then d.po_first_at else d.created_at end
         end,
         d.stage_name,
         greatest(0, floor(extract(epoch from (now() - d.entered)) / 86400))::int,
         array_position(array['Draft', 'Requested', 'Approved', 'Vendor Quoted', 'Quote Selected', 'Ordered', 'Received',
                               'Vendor Invoiced', 'Rejected', 'Paid', 'Cancelled'], d.status) - 1,
         d.full_most_real,
         case when d.request_only then d.total_value else d.full_most_real end,  -- mut:M4 request_only
         case when d.request_only then 0 else d.supplier_unpaid end,
         d.first_invoice_date
    from d
$$;

-- One page of the table, in the screen's row shape (the browser still derives each drawn row from the nested records,
-- so every cell reads as before), plus the matching count. p_limit null = every matching row (Export, select-all,
-- Board and Grouped views read the whole filtered set this way, on demand). p_filters->>'scope' = 'page' reads the
-- page's own set (Board, Grouped, Export); anything else the table's (ProcurementBlock).
create or replace function public.procurement_list_page(
  p_filters jsonb default '{}'::jsonb, p_sort text default null, p_dir text default 'asc',
  p_offset int default 0, p_limit int default 50)
  returns jsonb
  language sql stable security invoker set search_path = public, pg_temp
as $$
  with fs as materialized (
    select coalesce((select public.get_hide_prices_enabled()), true) as hide,
           (not coalesce((select public.get_hide_prices_enabled()), true) or coalesce((select public.get_may_see_prices()), false)) as see
  ), r as materialized (
    select r.* from public.procurement_list_rows(p_filters) r
     where case when nullif(p_filters->>'id', '') is not null then r.id::text = p_filters->>'id' and r.table_scope
                when p_filters->>'scope' = 'page' then r.matches
                else r.matches and r.table_scope end
  ), k as (
    select r.*,
           case when p_sort is null then null else case p_sort
             when 'title' then r.title
             when 'category' then coalesce(p_filters->'categoryLabels'->>coalesce(r.budget_category, ''), coalesce(r.budget_category, ''))
             when 'owner' then coalesce(r.requester_name, '')
             when 'project' then case when r.project_visible then coalesce(nullif(btrim(r.project_short_name), ''), r.project_name) else '' end
             when 'value' then null when 'stage' then null when 'age' then null
             else to_char(r.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')
           end end as tkey,
           case p_sort
             when 'value' then coalesce(r.most_real, 0)
             when 'stage' then coalesce(r.lifecycle_rank, 99)::numeric * 1000000 + r.age
             when 'age' then r.age::numeric
           end as nkey
      from r
  ), o as (
    select k.id, row_number() over (order by
             case when p_sort is not null and p_dir = 'desc' then null else k.tkey end collate "und-x-icu" asc,
             case when p_sort is not null and p_dir = 'desc' then k.tkey end collate "und-x-icu" desc,
             case when p_sort is not null and p_dir = 'desc' then null else k.nkey end asc,
             case when p_sort is not null and p_dir = 'desc' then k.nkey end desc,
             -- The order the rows arrive in when no column sort is chosen (and the tie order when one is).
             case when p_filters->>'tab' = 'needs-you' then date_trunc('milliseconds', k.needs_since) end asc,
             case when p_filters->>'tab' = 'needs-you' then null else date_trunc('milliseconds', k.created_at) end desc,
             k.id asc) as rn
      from k
  ), pg as (
    select r.*, o.rn from r join o on o.id = r.id
     where o.rn > greatest(coalesce(p_offset, 0), 0) and (p_limit is null or o.rn <= greatest(coalesce(p_offset, 0), 0) + p_limit)
  )
  select jsonb_build_object(
    'total', (select count(*) from r),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pg.id, 'title', pg.title, 'code', pg.code, 'pr_number', pg.pr_number, 'status', pg.status,
        'currency', pg.currency, 'total_value', pg.total_value, 'created_at', pg.created_at, 'updated_at', pg.updated_at,
        'project_id', pg.project_id, 'vendor_id', pg.vendor_id, 'requested_by_id', pg.requested_by_id,
        'budget_category', pg.budget_category,
        'project', case when pg.project_visible then jsonb_build_object('name', pg.project_name, 'short_name', pg.project_short_name,
                         'code', pg.project_code, 'project_manager_id', pg.project_manager_id) end,
        'vendor', case when pg.vendor_visible then jsonb_build_object('name', pg.vendor_name) end,
        'requested_by', case when pg.requester_visible then jsonb_build_object('full_name', pg.requester_name) end,
        'status_events', coalesce((select jsonb_agg(jsonb_build_object('to_status', e.to_status, 'created_at', e.created_at))
                                     from public.procurement_status_events e where e.procurement_id = pg.id), '[]'::jsonb),
        'purchase_requests', coalesce((select jsonb_agg(jsonb_build_object('amount', x.amount, 'date', x.date, 'created_at', x.created_at, 'external_ref', x.external_ref))
                                         from (select a.amount, a.date, a.created_at, a.external_ref from public.purchase_requests a where a.procurement_id = pg.id and not (select hide from fs)
                                               union all
                                               select a.amount, a.date, a.created_at, a.external_ref from public.purchase_requests_masked a where a.procurement_id = pg.id and (select hide from fs)) x), '[]'::jsonb),
        'purchase_orders', coalesce((select jsonb_agg(jsonb_build_object('amount', x.amount, 'date', x.date, 'created_at', x.created_at, 'external_ref', x.external_ref))
                                       from (select a.amount, a.date, a.created_at, a.external_ref from public.purchase_orders a where a.procurement_id = pg.id and not (select hide from fs)
                                             union all
                                             select a.amount, a.date, a.created_at, a.external_ref from public.purchase_orders_masked a where a.procurement_id = pg.id and (select hide from fs)) x), '[]'::jsonb),
        'receipts', coalesce((select jsonb_agg(jsonb_build_object('receipt_date', c.receipt_date, 'created_at', c.created_at))
                                from public.procurement_receipts c where c.procurement_id = pg.id), '[]'::jsonb),
        'procurement_invoices', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'currency', x.currency, 'amount', x.amount, 'invoice_date', x.invoice_date,
                                                   'created_at', x.created_at, 'erp_outstanding_amount', x.erp_outstanding_amount, 'external_ref', x.external_ref, 'voided_at', x.voided_at))
                                            from (select a.id, a.currency, a.amount, a.invoice_date, a.created_at, a.erp_outstanding_amount, a.external_ref, a.voided_at
                                                    from public.procurement_invoices a where a.procurement_id = pg.id and not (select hide from fs)
                                                  union all
                                                  select a.id, a.currency, a.amount, a.invoice_date, a.created_at, a.erp_outstanding_amount, a.external_ref, a.voided_at
                                                    from public.procurement_invoices_masked a where a.procurement_id = pg.id and (select hide from fs)) x), '[]'::jsonb),
        'payments', coalesce((select jsonb_agg(jsonb_build_object('invoice_id', x.invoice_id, 'currency', x.currency, 'amount', x.amount, 'date', x.date,
                                       'created_at', x.created_at, 'status', x.status))
                                from (select a.invoice_id, a.currency, a.amount, a.date, a.created_at, a.status from public.payments a where a.procurement_id = pg.id and not (select hide from fs)
                                      union all
                                      select a.invoice_id, a.currency, a.amount, a.date, a.created_at, a.status from public.payments_masked a where a.procurement_id = pg.id and (select hide from fs)) x), '[]'::jsonb),
        -- The linked accounting documents the screen reads (useErpPurchases), for the drawn rows only.
        'erp_documents', coalesce((select jsonb_agg(jsonb_build_object('procurementId', l.procurement_id, 'doctype', l.erp_doctype,
                                            'grandTotal', l.grand_total, 'outstanding', l.outstanding_amount, 'docDate', l.doc_date))
                                     from public.erp_purchase_documents_linked l
                                    where l.procurement_id = pg.id and l.erp_docstatus = 1 and not l.pmo_owned and (select see from fs)), '[]'::jsonb)
      ) order by pg.rn) from pg), '[]'::jsonb)
  )
$$;

-- The figures the screen used to total in the browser: tab counts, the Needs-you money, the two summary tiles, the filter
-- options, and the table's stage band. Money is null for a caller who may not see prices.
create or replace function public.procurement_list_figures(p_filters jsonb default '{}'::jsonb)
  returns jsonb
  language sql stable security invoker set search_path = public, pg_temp
as $$
  with fs as materialized (
    select (not coalesce((select public.get_hide_prices_enabled()), true) or coalesce((select public.get_may_see_prices()), false)) as see,
           auth.uid() as uid, (select public.auth_role()) as role
  ), a as materialized (
    select * from public.procurement_list_rows(p_filters)
  ), t as materialized (
    select * from a where a.matches and a.table_scope
  ), routes as (
    select x.procurement_id, x.route, x.approvers
      from public.get_procurement_approval_routes(array(select t.id from t where t.status = 'Requested')) x
  ), money_rows as (
    -- totalsByCurrency's three bases, one figure per row (null = unknown).
    select a.currency, a.status, a.needs_reason as reason, a.first_invoice_date,
           a.list_most_real as most_real,
           case when a.status = 'Vendor Invoiced' then a.list_unpaid when a.status = 'Paid' then 0 else a.list_most_real end as pay,
           case when a.needs_reason = 'pay' then a.list_unpaid else a.list_most_real end as needs  -- mut:M3 pay_basis
      from a
  )
  select jsonb_build_object(
    'allCount', (select count(*) from a),
    'needsYouCount', (select count(*) from a where a.needs_reason is not null),
    'shown', (select count(*) from a where a.matches),
    'needsYouMoney', case when (select see from fs) then coalesce((
       select jsonb_agg(jsonb_build_object('currency', g.currency, 'amount', g.amount, 'unknown', g.unknown, 'knownAmount', g.known, 'unknownCount', g.unknown_n)
                        order by g.currency collate "und-x-icu")
         from (select currency, case when bool_or(needs is null) then null else sum(needs) end as amount, bool_or(needs is null) as unknown,
                      coalesce(sum(needs), 0) as known, count(*) filter (where needs is null) as unknown_n
                 from money_rows where reason is not null group by currency) g), '[]'::jsonb) end,
    'unpaid', jsonb_build_object(
       'count', (select count(*) from money_rows where status = 'Vendor Invoiced'),
       'oldestInvoiceDate', (select min(first_invoice_date) from money_rows where status = 'Vendor Invoiced'),
       'totals', case when (select see from fs) then coalesce((
          select jsonb_agg(jsonb_build_object('currency', g.currency, 'amount', g.amount, 'unknown', g.unknown, 'knownAmount', g.known, 'unknownCount', g.unknown_n)
                           order by g.currency collate "und-x-icu")
            from (select currency, case when bool_or(pay is null) then null else sum(pay) end as amount, bool_or(pay is null) as unknown,
                         coalesce(sum(pay), 0) as known, count(*) filter (where pay is null) as unknown_n
                    from money_rows where status = 'Vendor Invoiced' group by currency) g), '[]'::jsonb) end),
    'ordered', jsonb_build_object(
       'count', (select count(*) from money_rows where status in ('Ordered', 'Received')),
       'totals', case when (select see from fs) then coalesce((
          select jsonb_agg(jsonb_build_object('currency', g.currency, 'amount', g.amount, 'unknown', g.unknown, 'knownAmount', g.known, 'unknownCount', g.unknown_n)
                           order by g.currency collate "und-x-icu")
            from (select currency, case when bool_or(most_real is null) then null else sum(most_real) end as amount, bool_or(most_real is null) as unknown,
                         coalesce(sum(most_real), 0) as known, count(*) filter (where most_real is null) as unknown_n
                    from money_rows where status in ('Ordered', 'Received') group by currency) g), '[]'::jsonb) end),
    'options', jsonb_build_object(
       'projects', coalesce((select jsonb_agg(jsonb_build_object('value', x.project_id, 'name', x.project_name, 'short_name', x.project_short_name))
                               from (select distinct on (a.project_id) a.project_id, a.project_name, a.project_short_name
                                       from a where a.project_id is not null and a.project_visible order by a.project_id) x), '[]'::jsonb),
       'suppliers', coalesce((select jsonb_agg(jsonb_build_object('value', x.vendor_id, 'label', x.vendor_name))
                                from (select distinct on (a.vendor_id) a.vendor_id, a.vendor_name
                                        from a where a.vendor_id is not null and coalesce(a.vendor_name, '') <> '' order by a.vendor_id) x), '[]'::jsonb),
       'raisedBy', coalesce((select jsonb_agg(jsonb_build_object('value', x.requested_by_id, 'label', x.requester_name))
                               from (select distinct on (a.requested_by_id) a.requested_by_id, a.requester_name
                                       from a where a.requested_by_id is not null and coalesce(a.requester_name, '') <> '' order by a.requested_by_id) x), '[]'::jsonb),
       'categories', coalesce((select jsonb_agg(distinct a.budget_category) from a where a.budget_category is not null), '[]'::jsonb),
       'hasUncategorized', exists (select 1 from a where a.budget_category is null)),
    'table', jsonb_build_object(
       'total', (select count(*) from t),
       'scopeCount', (select count(*) from a where a.table_scope),
       'firstCurrency', (select t.currency from t order by
                           case when p_filters->>'tab' = 'needs-you' then date_trunc('milliseconds', t.needs_since) end asc,
                           case when p_filters->>'tab' = 'needs-you' then null else date_trunc('milliseconds', t.created_at) end desc,
                           t.id asc limit 1),
       'anyCategorized', exists (select 1 from t where t.budget_category is not null),
       'stages', (select jsonb_agg(jsonb_build_object(
                    'stage', st.stage,
                    'count', (select count(*) from t where t.stage = st.stage),
                    -- ProcurementBlock "for you": Requested, raised by someone else, and routed to this person (or not routed).
                    'forYou', (select count(*) from t left join routes r on r.procurement_id = t.id
                                where t.stage = st.stage and t.status = 'Requested' and t.requested_by_id is distinct from (select uid from fs)
                                  and (r.route is null or r.route = 'flat'
                                       or ((select role from fs) = 'Admin' and r.route = 'admin')
                                       or exists (select 1 from jsonb_array_elements(coalesce(r.approvers, '[]'::jsonb)) ap
                                                   where ap->>'id' = (select uid from fs)::text))),
                    'totals', case when (select see from fs) then coalesce((
                                select jsonb_agg(jsonb_build_object('currency', g.currency, 'value', g.total) order by g.currency collate "und-x-icu")
                                  from (select coalesce(nullif(t.currency, ''), '—') as currency, sum(t.most_real) as total
                                          from t where t.stage = st.stage and t.most_real is not null group by 1) g), '[]'::jsonb) else '[]'::jsonb end)
                    order by st.ord)
                    from (values ('Request', 1), ('Order', 2), ('Receive', 3), ('Pay', 4)) st(stage, ord)))
  )
$$;

revoke all on function public.procurement_list_rows(jsonb) from public, anon;
revoke all on function public.procurement_list_page(jsonb, text, text, int, int) from public, anon;
revoke all on function public.procurement_list_figures(jsonb) from public, anon;
grant execute on function public.procurement_list_rows(jsonb) to authenticated, service_role;
grant execute on function public.procurement_list_page(jsonb, text, text, int, int) to authenticated, service_role;
grant execute on function public.procurement_list_figures(jsonb) to authenticated, service_role;
