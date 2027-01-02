-- Rollback of 3268: the four functions refuse again with PR_NOT_BUILT, as 3267 left them, and the functions that 3268 added go. Links and events that were
-- written stay.
create or replace function public.payment_request_erp_bill_facts(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_link_erp_bill(p_request_id uuid, p_invoice_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.operator_set_payment_request_erp_ready(p_kind text, p_ready boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

create or replace function public.payment_request_erp_bill_refusal(p_org_id uuid, p_creates boolean, p_record_id text, p_key text, p_procurement_id text, p_payment_request_id text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;

drop function public.payment_request_erp_tax_setup_refusal(uuid);
drop function public.payment_request_withheld_tax(uuid);
