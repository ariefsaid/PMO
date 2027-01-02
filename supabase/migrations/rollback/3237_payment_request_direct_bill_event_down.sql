-- Rollback of 3237: no event is written any more. create_procurement_invoice (3236) calls this function again only after 3237 is applied again,
-- so roll back 3236 in the same step.
drop function public.payment_request_direct_bill_event(uuid, uuid);
