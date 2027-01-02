-- Rollback of 3257: its functions go. Roll back the later migrations of the epic first.
drop function public.payment_request_kr_counts(date);
drop function public.payment_export_rows(date, date, jsonb);
drop function public.accounting_reference_import_save(jsonb);
drop function public.accounting_reference_import_preview(jsonb);
drop function public.accounting_reference_set(text, uuid, text);
