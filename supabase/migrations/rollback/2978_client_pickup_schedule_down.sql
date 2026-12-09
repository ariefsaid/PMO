drop function if exists public.csr_schedule_pickup(uuid, date, uuid);
alter table public.client_requisitions drop column if exists pickup_task_id, drop column if exists pickup_on;
-- Longer labels created after this migration must be shortened before rolling back.
alter table public.stock_document_files drop constraint stock_document_files_label_check;
alter table public.stock_document_files add constraint stock_document_files_label_check
  check (label is null or length(btrim(label)) between 1 and 120);
