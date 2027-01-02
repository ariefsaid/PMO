-- Rollback of 3261: the import tables and the imported columns go. Imported requests stay, without the facts of these columns.
drop table public.payment_request_import_links;
drop table public.payment_request_import_rows;
alter table public.payment_requests
  drop constraint payment_requests_import_facts,
  drop constraint payment_requests_import_key_uq,
  drop column imported_people,
  drop column imported_status,
  drop column imported_supplier_name,
  drop column imported_requester_name,
  drop column imported_at,
  drop column import_batch_id,
  drop column import_key;
drop table public.payment_request_import_batches;
