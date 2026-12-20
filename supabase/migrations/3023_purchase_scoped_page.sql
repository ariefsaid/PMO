-- A caller-scoped purchase list page. All sources retain their existing invoker/RLS or masked-view rules.
-- The stable (created_at DESC, id ASC) key preserves the former id-ordered input's stable sort.
-- Rollback: rollback/3023_purchase_scoped_page_down.sql.
create function public.purchase_list_page(p_after_created_at timestamptz default null, p_after_id uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role := public.auth_role();
  v_order boolean := coalesce(public.actor_may_order_purchases(), false);
  v_case boolean := coalesce(public.actor_may_read_purchase_cases(), false);
  v_restricted boolean;
  v_result jsonb;
  v_routes jsonb := '[]'::jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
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
      coalesce((select jsonb_agg(jsonb_build_object('amount', r.amount, 'date', r.date, 'created_at', r.created_at, 'external_ref', r.external_ref))
                from public.purchase_requests_masked r where r.procurement_id = s.id), '[]'::jsonb) as purchase_requests,
      coalesce((select jsonb_agg(jsonb_build_object('amount', o.amount, 'date', o.date, 'created_at', o.created_at, 'external_ref', o.external_ref))
                from public.purchase_orders_masked o where o.procurement_id = s.id), '[]'::jsonb) as purchase_orders,
      coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'currency', i.currency, 'amount', i.amount, 'invoice_date', i.invoice_date,
                       'created_at', i.created_at, 'erp_outstanding_amount', i.erp_outstanding_amount, 'external_ref', i.external_ref,
                       'voided_at', i.voided_at, 'status', i.status))
                from public.procurement_invoices_masked i where i.procurement_id = s.id), '[]'::jsonb) as procurement_invoices,
      coalesce((select jsonb_agg(jsonb_build_object('invoice_id', p.invoice_id, 'currency', p.currency, 'amount', p.amount,
                       'date', p.date, 'created_at', p.created_at, 'status', p.status))
                from public.payments_masked p where p.procurement_id = s.id), '[]'::jsonb) as payments,
      coalesce((select jsonb_agg(jsonb_build_object('doctype', e.erp_doctype, 'grand_total', e.grand_total, 'outstanding_amount', e.outstanding_amount))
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
  ), totals as (
    select currency, status, count(*) as count,
           count(*) filter (where most_real is null) as unknown_count,
           sum(most_real) as known_amount,
           count(*) filter (where unpaid is null) as unpaid_unknown_count,
           sum(unpaid) as unpaid_known_amount
    from figures group by currency, status
  ), page as materialized (
    select * from figures
    where p_after_created_at is null or created_at < p_after_created_at
       or (created_at = p_after_created_at and id > p_after_id)
    order by created_at desc, id asc limit 50
  )
  select jsonb_build_object(
    'may_order', v_order, 'may_read_all_cases', v_case,
    'total', (select count(*) from scoped),
    'totals', (select coalesce(jsonb_agg(to_jsonb(t) order by t.currency, t.status), '[]'::jsonb) from totals t),
    'rows', (select coalesce(jsonb_agg(
      (to_jsonb(p) - 'project_name' - 'project_short_name' - 'project_code' - 'project_manager_id' - 'vendor_name' - 'requester_name'
         - 'n_req' - 'n_order' - 'n_inv' - 'n_pay' - 'n_erp' - 'req_sum' - 'order_sum' - 'invoice_sum' - 'paid_sum'
         - 'erp_outstanding' - 'n_erp_inv' - 'n_erp_pay' - 'n_paid' - 'most_real' - 'unpaid') ||
      jsonb_build_object('project', case when p.project_name is null then null else jsonb_build_object('name', p.project_name,
        'short_name', p.project_short_name, 'code', p.project_code, 'project_manager_id', p.project_manager_id) end,
        'vendor', case when p.vendor_name is null then null else jsonb_build_object('name', p.vendor_name) end,
        'requested_by', case when p.requester_name is null then null else jsonb_build_object('full_name', p.requester_name) end,
        'status_events', coalesce((select jsonb_agg(jsonb_build_object('to_status', e.to_status, 'created_at', e.created_at))
          from public.procurement_status_events e where e.procurement_id = p.id), '[]'::jsonb),
        'receipts', coalesce((select jsonb_agg(jsonb_build_object('receipt_date', r.receipt_date, 'created_at', r.created_at))
          from public.procurement_receipts r where r.procurement_id = p.id), '[]'::jsonb))
      order by p.created_at desc, p.id asc), '[]'::jsonb) from page p)
  ) into v_result;
  -- As on the existing list, an unavailable route hint leaves the row unrouted.
  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_routes
    from public.get_procurement_approval_routes(array(
      select (x->>'id')::uuid from jsonb_array_elements(v_result->'rows') x where x->>'status' = 'Requested'
    )) r;
  exception when others then
    v_routes := '[]'::jsonb;
  end;
  return v_result || jsonb_build_object('approval_routes', v_routes);
end $$;
revoke all on function public.purchase_list_page(timestamptz, uuid) from public, anon;
grant execute on function public.purchase_list_page(timestamptz, uuid) to authenticated;
