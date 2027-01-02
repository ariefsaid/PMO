-- Rollback of 3249: its functions go. Roll back the later migrations of the epic first.
drop function public.payment_request_bill_open_amount(uuid);
drop function public.payment_list_detail(uuid);
drop function public.payment_list_index(jsonb, integer);
drop function public.payment_list_candidates(uuid, text, jsonb);
drop function public.payment_list_record_payment(uuid, date, text, numeric);
drop function public.payment_list_mark_rest_pay(uuid);
drop function public.payment_list_decide(uuid, text, text);
drop function public.payment_list_recall(uuid);
drop function public.payment_list_send(uuid, uuid);
drop function public.payment_list_set_date(uuid, date);
drop function public.payment_list_set_planned_date(uuid, date);
drop function public.payment_list_move(uuid, integer);
drop function public.payment_list_remove(uuid);
drop function public.payment_list_add_items(uuid, jsonb);
drop function public.payment_list_add_from_purchases(uuid, uuid[]);
drop function public.payment_list_create(text, date);
