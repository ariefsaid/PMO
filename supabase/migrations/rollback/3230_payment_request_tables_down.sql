-- Rollback of 3230: the payment request tables, the release rows and the organisation switch go. Every payment request is lost with them.
drop table public.payment_request_readers;
drop table public.payment_request_events;
drop table public.payment_request_steps;
drop table public.payment_request_document_files;
drop table public.payment_request_files;
drop table public.payment_request_documents;
drop table public.payment_requests;
drop function public.payment_request_invoice_key(uuid, text, text);
drop table public.payment_required_documents;
drop table public.payment_request_settings;
drop table public.payment_request_erp_release;
drop table public.payment_request_release;
drop trigger organizations_audit_payment_requests on public.organizations;
alter table public.organizations drop column payment_requests_enabled;
