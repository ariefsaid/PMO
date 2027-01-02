-- LOCAL ONLY. Run only by scripts/perf/payment-requests-run.sh; never by seed.sql or CI, never against a cloud database.
-- Payment requests of a large organisation, so that their reads can be timed: 20,000 requests over three years with their steps, documents, files,
-- history and readers, the purchases and bills behind them, 1,000 expense claims, and 300 payment lists with up to 200 lines. The switch is on.
-- Invented data only. Run after both large-org seeds, inside the stack's DB lock:
--   psql "$LOCAL_DB_URL" -f scripts/perf/payment-requests-seed.sql
-- Not re-runnable: UNDO is `supabase db reset`.
-- Request 1 is the newest. lf-pr-<n>, lf-pp-<n> (n up to 300) and lf-pl-<n> are the keys that seedVars of load-mix.mjs names.
-- The rows are settled history, so they are written with triggers off, as in large-org-field-seed.sql. The holders of an open step, the facts that a
-- decision was made on and the readers come from the functions of the application.
-- Files have a row and no object in the storage: nothing in the timed run opens a file.
\set ON_ERROR_STOP on
begin;
create function pg_temp.u(p_role text, n int) returns uuid language sql immutable as $$ select md5('lf-user-' || p_role || '-' || n)::uuid $$;
create function pg_temp.org() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
set local session_replication_role = replica;

-- ── the organisation ───────────────────────────────────────────────────────────────────────────────
update public.organizations set payment_requests_enabled = true where id = pg_temp.org();
insert into public.payment_request_settings (org_id, fast_track_enabled, number_prefix, number_width, next_number) values (pg_temp.org(), true, 'LF-PR-', 5, 20001);
insert into public.payment_required_documents (id, org_id, kind, name, tax_document, sort)
select md5('lf-rd-' || k || '-' || s)::uuid, pg_temp.org(), k, (array['Supplier invoice', 'Tax invoice', 'Proof of delivery'])[s], s = 2, s
  from unnest(array['goods', 'service', 'rental']) k cross join generate_series(1, 3) s;
insert into public.companies (id, org_id, name, type, erp_tax_id, default_pph_type, default_pph_rate)
select md5('lf-sup-' || s)::uuid, pg_temp.org(), 'Field supplier ' || s, 'Vendor', '01.' || lpad(s::text, 3, '0'), case when s % 3 = 2 then 'pph23' end, case when s % 3 = 2 then 2 end
  from generate_series(1, 200) s;

-- ── the facts of every request ─────────────────────────────────────────────────────────────────────
-- Each run of 300 requests repeats the same 300 slots. A slot fixes the project, the supplier and the kind, so the four requests of one order agree.
create temp table lp on commit drop as
select row_number() over (order by p.code)::int as i, p.id, p.project_manager_id as pm from public.projects p
 where p.code like 'LG-%' and p.status = 'Ongoing Project' and p.archived_at is null;
create temp table q on commit drop as
select n, md5('lf-pr-' || n)::uuid as id, x.slot, n % 4 = 0 as own,
       case when n % 4 = 0 then n else 1200 * ((n - 1) / 1200) + x.slot + 1 end as buy,                            -- an own purchase, or one order for four requests
       case when (n - 1) / 45 % 2 = 0 then pg_temp.u('site_supervisor', 1 + (n - 1) % 45) else pg_temp.u('project_manager', 1 + n % 30) end as requester,
       lp.id as project, coalesce(lp.pm, pg_temp.u('executive', 1)) as approver,
       md5('lf-sup-' || (1 + x.slot % 200))::uuid as supplier, (array['goods', 'service', 'rental'])[1 + x.slot % 200 % 3] as kind,
       (1000000 + n * 7919 % 5000 * 10000)::numeric as amount, now() - n * interval '79 minutes' as at,
       case when n % 20 = 0 then 'fast_track' when n % 12 = 1 then 'urgent' else 'normal' end as handling,
       case when n <= 1600 then case when n > 45 and n % 25 = 3 and n % 4 <> 0 then 'draft' when n % 25 in (7, 13) then 'returned' else 'waiting' end
            else case n % 25 when 3 then 'rejected' when 7 then 'cancelled' else 'approved' end end as status,
       (array['project', 'checks', 'tax', 'finance'])[1 + n / 3 % 4] as stage,                                      -- where a waiting request stands
       null::numeric as tax, null::numeric as withheld, null::int as list
  from generate_series(1, 20000) n
 cross join lateral (select (n - 1) % 300 as slot) x
  left join lp on lp.i = case when x.slot / 30 < 7 then 1 + x.slot % 30 when x.slot / 30 < 9 then 31 + x.slot end;  -- 7 of 10 on the field projects, 1 of 10 overhead
