-- Rollback of 3252: the function is the stub of 3249 again and its internal parts and the notice of a payment go. Recorded payments stay. Roll back 3253 first.
create or replace function public.payment_list_record_payment(p_line_id uuid, p_date date, p_reference text, p_amount numeric) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
drop trigger payment_request_paid_notice on public.payments;
drop function public.payment_request_paid_notice();
drop function public.payment_request_of_payment(uuid, uuid);
drop function public.payment_list_claim_refusal(uuid, uuid);
drop function public.payment_list_pay_refusal(uuid, uuid, uuid, uuid);
