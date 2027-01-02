-- Rollback of 3247. Run it first: it turns payment requests off in every organisation before the later files take the checks away.
-- The requests, their steps and their bills stay. organizations_audit_payment_requests writes one audit event for each organisation it turns off.
update public.payment_request_release set checks_ready = false;
update public.organizations set payment_requests_enabled = false where payment_requests_enabled;