update q set tax = round(amount * 11 / 111, 2);
update q set withheld = case when kind = 'service' then round((amount - tax) * 0.02, 2) else 0 end;
create unique index on q (n); create index on q (buy); analyze q;

create temp table claim on commit drop as
select c, ('ffffffff' || substr(md5('lf-claim-' || c), 9))::uuid as id,                                             -- sorts last, so the read budget keeps its own claim
       case when c % 2 = 0 then pg_temp.u('site_supervisor', 1 + c % 45) else pg_temp.u('project_manager', 1 + c % 30) end as claimant,
       (select lp.id from lp where lp.i = 1 + c % 30) as project, (100000 + c * 1000)::numeric as amount, now() - c * interval '26 hours' as at, null::int as list
  from generate_series(1, 1000) c;

-- ── which list holds which bill ────────────────────────────────────────────────────────────────────
-- The oldest bills are on the oldest lists. What is left after the last list is open and waits for a list.
-- Counted from the newest: 6 drafts, 6 sent, 6 decided and in payment, 4 recalled. The rest is done. Every fifth list has 200 lines.
create temp table pl on commit drop as
select l, md5('lf-pl-' || l)::uuid as id, s.size, sum(s.size) over (order by l) - s.size as before, now() - (301 - l) * interval '85 hours' as at,
       case when l > 294 then 'draft' when l > 288 then 'sent' when l > 282 then 'ready' when l > 278 then 'recalled' else 'done' end as status
  from generate_series(1, 300) l cross join lateral (select case when l % 5 = 0 then 200 else 5 + l * 7 % 30 end as size) s;
create temp table src on commit drop as
select s.*, row_number() over (order by s.at, s.id) as pos from (
  select 'bill' as source_kind, md5('lf-pb-' || n)::uuid as id, n, at, amount - withheld as amount, approver from q where status = 'approved'
  union all select 'claim', id, c, at, amount, null from claim) s;
create temp table ln on commit drop as
select pl.l, pl.id as list_id, pl.status, pl.at as list_at, src.source_kind, src.id as source_id, src.n, src.amount, (src.pos - pl.before)::int as position,
       md5('lf-pll-' || pl.l || '-' || (src.pos - pl.before))::uuid as id,
       case when pl.status not in ('ready', 'done') then null when pl.l > 240 and (src.pos - pl.before) % 10 = 0 then 'not_now' else 'pay' end as decision,
       false as paid
  from pl join src on src.pos > pl.before and src.pos <= pl.before + pl.size;
update ln set paid = decision = 'pay' and (status = 'done' or position % 2 = 1) where decision is not null;
create index on ln (source_id); analyze ln;
update q set list = ln.l from ln where ln.paid and ln.source_kind = 'bill' and ln.n = q.n;
update claim set list = ln.l from ln where ln.paid and ln.source_kind = 'claim' and ln.n = claim.c;

-- ── purchases, their items and receipts, bills, payments, claims ───────────────────────────────────
insert into public.procurements (id, org_id, code, pr_number, title, project_id, requested_by_id, vendor_id, status, total_value, approved_total_value, approved_by_id,
                                 currency, budget_category, created_at, updated_at, vendor_invoiced_at)
select md5('lf-pp-' || b.buy)::uuid, pg_temp.org(), 'LF-PP-' || b.buy, 'LF-PP-' || b.buy, 'Field purchase ' || b.buy, b.project, b.requester, b.supplier, b.status::public.procurement_status,
       b.total, case when b.status not in ('Requested', 'Rejected') then b.total end, case when b.status not in ('Requested', 'Rejected') then b.approver end,
       'IDR', 'Materials', b.at, b.at, case when b.status in ('Vendor Invoiced', 'Paid') then b.at end
  from (select q.buy, (array_agg(q.project))[1] as project, (array_agg(q.requester order by q.n))[1] as requester, (array_agg(q.supplier))[1] as supplier,
               (array_agg(q.approver))[1] as approver, sum(q.amount) as total, min(q.at) as at,
               case when bool_or(q.own and (q.status in ('waiting', 'returned') and q.handling = 'fast_track' or q.status = 'waiting' and q.stage = 'project')) then 'Requested'
                    when bool_or(q.own and q.status in ('waiting', 'returned')) then 'Approved'
                    when bool_or(q.own and q.status = 'rejected') then 'Rejected' when bool_or(q.own and q.status = 'cancelled') then 'Cancelled'
                    when bool_or(q.status in ('draft', 'waiting', 'returned') or q.status = 'approved' and q.list is null) then case when bool_or(q.status = 'approved') then 'Vendor Invoiced' else 'Ordered' end
                    else 'Paid' end as status
          from q group by q.buy) b;
