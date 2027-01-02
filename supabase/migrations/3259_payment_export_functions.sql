-- Accounting export and counts, fourth story.
-- payment_export_rows gives one row for each request, bill and payment of a period. The day is the day of the organisation: the send of a request (the day
-- that an imported record was requested), the date of a bill and the date of a payment. A date that is empty is the day of entry. A request that was never
-- sent, a closed bill and a payment that is not Paid are not in the export.
-- route is request for a record that came through a payment request, direct for a bill or payment without one, and imported for a record of the history.
-- A payment without a bill has the route of its purchase. A page has 1000 rows and the cursor of the last row reaches the next ones.
-- payment_request_kr_counts counts the payments of one month that came through a request and the direct ones. A request of the history is not counted.
-- drops: payment_export_rows(date,date,jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_kr_counts(date) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3259_payment_export_functions.test.sql. Rollback: rollback/3259_payment_export_functions_down.sql.

create or replace function public.payment_export_rows(p_from date, p_to date, p_cursor jsonb default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_date date := (p_cursor ->> 'date')::date; v_kind integer := (p_cursor ->> 'kind')::integer; v_id uuid := (p_cursor ->> 'id')::uuid;
        v_zone text; v_rows jsonb; v_next jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if coalesce((select public.auth_role())::text, '') not in ('Finance', 'Admin') then                                                 -- mut:ex_role
    raise exception 'only Finance or an Admin exports payments' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'a period has a first day and a last day' using errcode = '22023'; end if;
  select coalesce(o.default_timezone, 'UTC') into v_zone from public.organizations o where o.id = v_org;
  with found as (
    select 1 as kind, q.id, (coalesce(q.sent_at, q.created_at) at time zone v_zone)::date as d from public.payment_requests q
     where q.org_id = v_org and (q.sent_at is not null or q.status = 'imported')                                                      -- mut:ex_request
    union all
    select 2, i.id, coalesce(i.invoice_date, (i.created_at at time zone v_zone)::date) from public.procurement_invoices i
      join public.procurements p on p.id = i.procurement_id
     where p.org_id = v_org and i.erp_cancelled_at is null and coalesce(i.erp_docstatus, 1) <> 2                                      -- mut:ex_bill
    union all
    select 3, y.id, coalesce(y.date, (y.created_at at time zone v_zone)::date) from public.payments y
     where y.org_id = v_org and y.status = 'Paid' and y.erp_cancelled_at is null and coalesce(y.erp_docstatus, 1) <> 2),              -- mut:ex_payment
  page as materialized (
    select f.* from found f where f.d between p_from and p_to                                                                         -- mut:ex_period
       and (v_id is null or (f.d, f.kind, f.id) > (v_date, v_kind, v_id)) order by f.d, f.kind, f.id limit 1001),                     -- mut:ex_page
  shown as materialized (select g.*, row_number() over (order by g.d, g.kind, g.id) as n from page g order by g.d, g.kind, g.id limit 1000),
  fact as (
    select s.n, 'request' as entity, s.id, s.d, case when q.status = 'imported' then 'imported' else 'request' end as route, q.number as request_number,            -- mut:ex_imported
           q.number, q.invoice_number, q.invoice_date, q.status, q.procurement_id, q.supplier_id, coalesce(c.name, q.new_supplier_name, q.imported_supplier_name) as supplier_name,
           q.project_id, q.budget_category, q.amount, q.tax_treatment, q.tax_amount, null::numeric as withheld_amount, q.currency, null::text as payment_reference,
           array(select f.name from public.payment_request_files f where f.request_id = q.id
                    and not exists (select 1 from public.payment_request_files r where r.replaces_file_id = f.id) order by f.uploaded_at, f.id) as files
      from shown s join public.payment_requests q on q.id = s.id left join public.companies c on c.id = q.supplier_id where s.kind = 1
    union all
    select s.n, 'bill', s.id, s.d, case when i.payment_request_id is not null then 'request' else 'direct' end, q.number,             -- mut:ex_direct
           i.vi_number, i.reference_number, i.invoice_date, i.status::text, i.procurement_id, p.vendor_id, c.name, p.project_id, p.budget_category,
           i.amount, i.tax_treatment, i.tax_amount, i.withheld_amount, i.currency, null,
           array(select coalesce(f.title, f.ms_item_name, regexp_replace(f.file_path, '^.*/', '')) from public.procurement_invoice_files f where f.invoice_id = i.id and f.archived_at is null order by f.created_at, f.id)
      from shown s join public.procurement_invoices i on i.id = s.id join public.procurements p on p.id = i.procurement_id
      left join public.companies c on c.id = p.vendor_id left join public.payment_requests q on q.id = i.payment_request_id where s.kind = 2
    union all
    select s.n, 'payment', s.id, s.d, case when q.id is not null then 'request' else 'direct' end, q.number,
           y.pay_number, i.reference_number, i.invoice_date, y.status, y.procurement_id, p.vendor_id, c.name, p.project_id, p.budget_category,
           y.amount, null, null, null, y.currency, y.reference_number,
           array(select coalesce(f.title, f.ms_item_name, regexp_replace(f.file_path, '^.*/', '')) from public.payment_files f where f.payment_id = y.id and f.archived_at is null order by f.created_at, f.id)
      from shown s join public.payments y on y.id = s.id join public.procurements p on p.id = y.procurement_id
      left join public.procurement_invoices i on i.id = y.invoice_id left join public.companies c on c.id = p.vendor_id
      left join lateral (select r.id, r.number from public.payment_requests r join public.procurement_invoices b on b.payment_request_id = r.id
                          where b.procurement_id = y.procurement_id and (b.id = y.invoice_id or y.invoice_id is null) and b.erp_cancelled_at is null            -- mut:ex_no_bill
                          order by b.invoice_date nulls last, b.id limit 1) q on true
     where s.kind = 3)
  select coalesce(jsonb_agg(jsonb_build_object('entity', f.entity, 'id', f.id, 'date', f.d, 'route', f.route, 'request_number', f.request_number, 'number', f.number,
           'invoice_number', f.invoice_number, 'invoice_date', f.invoice_date, 'status', f.status, 'purchase_code', p.code, 'supplier_name', f.supplier_name,
           'supplier_tax_number', (select t.tax_number from public.company_tax_numbers t where t.company_id = f.supplier_id and t.org_id = v_org limit 1),
           'project_code', j.code, 'project_name', j.name, 'category', f.budget_category, 'amount', f.amount, 'tax_treatment', f.tax_treatment, 'tax_amount', f.tax_amount,
           'withheld_amount', f.withheld_amount, 'currency', f.currency, 'payment_reference', f.payment_reference, 'accounting_reference', a.reference,
           'file_names', to_jsonb(f.files)) order by f.n), '[]'::jsonb),
         case when (select count(*) from page) > 1000 then (select jsonb_build_object('date', z.d, 'kind', z.kind, 'id', z.id) from shown z where z.n = 1000) end
    into v_rows, v_next
    from fact f
    left join public.procurements p on p.id = f.procurement_id
    left join public.projects j on j.id = f.project_id
    left join public.accounting_references a on a.org_id = v_org and a.entity_type = f.entity and a.entity_id = f.id;
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next);
end $$;

create or replace function public.payment_request_kr_counts(p_month date) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_from date := date_trunc('month', p_month)::date; v_zone text; v_answer jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if coalesce((select public.auth_role())::text, '') not in ('Finance', 'Executive', 'Admin') then                                    -- mut:kr_role
    raise exception 'only Finance, an Executive or an Admin reads the counts' using errcode = '42501';
  end if;
  if p_month is null then raise exception 'choose a month' using errcode = '22023'; end if;
  select coalesce(o.default_timezone, 'UTC') into v_zone from public.organizations o where o.id = v_org;
  with paid as materialized (
    select y.id, y.procurement_id, y.amount, y.currency, y.recorded_by_id, coalesce(y.date, (y.created_at at time zone v_zone)::date) as d, q.id as request_id, q.origin
      from public.payments y
      left join lateral (select r.id, r.origin from public.payment_requests r join public.procurement_invoices b on b.payment_request_id = r.id
                          where b.procurement_id = y.procurement_id and (b.id = y.invoice_id or y.invoice_id is null) and b.erp_cancelled_at is null    -- mut:kr_bill
                          order by b.invoice_date nulls last, b.id limit 1) q on true
     where y.org_id = v_org and y.status = 'Paid' and y.erp_cancelled_at is null and coalesce(y.erp_docstatus, 1) <> 2                -- mut:kr_paid
       and coalesce(y.date, (y.created_at at time zone v_zone)::date) >= v_from
       and coalesce(y.date, (y.created_at at time zone v_zone)::date) < (v_from + interval '1 month')::date),                         -- mut:kr_month
  direct as materialized (select p.* from paid p where p.request_id is null order by p.d, p.id)
  select jsonb_build_object('month', v_from,
    'from_request', (select count(*) from paid p where p.origin = 'native'),                                                          -- mut:kr_origin
    'direct', (select count(*) from direct),
    'direct_payments', coalesce((select jsonb_agg(jsonb_build_object('payment_id', x.id, 'procurement_id', x.procurement_id, 'recorded_by', f.full_name,
                                   'job_role', coalesce(f.built_in_role, f.role::text), 'paid_on', x.d, 'amount', x.amount, 'currency', x.currency) order by x.d, x.id)
                                   from (select * from direct limit 1000) x left join public.profiles f on f.id = x.recorded_by_id), '[]'::jsonb),
    'paid_without_document', (select count(distinct p.request_id) from paid p
                               where p.origin = 'native' and exists (
                                 select 1 from public.payment_request_documents m where m.request_id = p.request_id and not exists (
                                   select 1 from public.payment_request_document_files l where l.document_id = m.id and l.unlinked_at is null))))       -- mut:kr_document
    into v_answer;
  return v_answer;
end $$;
