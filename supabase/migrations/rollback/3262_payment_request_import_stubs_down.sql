-- Rollback of 3262: its functions go. Roll back the later migrations of the epic first.
drop function public.payment_request_import_result(uuid);
drop function public.payment_request_import_save(jsonb, uuid, text[]);
drop function public.payment_request_import_preview(jsonb);