insert into public.procurement_items (id, org_id, procurement_id, name, quantity, rate)
select md5(p.id::text || i)::uuid, p.org_id, p.id, 'Field material ' || i, 10, round(p.total_value / 30, 2) from public.procurements p cross join generate_series(1, 3) i where p.code like 'LF-PP-%';
insert into public.procurement_receipts (id, org_id, procurement_id, gr_number, receipt_date, status, created_at)
select md5(p.id::text || 'gr')::uuid, p.org_id, p.id, 'GR-' || p.code, p.created_at::date, 'Complete', p.created_at from public.procurements p
 where p.code like 'LF-PP-%' and p.status in ('Ordered', 'Vendor Invoiced', 'Paid');
insert into public.procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by)
select r.id, i.id, r.org_id, i.quantity, pg_temp.u('storekeeper', 1) from public.procurement_receipts r join public.procurement_items i on i.procurement_id = r.procurement_id where r.gr_number like 'GR-LF-PP-%';
insert into public.procurement_invoices (id, org_id, procurement_id, vi_number, reference_number, invoice_date, status, amount, currency, tax_treatment, tax_amount, withheld_amount, withheld_pph_type,
                                         payment_request_id, created_at)
select md5('lf-pb-' || n)::uuid, pg_temp.org(), md5('lf-pp-' || buy)::uuid, 'LF-VI-' || n, 'LF-INV-' || n, at::date - 5, case when list is null then 'Received' else 'Paid' end::public.procurement_invoice_status,
       amount, 'IDR', 'inclusive', tax, withheld, case when withheld > 0 then 'pph23' end, id, at + interval '4 days'
  from q where status = 'approved';
insert into public.payments (id, org_id, procurement_id, invoice_id, pay_number, reference_number, status, date, amount, currency, created_at, recorded_by_id)
select md5('lf-py-' || q.n)::uuid, pg_temp.org(), md5('lf-pp-' || q.buy)::uuid, md5('lf-pb-' || q.n)::uuid, 'LF-PAY-' || q.n, 'TRF-' || q.n, 'Paid', (pl.at + interval '3 days')::date,
       q.amount - q.withheld, 'IDR', pl.at + interval '3 days', pg_temp.u('finance_officer', 1 + pl.l % 20)
  from q join pl on pl.l = q.list;
insert into public.expense_claims (id, org_id, claim_number, claimant_id, project_id, budget_category, title, currency, amount, status, submitted_at, approved_by_id, approved_at, paid_by_id, paid_at, paid_on,
                                   created_at, updated_at)
select c.id, pg_temp.org(), 'LF-CL-' || c.c, c.claimant, c.project, 'Special expenses', 'Field claim ' || c.c, 'IDR', c.amount, case when c.list is null then 'Approved' else 'Paid' end::public.expense_claim_status,
       c.at, pg_temp.u('executive', 1), c.at + interval '1 day', case when c.list is not null then pg_temp.u('finance_officer', 1) end, pl.at + interval '3 days', (pl.at + interval '3 days')::date, c.at, c.at
  from claim c left join pl on pl.l = c.list;

-- ── requests, documents, files ─────────────────────────────────────────────────────────────────────
insert into public.payment_requests (id, org_id, number, status, requester_id, project_id, procurement_id, purchase_made_by_request, supplier_id, doc_kind, invoice_number, invoice_date, amount,
      tax_treatment, tax_amount, currency, budget_category, description, wanted_payment_date, handling, handling_reason, round, bill_id, bill_state, fast_track_checker_id, finance_approver_id,
      tax_confirmed_at, sent_at, created_at, updated_at)
