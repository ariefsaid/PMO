-- Rollback of 3267: its functions go. Roll back the later migrations of the epic first.
drop function public.operator_set_payment_request_erp_ready(text, boolean);
drop function public.payment_request_link_erp_bill(uuid, uuid);
drop function public.payment_request_erp_bill_refusal(uuid, boolean, text, text, text, text);
drop function public.payment_request_erp_bill_facts(uuid);
