-- 3370_payment_request_fast_track_bills_reader.sql: the list of fast track bills follows the reader rule of the payment lists.
-- The screens ask for it on the Payables page and in the tax choice of a payment, for Finance, an Executive and an Admin. The Billing Officer runs
-- billing steps only (2895, 3231), so payment_request_refuse_billing_officer refuses that job role, as in every payment list read (3253).
-- The rest of the function is the body of 3242.
-- Test: supabase/tests/3231_payment_request_billing_officer.test.sql. Rollback: rollback/3370_payment_request_fast_track_bills_reader_down.sql.
create or replace function public.payment_request_fast_track_bills() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_prices boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if not coalesce((select public.auth_role()) in ('Finance', 'Executive', 'Admin'), false) then raise exception 'not authorized' using errcode = '42501'; end if;  -- mut:pr_bills_role
  perform public.payment_request_refuse_billing_officer('reads the fast track bills');                                                  -- mut:pr_bills_billing
  v_org := public.auth_org_id();
  v_prices := coalesce(public.actor_may_see_prices_now(), false);
  return (select coalesce(jsonb_agg(jsonb_build_object('invoice_id', b.id, 'procurement_id', b.procurement_id, 'request_id', b.request_id, 'number', b.number,
             'tax_confirmed', b.tax_confirmed_at is not null,
             'estimated_withheld', case when v_prices then round(b.net * b.default_pph_rate / 100, 2) end,                                  -- mut:pr_bills_estimate
             'estimated_withheld_type', case when v_prices then b.default_pph_type end) order by b.created_at, b.id), '[]')
            from (select i.id, i.procurement_id, r.id as request_id, r.number, r.tax_confirmed_at, i.created_at, c.default_pph_rate, c.default_pph_type,
                         public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount) as net
                    from public.payment_requests r
                    join public.procurement_invoices i on i.payment_request_id = r.id
                    join lateral (select o.open_amount from public.payment_list_open_amounts(v_org, array[i.procurement_id]) o where o.invoice_id = i.id) o on o.open_amount > 0   -- mut:pr_bills_unpaid
                    left join public.companies c on c.id = r.supplier_id
                   where r.org_id = v_org and r.handling = 'fast_track' and r.status = 'approved'                                           -- mut:pr_bills_fast
                   order by i.created_at, i.id limit 1001) b);
end $$;
