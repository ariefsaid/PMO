-- A caller-scoped purchase list page. All sources retain their existing invoker/RLS or masked-view rules.
-- The stable (created_at DESC, id ASC) key preserves the former id-ordered input's stable sort.
-- Rollback: rollback/3023_purchase_scoped_page_down.sql.
create function public.purchase_list_page(p_after_created_at timestamptz default null, p_after_id uuid default null, p_filters jsonb default '{}'::jsonb)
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
                       'voided_at', i.voided_at, 'status', i.status) order by jsonb_build_object('id', i.id, 'currency', i.currency, 'amount', i.amount, 'invoice_date', i.invoice_date,
                       'created_at', i.created_at, 'erp_outstanding_amount', i.erp_outstanding_amount, 'external_ref', i.external_ref,
                       'voided_at', i.voided_at, 'status', i.status))
                from public.procurement_invoices_masked i where i.procurement_id = s.id), '[]'::jsonb) as procurement_invoices,
      coalesce((select jsonb_agg(jsonb_build_object('invoice_id', p.invoice_id, 'currency', p.currency, 'amount', p.amount,
                       'date', p.date, 'created_at', p.created_at, 'status', p.status) order by jsonb_build_object('invoice_id', p.invoice_id, 'currency', p.currency, 'amount', p.amount,
                       'date', p.date, 'created_at', p.created_at, 'status', p.status))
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
           when n_inv = 0 and n_erp_inv > 0 then erp_outstanding
           when invoice_sum is null or ((n_paid + n_erp_pay > 0) and paid_sum is null) then null
           else greatest(invoice_sum - coalesce(paid_sum, 0), 0) end as unpaid
    from sums s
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
           count(*) filter (where (case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end) is null) as pay_unknown_count,
           sum(case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end) as pay_known_amount,
           count(*) filter (where (case when needs_reason = 'pay' then unpaid else most_real end) is null) as needs_unknown_count,
           sum(case when needs_reason = 'pay' then unpaid else most_real end) as needs_known_amount
    from activity group by currency, status
    union all
    select 'needs_you', currency, status, count(*), count(*) filter (where most_real is null), sum(most_real),
           count(*) filter (where unpaid is null), sum(unpaid),
           count(*) filter (where (case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end) is null),
           sum(case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end),
           count(*) filter (where (case when needs_reason = 'pay' then unpaid else most_real end) is null),
           sum(case when needs_reason = 'pay' then unpaid else most_real end)
    from activity where needs_reason is not null group by currency, status
    union all
    select 'filtered', currency, status, count(*), count(*) filter (where most_real is null), sum(most_real),
           count(*) filter (where unpaid is null), sum(unpaid),
           count(*) filter (where (case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end) is null),
           sum(case when status = 'Paid' then 0 when status = 'Vendor Invoiced' then unpaid else most_real end),
           count(*) filter (where (case when needs_reason = 'pay' then unpaid else most_real end) is null),
           sum(case when needs_reason = 'pay' then unpaid else most_real end)
    from filtered group by currency, status
  ), enriched as materialized (
    select p.created_at, p.id, p.status,
      (to_jsonb(p) - 'project_name' - 'project_short_name' - 'project_code' - 'project_manager_id' - 'vendor_name' - 'requester_name'
         - 'n_req' - 'n_order' - 'n_inv' - 'n_pay' - 'n_erp' - 'req_sum' - 'order_sum' - 'invoice_sum' - 'paid_sum'
         - 'erp_outstanding' - 'n_erp_inv' - 'n_erp_pay' - 'n_paid' - 'most_real' - 'unpaid') ||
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
    limit case when p_after_id is not null and p_filters->'remainder' = 'true'::jsonb then null else 50 end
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
revoke all on function public.purchase_list_page(timestamptz, uuid, jsonb) from public, anon;
grant execute on function public.purchase_list_page(timestamptz, uuid, jsonb) to authenticated;

-- The rollback may remove this exact body only. Replacements retain the old guard but get a different fingerprint.
create function public.assert_purchase_list_page_3023() returns void
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_ok boolean;
begin
  select md5(p.prosrc) = 'd4e019ab2e58b6919883c8e83db60006' and not p.prosecdef and p.provolatile = 's'
         and not p.proretset and not p.proisstrict and p.pronargdefaults = 3
         and p.proconfig = array['search_path=public, pg_temp']::text[]
         and l.lanname = 'plpgsql' and p.prorettype = 'jsonb'::regtype
    into v_ok from pg_proc p join pg_language l on l.oid = p.prolang
    where p.oid = to_regprocedure('public.purchase_list_page(timestamp with time zone,uuid,jsonb)');
  if v_ok is distinct from true then
    raise exception '3023 rollback: purchase_list_page is absent or has changed';
  end if;
end $$;
revoke all on function public.assert_purchase_list_page_3023() from public, anon, authenticated;
