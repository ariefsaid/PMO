-- Rollback of 3248: the payment lists go. The bills, claims and payments stay.
drop table public.payment_list_events;
drop table public.payment_list_lines;
drop table public.payment_lists;
