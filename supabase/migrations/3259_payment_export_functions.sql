-- Accounting export and counts, fourth story.
-- payment_export_rows gives one row for each request, bill and payment of a period. The day is the day of the organisation: the send of a request (the day
-- that an imported record was requested), the date of a bill and the date of a payment. A date that is empty is the day of entry. A request that was never
-- sent, a closed bill and a payment that is not Paid are not in the export.
-- route is request for a record that came through a payment request, direct for a bill or payment without one, and imported for a record of the history.
-- A payment without a bill has the route of its purchase. A page has 1000 rows and the cursor {date, entity, id} of the last row reaches the next ones.
-- supplier_tax_number is the number that a person entered for the supplier, or the one of the connected system. budget_category is the category of the request, or
-- of the purchase for a bill and a payment. file_names lists the live files of the record itself: the newest version of each file of a request, and the files of
-- a bill and of a payment.
-- description is the text of the request, or the title of the purchase for a bill and a payment. requester_name is the person who asked for it.
-- payment_request_kr_counts counts the payments of one month that came through a request and the direct ones. A request of the history is not counted.
-- drops: payment_export_rows(date,date,jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_kr_counts(date) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3259_payment_export_functions.test.sql. Rollback: rollback/3259_payment_export_functions_down.sql.

create or replace function public.payment_export_rows(p_from date, p_to date, p_cursor jsonb default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_date date := (p_cursor ->> 'date')::date; v_kind integer := array_position(array['request', 'bill', 'payment'], p_cursor ->> 'entity'); v_id uuid := (p_cursor ->> 'id')::uuid;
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
           q.number, q.invoice_number, q.status, q.procurement_id, coalesce(c.name, q.new_supplier_name, q.imported_supplier_name) as supplier_name, c.id as supplier_id, q.budget_category,
           q.project_id, q.description, q.amount, q.tax_amount, null::numeric as withheld_amount, q.currency, q.payment_channel_id, q.requester_id,
           q.imported_requester_name, null::uuid as recorded_by
      from shown s join public.payment_requests q on q.id = s.id left join public.companies c on c.id = q.supplier_id where s.kind = 1
    union all
    select s.n, 'bill', s.id, s.d, case when i.payment_request_id is not null then 'request' else 'direct' end, q.number,             -- mut:ex_direct
           i.vi_number, i.reference_number, i.status::text, i.procurement_id, c.name, c.id, p.budget_category, p.project_id, p.title,
           i.amount, i.tax_amount, i.withheld_amount, i.currency, p.payment_channel_id, coalesce(q.requester_id, p.requested_by_id), q.imported_requester_name, null
      from shown s join public.procurement_invoices i on i.id = s.id join public.procurements p on p.id = i.procurement_id
      left join public.companies c on c.id = p.vendor_id left join public.payment_requests q on q.id = i.payment_request_id where s.kind = 2
    union all
    select s.n, 'payment', s.id, s.d, case when q.id is not null then 'request' else 'direct' end, q.number,
           y.pay_number, i.reference_number, y.status, y.procurement_id, c.name, c.id, p.budget_category, p.project_id, p.title,
           y.amount, null, null, y.currency, p.payment_channel_id, coalesce(q.requester_id, p.requested_by_id), q.imported_requester_name, y.recorded_by_id
      from shown s join public.payments y on y.id = s.id join public.procurements p on p.id = y.procurement_id
      left join public.procurement_invoices i on i.id = y.invoice_id left join public.companies c on c.id = p.vendor_id
      left join public.payment_requests q on q.id = public.payment_request_of_payment(y.procurement_id, y.invoice_id)                 -- mut:ex_no_bill
     where s.kind = 3)
  select coalesce(jsonb_agg(jsonb_build_object('route', f.route, 'entity', f.entity, 'id', f.id, 'number', f.number, 'date', f.d, 'project_name', j.name,
           'supplier_name', f.supplier_name, 'procurement_code', p.code, 'request_number', f.request_number, 'invoice_number', f.invoice_number, 'description', f.description,
           'amount', f.amount, 'tax_amount', f.tax_amount, 'withheld_amount', f.withheld_amount, 'currency', f.currency, 'status', f.status,
           'requester_name', coalesce(q.full_name, f.imported_requester_name), 'recorded_by_name', w.full_name,
           'payment_channel_name', case when public.payment_request_channels_shown(v_org) then c.name end, 'accounting_reference', a.reference,
           'supplier_tax_number', coalesce(x.tax_number, nullif(btrim(m.erp_tax_id), '')), 'budget_category', f.budget_category, 'file_names', e.names) order by f.n), '[]'::jsonb),
         case when (select count(*) from page) > 1000 then (select jsonb_build_object('date', z.d, 'entity', (array['request', 'bill', 'payment'])[z.kind], 'id', z.id) from shown z where z.n = 1000) end
    into v_rows, v_next
    from fact f
    left join public.procurements p on p.id = f.procurement_id
    left join public.projects j on j.id = f.project_id
    left join public.profiles q on q.id = f.requester_id
    left join public.profiles w on w.id = f.recorded_by
    left join public.org_payment_channels c on c.id = f.payment_channel_id
    left join public.accounting_references a on a.org_id = v_org and a.entity_type = f.entity and a.entity_id = f.id
    left join public.companies m on m.id = f.supplier_id
    left join public.company_tax_numbers x on x.company_id = f.supplier_id
    cross join lateral (
      select coalesce(jsonb_agg(z.name order by z.at, z.id), '[]'::jsonb) as names from (
        select l.name, l.uploaded_at as at, l.id from public.payment_request_files l
         where f.entity = 'request' and l.request_id = f.id
           and not exists (select 1 from public.payment_request_files v where v.request_id = l.request_id and v.replaces_file_id = l.id)                            -- mut:ex_file_version
        union all
        select coalesce(l.title, l.ms_item_name, regexp_replace(l.file_path, '^.*/', '')), l.created_at, l.id from public.procurement_invoice_files l
         where f.entity = 'bill' and l.invoice_id = f.id and l.archived_at is null                                                    -- mut:ex_file_bill
        union all
        select coalesce(l.title, l.ms_item_name, regexp_replace(l.file_path, '^.*/', '')), l.created_at, l.id from public.payment_files l
         where f.entity = 'payment' and l.payment_id = f.id and l.archived_at is null) z) e;                                          -- mut:ex_file_payment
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
      left join public.payment_requests q on q.id = public.payment_request_of_payment(y.procurement_id, y.invoice_id)                 -- mut:kr_bill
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
