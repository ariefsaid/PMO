-- Rollback of 3245: a decision on a purchase no longer reaches its requests. Roll back 3247 first.
drop trigger payment_request_manager_event on public.projects;
drop function public.payment_request_manager_event();
drop trigger payment_request_purchase_event on public.procurements;
drop function public.payment_request_purchase_event();
