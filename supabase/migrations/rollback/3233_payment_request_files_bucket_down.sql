-- Rollback of 3233. The bucket goes only while it is empty: a stored file is never lost by a rollback.
drop policy storage_payment_request_files_select on storage.objects;
drop policy storage_payment_request_files_insert on storage.objects;
drop function public.payment_request_path_request(text);
do $bucket$
begin
  if not exists (select 1 from storage.objects where bucket_id = 'payment-request-files') then
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.buckets where id = 'payment-request-files';
  end if;
end $bucket$;