select id, pg_temp.org(), case when status <> 'draft' then 'LF-PR-' || lpad(n::text, 5, '0') end, status, requester, project, md5('lf-pp-' || buy)::uuid, own, supplier, kind, 'LF-INV-' || n, at::date - 5, amount,
       'inclusive', tax, 'IDR', 'Materials', 'Payment for field purchase ' || buy || ', part ' || n, at::date + 14, handling, case when handling <> 'normal' then 'The supplier waits for this payment' end,
       case when status = 'draft' then 0 when n % 9 = 0 then 2 else 1 end, case when status = 'approved' then md5('lf-pb-' || n)::uuid end, case when status = 'approved' then 'done' end,
       case when status = 'approved' and handling = 'fast_track' then pg_temp.u('finance_officer', 1 + n % 20) end, case when status = 'approved' and handling <> 'fast_track' then pg_temp.u('finance_officer', 1 + (n + 2) % 20) end,
       case when list is not null and handling = 'fast_track' then at + interval '5 days' end, case when status <> 'draft' then at end, at - interval '2 hours', at
  from q;
insert into public.payment_request_documents (id, org_id, request_id, required_document_id, name, tax_document, sort)
select md5(q.id::text || d.sort)::uuid, d.org_id, q.id, d.id, d.name, d.tax_document, d.sort from q join public.payment_required_documents d on d.org_id = pg_temp.org() and d.kind = q.kind and d.id = md5('lf-rd-' || q.kind || '-' || d.sort)::uuid;
-- One file for each document. Each tenth request replaced its tax invoice once: both files stay.
insert into public.payment_request_files (id, org_id, request_id, path, name, size, mime, uploaded_by, uploaded_at, replaces_file_id)
select f.id, pg_temp.org(), q.id, pg_temp.org() || '/' || q.id || '/' || f.id || '/document-' || s || '.pdf', 'document-' || s || '.pdf', 250000 + n, 'application/pdf', q.requester,
       q.at - interval '1 hour' + s * interval '1 minute', case when s = 4 then md5(q.id::text || 'f2')::uuid end
  from q cross join generate_series(1, 4) s cross join lateral (select md5(q.id::text || 'f' || s)::uuid as id) f where s < 4 or n % 10 = 0;
insert into public.payment_request_document_files (id, org_id, document_id, file_id, linked_at, unlinked_at)
select md5(q.id::text || 'l' || s)::uuid, pg_temp.org(), md5(q.id::text || case s when 4 then 2 else s end)::uuid, md5(q.id::text || 'f' || s)::uuid, q.at - interval '1 hour' + s * interval '1 minute',
       case when s = 2 and n % 10 = 0 then q.at - interval '56 minutes' end
  from q cross join generate_series(1, 4) s where s < 4 or n % 10 = 0;
insert into public.payment_request_match_lines (org_id, request_id, item_id, quantity, rate, recorded_by, recorded_at)
select i.org_id, q.id, i.id, case when q.own then 10 else 2.5 end, i.rate, pg_temp.u('finance_officer', 1 + q.n % 20), q.at + interval '2 days'
  from q join public.procurement_items i on i.procurement_id = md5('lf-pp-' || q.buy)::uuid
 where q.kind = 'goods' and q.handling <> 'fast_track' and (q.status = 'approved' or q.status = 'waiting' and q.stage in ('tax', 'finance'));

-- ── steps ──────────────────────────────────────────────────────────────────────────────────────────
-- Every ninth request came back once at the document check, so it has two rounds. A project decision of round 1 stays good in round 2.
create temp table st on commit drop as
select q.n, q.id as request_id, x.step, x.round, x.status, x.decider, q.at + x.days * interval '1 day' as opened
  from q cross join lateral (
    select 'fast_track' as step, 1 as round, case q.status when 'waiting' then 'waiting' when 'approved' then 'done' when 'returned' then 'returned' else 'cancelled' end as status,
           pg_temp.u('finance_officer', 1 + n % 20) as decider, 0.0 as days where q.handling = 'fast_track'
    union all
    select 'project', 1, case when q.status in ('rejected', 'cancelled') then 'cancelled' when q.status = 'waiting' and q.stage = 'project' then 'waiting' else 'done' end, q.approver, 0 where q.handling <> 'fast_track'
    union all
    select s.step, r.round, case when r.round = 1 and n % 9 = 0 or q.status = 'returned' then case s.step when 'documents' then 'returned' else 'cancelled' end
                                 when q.status = 'waiting' and (q.stage = 'checks' or q.stage = 'tax' and s.step = 'tax') then 'waiting' else 'done' end, pg_temp.u('finance_officer', 1 + (n + s.i) % 20), r.round
      from (values ('documents', 0), ('tax', 1)) s(step, i) cross join generate_series(1, case when n % 9 = 0 then 2 else 1 end) r(round)
     where q.handling <> 'fast_track' and q.status not in ('rejected', 'cancelled') and not (q.status = 'waiting' and q.stage = 'project')
    union all
    select 'finance', case when n % 9 = 0 then 2 else 1 end, case when q.status = 'approved' then 'done' else 'waiting' end, pg_temp.u('finance_officer', 1 + (n + 2) % 20), 3
     where q.handling <> 'fast_track' and (q.status = 'approved' or q.status = 'waiting' and q.stage = 'finance')) x
 where q.status <> 'draft';
