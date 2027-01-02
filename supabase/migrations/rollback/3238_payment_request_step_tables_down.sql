-- Rollback of 3238: the step people, the match lines and the link from a bill to its request go. The bills stay.
update public.record_history_config set omit_cols = array_remove(omit_cols, 'payment_request_id') where table_name = 'procurement_invoices';
drop index public.procurement_invoices_payment_request_uq;
alter table public.procurement_invoices drop column payment_request_id;
drop table public.payment_request_match_lines;
drop table public.payment_request_step_people;
