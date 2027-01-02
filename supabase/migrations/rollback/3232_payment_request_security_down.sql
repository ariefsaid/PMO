-- Rollback of 3232: the tables are locked again, as 3230 left them. Roll back the later migrations of the range first.
drop trigger zz_opm_spend_guard on public.payment_request_readers;
drop trigger zz_opm_spend_guard on public.payment_request_events;
drop trigger zz_opm_spend_guard on public.payment_request_steps;
drop trigger zz_opm_spend_guard on public.payment_request_document_files;
drop trigger zz_opm_spend_guard on public.payment_request_files;
drop trigger zz_opm_spend_guard on public.payment_request_documents;
drop trigger zz_opm_spend_guard on public.payment_requests;
drop trigger payment_request_document_files_only_end on public.payment_request_document_files;
drop trigger payment_request_steps_keep on public.payment_request_steps;
drop trigger payment_request_files_append_only on public.payment_request_files;
drop trigger payment_request_events_append_only on public.payment_request_events;
drop function public.guard_payment_request_link();
drop function public.guard_payment_request_append_only();
revoke select on public.payment_requests, public.payment_request_documents, public.payment_request_files, public.payment_request_document_files,
  public.payment_request_steps, public.payment_request_events, public.payment_request_readers, public.payment_request_settings,
  public.payment_required_documents from authenticated;
drop policy opm_no_overhead on public.payment_request_readers;
drop policy opm_no_overhead on public.payment_request_events;
drop policy opm_no_overhead on public.payment_request_steps;
drop policy opm_no_overhead on public.payment_request_document_files;
drop policy opm_no_overhead on public.payment_request_files;
drop policy opm_no_overhead on public.payment_request_documents;
drop policy payment_required_documents_select on public.payment_required_documents;
drop policy payment_request_settings_select on public.payment_request_settings;
drop policy payment_request_document_files_select on public.payment_request_document_files;
drop policy payment_request_events_select on public.payment_request_events;
drop policy payment_request_steps_select on public.payment_request_steps;
drop policy payment_request_files_select on public.payment_request_files;
drop policy payment_request_documents_select on public.payment_request_documents;
drop policy opm_no_overhead on public.payment_requests;
drop policy payment_requests_select on public.payment_requests;
drop policy payment_request_readers_own on public.payment_request_readers;
drop function public.payment_request_readable(uuid);
drop index public.payment_request_readers_user, public.payment_request_document_files_file, public.payment_request_document_files_document,
  public.payment_request_files_request, public.payment_request_events_request, public.payment_request_steps_waiting, public.payment_request_steps_request,
  public.payment_requests_invoice_number, public.payment_requests_supplier, public.payment_requests_procurement, public.payment_requests_project,
  public.payment_requests_requester, public.payment_requests_org_status;