insert into public.payment_request_steps (id, org_id, request_id, round, step, status, holder_ids, opened_at, decided_by, decided_at, comment, tax_type, tax_amount)
with t as materialized (select public.payment_request_step_team(pg_temp.org(), 'finance') as ids)
select md5(st.request_id::text || st.step || st.round)::uuid, pg_temp.org(), st.request_id, st.round, st.step, st.status,
       case when st.status = 'waiting' then '{}' when st.step = 'project' then array[st.decider] else t.ids end, st.opened,
       case when st.status in ('done', 'returned') then st.decider end, case when st.status in ('done', 'returned') then st.opened + interval '5 hours' end,
       case when st.status = 'returned' then 'The delivery note is missing' end,
       case when st.status = 'done' and st.step in ('tax', 'fast_track') and q.withheld > 0 then 'pph23' end, case when st.status = 'done' and st.step in ('tax', 'fast_track') and q.withheld > 0 then q.withheld end
  from st join q on q.n = st.n cross join t;
analyze public.payment_requests; analyze public.payment_request_steps; analyze public.payment_request_documents; analyze public.payment_request_document_files;
analyze public.payment_request_match_lines; analyze public.procurements;
-- The functions below run once for each request, and their plans are made while the tables are small. Without this each call reads a whole table.
set local enable_seqscan = off;
update public.payment_request_steps s set holder_ids = public.payment_request_step_holders(s.request_id, s.step) where s.org_id = pg_temp.org() and s.status = 'waiting';
-- Only an open or a returned request asks again whether the facts of a decision changed.
update public.payment_request_steps s set facts_hash = public.payment_request_step_facts(s.request_id, s.step)
  from q where q.id = s.request_id and q.n <= 1600 and s.status = 'done';

-- ── history and readers ────────────────────────────────────────────────────────────────────────────
insert into public.payment_request_events (org_id, request_id, kind, actor_id, at, comment, data)
select pg_temp.org(), q.id, e.kind, e.actor, e.at, e.comment, e.data from q cross join lateral (
  select 'created' as kind, q.requester as actor, q.at - interval '2 hours' as at, null::text as comment, '{}'::jsonb as data
  union all select case when s = 4 then 'file_replaced' else 'file_added' end, q.requester, q.at - interval '1 hour' + s * interval '1 minute', null,
      jsonb_build_object('file_id', md5(q.id::text || 'f' || s)::uuid, 'name', 'document-' || s || '.pdf') from generate_series(1, 4) s where s < 4 or q.n % 10 = 0
  union all select 'sent', q.requester, q.at, null, jsonb_build_object('round', 1, 'handling', q.handling) where q.status <> 'draft'
  union all select 'sent_again', q.requester, q.at + interval '30 hours', null, jsonb_build_object('round', 2, 'handling', q.handling) where q.status <> 'draft' and q.n % 9 = 0
  union all select q.status, q.requester, q.at + interval '1 day', null, jsonb_build_object('reason', 'purchase_' || q.status) where q.status in ('rejected', 'cancelled')
  union all select k.kind, pg_temp.u('finance_officer', 1 + (q.n + 2) % 20), q.at + interval '4 days', null, jsonb_build_object('bill_id', md5('lf-pb-' || q.n)::uuid)
      from unnest(array['bill_created', 'approved']) k(kind) where q.status = 'approved') e;
insert into public.payment_request_events (org_id, request_id, kind, actor_id, at, comment, data)
select s.org_id, s.request_id, case s.status when 'returned' then 'step_returned' else 'step_approved' end, s.decided_by, s.decided_at, s.comment,
       jsonb_strip_nulls(jsonb_build_object('step', s.step, 'round', s.round, 'tax_type', s.tax_type, 'withheld_amount', s.tax_amount))
  from public.payment_request_steps s where s.org_id = pg_temp.org() and s.status in ('done', 'returned');
insert into public.payment_request_events (org_id, request_id, kind, actor_id, at, data)
select y.org_id, i.payment_request_id, 'paid', y.recorded_by_id, y.created_at, jsonb_build_object('payment_id', y.id, 'amount', y.amount)
  from public.payments y join public.procurement_invoices i on i.id = y.invoice_id where y.pay_number like 'LF-PAY-%';
select count(*) as readers_written from (select public.payment_request_refresh_readers(q.id) from q offset 0) x;

set local enable_seqscan = on;

-- ── payment lists ──────────────────────────────────────────────────────────────────────────────────
insert into public.payment_lists (id, org_id, title, planned_date, status, created_by, decider_id, sender_id, sent_at, decided_at, created_at, updated_at)
select id, pg_temp.org(), 'Payment list ' || l, (at + interval '3 days')::date, status, pg_temp.u('finance_officer', 1 + (l + 1) % 20), case when status <> 'draft' then pg_temp.u('executive', 1 + l % 10) end,
       case when status <> 'draft' then pg_temp.u('finance_officer', 1 + (l + 1) % 20) end, case when status not in ('draft', 'recalled') then at + interval '1 day' end,
       case when status in ('ready', 'done') then at + interval '2 days' end, at, at
  from pl;
insert into public.payment_list_lines (id, org_id, list_id, source_kind, source_id, position, planned_date, decision, comment, active, paid_at, payment_id, reference, created_at)
select id, pg_temp.org(), list_id, source_kind, source_id, position, (list_at + interval '3 days')::date, decision, case when decision = 'not_now' then 'Pay this one next month' end,
       status in ('draft', 'recalled', 'sent') or status = 'ready' and decision = 'pay' and not paid, case when paid then list_at + interval '3 days' end,
       case when paid and source_kind = 'bill' then md5('lf-py-' || n)::uuid end, case when paid then 'TRF-' || n end, list_at
  from ln;
insert into public.payment_list_events (org_id, list_id, line_id, kind, actor_id, at, data)
select pg_temp.org(), e.* from (
  select pl.id, null::uuid, k.kind, case when k.kind in ('decided') then pg_temp.u('executive', 1 + l % 10) else pg_temp.u('finance_officer', 1 + (l + 1) % 20) end, pl.at + k.days * interval '1 day', '{}'::jsonb
    from pl cross join (values ('created', 0), ('sent', 1), ('decided', 2), ('done', 4)) k(kind, days)
   where k.kind = 'created' or k.kind = 'sent' and pl.status in ('sent', 'ready', 'done') or k.kind = 'decided' and pl.status in ('ready', 'done') or k.kind = 'done' and pl.status = 'done'
  union all select list_id, id, 'line_added', pg_temp.u('finance_officer', 1 + (l + 1) % 20), list_at + position * interval '1 second', '{}' from ln
  union all select list_id, id, 'line_decided', pg_temp.u('executive', 1 + l % 10), list_at + interval '1 day' + position * interval '20 seconds', jsonb_build_object('decision', decision, 'amount', amount) from ln where decision is not null
  union all select list_id, id, 'line_paid', pg_temp.u('finance_officer', 1 + l % 20), list_at + interval '3 days' + position * interval '1 second',
                   jsonb_build_object('amount', amount, 'date', (list_at + interval '3 days')::date, 'reference', 'TRF-' || n) from ln where paid) e;

do $check$
begin
  if (select count(*) from public.payment_requests where number like 'LF-PR-%' or status = 'draft') <> 20000 then raise exception 'the seed wrote another number of payment requests than 20000'; end if;
  if (select count(*) from public.payment_lists l where exists (select 1 from public.payment_list_lines x where x.list_id = l.id)) <> 300 then raise exception 'the seed wrote another number of filled payment lists than 300'; end if;
  if (select max(n) from (select count(*) as n from public.payment_list_lines group by list_id) x) <> 200 then raise exception 'the longest payment list has another number of lines than 200'; end if;
  if exists (select 1 from public.payment_request_steps where status = 'waiting' and holder_ids = '{}') then raise exception 'a waiting step has no holder'; end if;
  if public.payment_request_off_reason(pg_temp.org()) is not null then raise exception 'payment requests are not on'; end if;
end $check$;
commit;
vacuum analyze public.payment_requests, public.payment_request_steps, public.payment_request_documents, public.payment_request_document_files, public.payment_request_files, public.payment_request_events,
  public.payment_request_readers, public.payment_request_match_lines, public.payment_lists, public.payment_list_lines, public.payment_list_events, public.procurements, public.procurement_items,
  public.procurement_receipts, public.procurement_receipt_lines, public.procurement_invoices, public.payments, public.expense_claims, public.companies;
